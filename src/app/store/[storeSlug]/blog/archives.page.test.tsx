import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// M184 index, search and term archives: the search / page canonicals, the
// sticky read, the past-the-end 404, the term slug 308 and the metadata
// rules (search noindex without canonical, page > 1 self canonical).
// M185: the published template branch against the built-in page (same
// magic markup, same JSON-LD, one h1, extra sections on page 1 only).

const state = {
  store: {} as Record<string, unknown>,
  list: {} as Record<string, unknown>,
  token: null as string | null,
  template: null as unknown,
  categories: [] as unknown[],
  noindex: false,
};
const reads = { posts: [] as unknown[], search: [] as unknown[] };

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  permanentRedirect: (href: string) => {
    throw new Error(`308 ${href}`);
  },
  redirect: (href: string) => {
    throw new Error(`307 ${href}`);
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'sv' }));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async () => state.store,
    getBlogPosts: async (_s: string, params: unknown) => {
      reads.posts.push(params);
      return structuredClone(state.list);
    },
    searchBlogPosts: async (_s: string, params: unknown) => {
      reads.search.push(params);
      return { ...structuredClone(state.list), search: { q: (params as { s: string }).s } };
    },
    getBlogCategories: async () => structuredClone(state.categories),
    getBlogSidebar: async () => null,
    getPublishedBlogTemplate: async () => structuredClone(state.template),
  },
  resolveMediaUrl: (u?: string | null) => u ?? '',
  getSingleReadPreviewToken: async () => state.token,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestNoindex: async () => state.noindex,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({
  requestFocusedStorefront: async () => null,
  redirectFocusedBrowsing: async () => undefined,
}));
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));
vi.mock('@/lib/productLinkCanonical.server', () => ({
  productLinkRewriter: async () => ({ sections: async (s: unknown) => s, html: async (h: string) => h, refSlug: async () => null }),
}));
vi.mock('@/lib/preloadSections', () => ({ preloadSectionData: async () => ({}) }));
// The lazy chunk boundary renders the magic components directly here.
vi.mock('@/components/blog/sections/lazyBlogTemplates', async () => ({
  BlogListingLazy: (await import('@/components/blog/sections/BlogListing.client')).BlogListing,
  BlogArticleLazy: (await import('@/components/blog/sections/BlogArticle.client')).BlogArticle,
}));
// A small theme: the blog sections plus a hero that defaults to h1.
vi.mock('@/themes/registry', async () => {
  const { blogSections } = await import('@/components/blog/sections/registry');
  const { createElement } = await import('react');
  const hero = {
    schema: { id: 'hero-banner', label: { en: 'Hero' }, category: 'showcase', translatable: [], schema: [] },
    Component: ({ settings }: { settings: Record<string, unknown> }) => createElement(String(settings.heading_level || 'h1'), { 'data-hero': '' }, 'Hero'),
  };
  return { resolveTheme: () => ({ key: 'minimal', sections: { ...blogSections, 'hero-banner': hero } }) };
});

import BlogIndexPage, { generateMetadata as indexMetadata } from './page';
import { BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';
import BlogTagPage, { generateMetadata as tagMetadata } from './tag/[slug]/page';
import BlogCategoryPage from './category/[slug]/page';

const STORE = {
  name: 'Anna',
  currency: 'SEK',
  custom_domain: 'anna.se',
  language_config: { primary_locale: 'sv', secondary_locales: ['en'] },
  apps: { blog: { enabled: true } },
};

const card = (n: number) => ({
  id: `p${n}`,
  locale: 'sv',
  slug: `post-${n}`,
  title: `Post ${n}`,
  excerpt: 'Kort',
  cover: null,
  published_at: '2026-12-01T10:00:00Z',
  modified_at: '2026-12-01T10:00:00Z',
  reading_minutes: 2,
  is_featured: n === 0,
  category: null,
});

const LIST = {
  blog: { title: null, description: null, show_author: true, show_reading_time: true, show_share: true, posts_per_page: 10, sidebar_widgets: ['search'] },
  locale: 'sv',
  fallback_locale: 'sv',
  index_locales: ['sv', 'en'],
  sticky: [card(0)],
  items: [card(1), card(2)],
  page: 1,
  limit: 10,
  total: 12,
  total_pages: 2,
  category: null,
  tag: null,
  search: null,
};

const TAG = { id: 't1', slug: 'rod', name: 'Röd', description: null, meta_title: null, meta_desc: null, translations: [{ locale: 'sv', slug: 'rod' }, { locale: 'en', slug: 'red' }], ancestors: [] };

const indexProps = (query: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve({ storeSlug: 'anna' }),
  searchParams: Promise.resolve(query),
});
const termProps = (slug: string, query: Record<string, string> = {}) => ({
  params: Promise.resolve({ storeSlug: 'anna', slug }),
  searchParams: Promise.resolve(query),
});

beforeEach(() => {
  state.store = structuredClone(STORE);
  state.list = structuredClone(LIST);
  state.token = null;
  state.template = null;
  state.categories = [];
  state.noindex = false;
  reads.posts = [];
  reads.search = [];
});

describe('blog index', () => {
  it('app off: 404', async () => {
    state.store = { ...STORE, apps: {} };
    await expect(BlogIndexPage(indexProps())).rejects.toThrow('NOT_FOUND');
  });

  it('page 1: sticky read, sticky hero first, JSON-LD Blog, search form in the sidebar', async () => {
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(reads.posts[0]).toEqual({ locale: 'sv', page: 1, sticky: true });
    expect(html.indexOf('Post 0')).toBeLessThan(html.indexOf('Post 1'));
    expect(html).toContain('"@type":"Blog"');
    expect(html).toContain('role="search"');
    expect(html).toContain('href="/blog?page=2"');
  });

  it('?page=1 and malformed pages: 308 to the clean URL', async () => {
    await expect(BlogIndexPage(indexProps({ page: '1' }))).rejects.toThrow('308 /blog');
    await expect(BlogIndexPage(indexProps({ page: 'x', s: 'mugg' }))).rejects.toThrow('308 /blog?s=mugg');
  });

  it('a page past the end: 404', async () => {
    await expect(BlogIndexPage(indexProps({ page: '3' }))).rejects.toThrow('NOT_FOUND');
  });

  it('empty ?s=: 308 to the index', async () => {
    await expect(BlogIndexPage(indexProps({ s: '   ' }))).rejects.toThrow('308 /blog');
  });

  it('search: uncached search read, page > 50 is a 404, no JSON-LD', async () => {
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps({ s: '  red  mug ' })));
    expect(reads.search[0]).toEqual({ locale: 'sv', s: 'red mug', page: 1 });
    expect(reads.posts).toEqual([]);
    expect(html).not.toContain('application/ld+json');
    await expect(BlogIndexPage(indexProps({ s: 'x', page: '51' }))).rejects.toThrow('NOT_FOUND');
  });

  it('metadata: index canonical + hreflang of index locales; page 2 self canonical without hreflang', async () => {
    const m1 = await indexMetadata(indexProps());
    expect(m1.alternates?.canonical).toBe('https://anna.se/blog');
    expect(Object.keys(m1.alternates?.languages ?? {}).sort()).toEqual(['en', 'sv', 'x-default']);
    const m2 = await indexMetadata(indexProps({ page: '2' }));
    expect(m2.alternates?.canonical).toBe('https://anna.se/blog?page=2');
    expect(m2.alternates?.languages).toEqual({});
  });

  it('metadata: search is noindex without canonical; empty index is noindex', async () => {
    const s = await indexMetadata(indexProps({ s: 'mugg' }));
    expect(s.robots).toEqual({ index: false, follow: true });
    expect(s.alternates).toBeUndefined();
    state.list = { ...LIST, sticky: [], items: [], total: 0, total_pages: 1 };
    const e = await indexMetadata(indexProps());
    expect(e.robots).toEqual({ index: false, follow: true });
  });
});

describe('tag and category archives', () => {
  beforeEach(() => {
    state.list = { ...structuredClone(LIST), sticky: [], tag: TAG };
  });

  it('renders the tag archive with CollectionPage JSON-LD; tag read carries the decoded slug', async () => {
    const html = renderToStaticMarkup(await BlogTagPage(termProps('rod')));
    expect(reads.posts[0]).toEqual({ locale: 'sv', page: 1, tag: 'rod' });
    expect(html).toContain('"@type":"CollectionPage"');
    expect(html).toContain('<h1');
  });

  it('another locale slug: 308 to the served slug', async () => {
    await expect(BlogTagPage(termProps('red'))).rejects.toThrow('308 /blog/tag/rod');
  });

  it('owner preview: no locale redirect, no JSON-LD', async () => {
    state.token = 'owner';
    const html = renderToStaticMarkup(await BlogTagPage(termProps('red')));
    expect(html).not.toContain('application/ld+json');
  });

  it('a page past the end: 404; API answer without the term: 404', async () => {
    await expect(BlogTagPage(termProps('rod', { page: '5' }))).rejects.toThrow('NOT_FOUND');
    state.list = { ...LIST, tag: null };
    await expect(BlogTagPage(termProps('rod'))).rejects.toThrow('NOT_FOUND');
  });

  it('category archive reads by category', async () => {
    state.list = { ...structuredClone(LIST), sticky: [], category: { ...TAG, slug: 'nyheter', translations: [{ locale: 'sv', slug: 'nyheter' }] } };
    await BlogCategoryPage(termProps('nyheter'));
    expect(reads.posts[0]).toEqual({ locale: 'sv', page: 1, category: 'nyheter' });
  });

  it('metadata: canonical + hreflang with each locale slug', async () => {
    const meta = await tagMetadata(termProps('rod'));
    expect(meta.alternates?.canonical).toBe('https://anna.se/blog/tag/rod');
    expect(meta.alternates?.languages).toEqual({
      sv: 'https://anna.se/blog/tag/rod',
      en: 'https://anna.se/en/blog/tag/red',
      'x-default': 'https://anna.se/blog/tag/rod',
    });
  });
});

// ── M185: published template vs built-in page ─────────────────────────────

const magicSection = (settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: 'm1',
  section_key: 'blog-listing',
  settings: { ...BLOG_LISTING_DEFAULT_SETTINGS, ...settings },
  sort_order: 1,
  translations: [],
  ...extra,
});
const heroSection = (extra: Record<string, unknown> = {}) => ({ id: 'h1', section_key: 'hero-banner', settings: {}, sort_order: 0, translations: [], ...extra });

function magicHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.querySelector('[data-blog-listing]')?.outerHTML ?? '';
}
const ldOf = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const h1Count = (html: string) => (html.match(/<h1[\s>]/g) ?? []).length;

describe('M185 blog templates: index and archives', () => {
  it('index: a template with only the magic section at its defaults renders the same magic markup and JSON-LD as the built-in page', async () => {
    const fallback = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    state.template = { snapshot: { sections: [magicSection()] } };
    const templated = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(templated).toContain('data-section-key="blog-listing"');
    expect(fallback).not.toContain('data-section-id');
    expect(magicHtml(fallback)).not.toBe('');
    expect(magicHtml(templated)).toBe(magicHtml(fallback));
    expect(ldOf(templated)).toEqual(ldOf(fallback));
    expect(h1Count(fallback)).toBe(1);
  });

  it('template without a visible magic section: the built-in page', async () => {
    state.template = { snapshot: { sections: [heroSection(), magicSection({}, { is_hidden: true })] } };
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(html).not.toContain('data-section-id');
    expect(html).not.toContain('data-hero');
    expect(html).toContain('data-blog-listing="index"');
  });

  it('other sections: no stored heading level -> h2 (one h1 per page); only the magic section on page 2 and on search', async () => {
    state.template = { snapshot: { sections: [heroSection(), magicSection()] } };
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(html).toContain('<h2 data-hero="">Hero</h2>');
    expect(h1Count(html)).toBe(1);
    const page2 = renderToStaticMarkup(await BlogIndexPage(indexProps({ page: '2' })));
    expect(page2).not.toContain('data-hero');
    expect(page2).toContain('data-section-key="blog-listing"');
    const search = renderToStaticMarkup(await BlogIndexPage(indexProps({ s: 'mugg' })));
    expect(search).not.toContain('data-hero');
    state.template = { snapshot: { sections: [heroSection(), magicSection({ extra_sections: 'all_pages' })] } };
    expect(renderToStaticMarkup(await BlogIndexPage(indexProps({ page: '2' })))).toContain('data-hero');
  });

  it('redirects and 404s run the same with a template', async () => {
    state.template = { snapshot: { sections: [magicSection()] } };
    await expect(BlogIndexPage(indexProps({ page: '1' }))).rejects.toThrow('308 /blog');
    await expect(BlogIndexPage(indexProps({ page: '3' }))).rejects.toThrow('NOT_FOUND');
  });

  it('index page 1: "All posts" chip (current) and the top-level categories', async () => {
    state.categories = [
      { id: 'c1', slug: 'mat', name: 'Mat', parent_id: null, depth: 1, post_count: 2, translations: [] },
      { id: 'c2', slug: 'kaffe', name: 'Kaffe', parent_id: 'c1', depth: 2, post_count: 1, translations: [] },
    ];
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('href="/blog/category/mat"');
    expect(html).not.toContain('href="/blog/category/kaffe"');
  });

  it('tag archive: same magic markup and JSON-LD in both branches; breadcrumb in the header', async () => {
    state.list = { ...structuredClone(LIST), sticky: [], tag: TAG };
    const fallback = renderToStaticMarkup(await BlogTagPage(termProps('rod')));
    state.template = { snapshot: { sections: [heroSection(), magicSection()] } };
    const templated = renderToStaticMarkup(await BlogTagPage(termProps('rod')));
    expect(magicHtml(templated)).toBe(magicHtml(fallback));
    expect(ldOf(templated)).toEqual(ldOf(fallback));
    expect(h1Count(templated)).toBe(1);
    expect(fallback).toContain('aria-current="page"');
    expect(fallback).toContain('href="/blog"');
  });

  it('category archive page 1: children of the term as chips', async () => {
    const cat = { ...TAG, id: 'c1', slug: 'mat', translations: [{ locale: 'sv', slug: 'mat' }] };
    state.list = { ...structuredClone(LIST), sticky: [], category: cat };
    state.categories = [
      { id: 'c1', slug: 'mat', name: 'Mat', parent_id: null, depth: 1, post_count: 2, translations: [] },
      { id: 'c2', slug: 'kaffe', name: 'Kaffe', parent_id: 'c1', depth: 2, post_count: 1, translations: [] },
    ];
    const html = renderToStaticMarkup(await BlogCategoryPage(termProps('mat')));
    expect(html).toContain('href="/blog/category/kaffe"');
    expect(html).toContain('data-blog-chips');
  });
});

// ── M186: one graph per page, emission on noindex hosts ───────────────────

const graphOf = (html: string) => JSON.parse(ldOf(html)[0]!) as { '@graph': Record<string, unknown>[] };

describe('M186 structured data of the index and the archives', () => {
  it('index: one graph (Blog + BreadcrumbList); nested posts carry an author; emitted also on a noindex request', async () => {
    state.list = {
      ...structuredClone(LIST),
      items: [{ ...card(1), author: { slug: 'anna-berg', name: 'Anna Berg' }, cover: { url: '/uploads/c.jpg', alt: null } }, card(2)],
    };
    state.noindex = true;
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    expect(ldOf(html)).toHaveLength(1);
    const [blog, crumbs] = graphOf(html)['@graph'];
    expect(blog['@type']).toBe('Blog');
    expect(blog['@id']).toBe('https://anna.se/blog#blog');
    const posts = blog.blogPost as Record<string, unknown>[];
    expect(posts.map((p) => p.url)).toEqual(['https://anna.se/blog/post-0', 'https://anna.se/blog/post-1', 'https://anna.se/blog/post-2']);
    expect(posts[1].author).toEqual({ '@type': 'Person', '@id': 'https://anna.se/blog/author/anna-berg#person', name: 'Anna Berg', url: 'https://anna.se/blog/author/anna-berg' });
    expect(posts[1].image).toBe('/uploads/c.jpg');
    expect(posts[0].author).toEqual({ '@type': 'Organization', '@id': 'https://anna.se/#organization', name: 'Anna' });
    expect(crumbs['@id']).toBe('https://anna.se/blog#breadcrumb');
  });

  it('empty index: emits its Blog without blogPost (behaviour change); search still none; DRAFT store none', async () => {
    state.list = { ...LIST, sticky: [], items: [], total: 0, total_pages: 1 };
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps()));
    const [blog] = graphOf(html)['@graph'];
    expect(blog['@type']).toBe('Blog');
    expect('blogPost' in blog).toBe(false);
    state.list = structuredClone(LIST);
    expect(ldOf(renderToStaticMarkup(await BlogIndexPage(indexProps({ s: 'mugg' }))))).toHaveLength(0);
    state.store = { ...STORE, status: 'DRAFT' };
    expect(ldOf(renderToStaticMarkup(await BlogIndexPage(indexProps())))).toHaveLength(0);
  });

  it('index page 2: page-specific breadcrumb id', async () => {
    const html = renderToStaticMarkup(await BlogIndexPage(indexProps({ page: '2' })));
    const [blog, crumbs] = graphOf(html)['@graph'];
    expect(blog.url).toBe('https://anna.se/blog');
    expect(crumbs['@id']).toBe('https://anna.se/blog?page=2#breadcrumb');
  });

  it('tag archive: CollectionPage + ItemList with page positions + BreadcrumbList, also on a noindex request', async () => {
    state.list = { ...structuredClone(LIST), sticky: [], tag: TAG, page: 2, limit: 10, total_pages: 2 };
    state.noindex = true;
    const html = renderToStaticMarkup(await BlogTagPage(termProps('rod', { page: '2' })));
    expect(ldOf(html)).toHaveLength(1);
    const [page, list, crumbs] = graphOf(html)['@graph'];
    expect(page).toMatchObject({ '@type': 'CollectionPage', '@id': 'https://anna.se/blog/tag/rod?page=2', name: 'Röd' });
    expect(list['@type']).toBe('ItemList');
    expect((list.itemListElement as { position: number; url: string }[]).map((i) => [i.position, i.url])).toEqual([
      [11, 'https://anna.se/blog/post-1'],
      [12, 'https://anna.se/blog/post-2'],
    ]);
    expect(crumbs['@id']).toBe('https://anna.se/blog/tag/rod?page=2#breadcrumb');
  });
});
