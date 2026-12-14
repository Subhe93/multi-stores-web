import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// M186 author archive (/blog/author/<slug>): the author read, the header
// (avatar, job title, bio, links, count), the metadata (title, description,
// profile OG, hreflang), the case 308, the 404s and the ProfilePage graph
// (also on noindex hosts, never for previews or a DRAFT store).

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
  resolveMediaUrl: (u?: string | null) => (u ? `https://api.example.com${u}` : ''),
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

import BlogAuthorPage, { generateMetadata as authorMetadata } from './page';
import { BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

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
  is_featured: false,
  category: null,
  author: { slug: 'anna-berg', name: 'Anna Berg' },
});

const AUTHOR = {
  id: 'a1',
  slug: 'anna-berg',
  name: 'Anna Berg',
  avatar: { url: '/uploads/content/a1.webp', width: 400, height: 400 },
  job_title: 'Redaktör',
  bio: 'Skriver om kaffe.\nOch bönor.',
  links: [
    { kind: 'website', url: 'https://anna.se/om' },
    { kind: 'x', url: 'https://x.com/anna' },
  ],
  post_count: 2,
  translations: [
    { locale: 'sv', slug: 'anna-berg' },
    { locale: 'en', slug: 'anna-berg' },
  ],
  created_at: '2026-12-14T10:00:00.000Z',
  updated_at: '2026-12-14T12:30:00.000Z',
};

const LIST = {
  blog: { title: null, description: null, show_author: true, show_reading_time: true, show_share: true, posts_per_page: 10, sidebar_widgets: [] },
  locale: 'sv',
  fallback_locale: 'sv',
  index_locales: ['sv', 'en'],
  sticky: [],
  items: [card(1), card(2)],
  page: 1,
  limit: 10,
  total: 2,
  total_pages: 1,
  category: null,
  tag: null,
  search: null,
  author: AUTHOR,
};

const props = (slug: string, query: Record<string, string> = {}) => ({
  params: Promise.resolve({ storeSlug: 'anna', slug }),
  searchParams: Promise.resolve(query),
});
const render = async (slug = 'anna-berg', query: Record<string, string> = {}) => renderToStaticMarkup(await BlogAuthorPage(props(slug, query)));
const ldOf = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const h1Count = (html: string) => (html.match(/<h1[\s>]/g) ?? []).length;
function magicHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.querySelector('[data-blog-listing]')?.outerHTML ?? '';
}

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

describe('blog author archive', () => {
  it('reads by author and renders the header: avatar, h1, job title, bio, links (x -> twitter icon), count, breadcrumb', async () => {
    const html = await render();
    expect(reads.posts[0]).toEqual({ locale: 'sv', page: 1, author: 'anna-berg' });
    expect(html).toContain('data-blog-listing="author"');
    expect(h1Count(html)).toBe(1);
    expect(html).toContain('Anna Berg</h1>');
    expect(html).toContain('Redaktör');
    expect(html).toContain('Skriver om kaffe.');
    expect(html).toContain('data-blog-author-avatar="photo"');
    expect(html).toContain('href="https://x.com/anna"');
    expect(html).toContain('data-icon="twitter"');
    expect(html).toContain('rel="me noopener noreferrer"');
    expect(html).toContain('data-blog-author-count');
    expect(html).toContain('href="/blog"');
  });

  it('API 404 / no author in the answer: 404; page past the end: 404', async () => {
    state.list = { ...LIST, author: null };
    await expect(render()).rejects.toThrow('NOT_FOUND');
    state.list = structuredClone(LIST);
    await expect(render('anna-berg', { page: '3' })).rejects.toThrow('NOT_FOUND');
  });

  it('letter case: 308 to the stored slug', async () => {
    await expect(render('Anna-Berg')).rejects.toThrow('308 /blog/author/anna-berg');
  });

  it('metadata: title, bio description, profile OG with the avatar, hreflang over the locales with posts', async () => {
    const meta = await authorMetadata(props('anna-berg'));
    expect(meta.title).toBe('authorTitle:{"name":"Anna Berg"} — Anna');
    expect(meta.description).toBe('Skriver om kaffe. Och bönor.');
    expect((meta.openGraph as { type?: string }).type).toBe('profile');
    expect(JSON.stringify(meta.openGraph)).toContain('https://api.example.com/uploads/content/a1.webp');
    expect(meta.alternates?.canonical).toBe('https://anna.se/blog/author/anna-berg');
    expect(meta.alternates?.languages).toEqual({
      sv: 'https://anna.se/blog/author/anna-berg',
      en: 'https://anna.se/en/blog/author/anna-berg',
      'x-default': 'https://anna.se/blog/author/anna-berg',
    });
    state.list = { ...LIST, author: { ...AUTHOR, bio: null } };
    expect((await authorMetadata(props('anna-berg'))).description).toBe('authorDescriptionFallback:{"name":"Anna Berg"}');
  });

  it('JSON-LD ProfilePage (also with a noindex request); none for an owner token or a DRAFT store', async () => {
    state.noindex = true;
    let html = await render();
    expect(ldOf(html)).toHaveLength(1);
    const [profile, crumbs] = (JSON.parse(ldOf(html)[0]!) as { '@graph': Record<string, unknown>[] })['@graph'];
    expect(profile['@type']).toBe('ProfilePage');
    expect(profile['@id']).toBe('https://anna.se/blog/author/anna-berg');
    expect(profile.name).toBe('authorTitle:{"name":"Anna Berg"}');
    expect(profile.mainEntity).toMatchObject({
      '@type': 'Person',
      '@id': 'https://anna.se/blog/author/anna-berg#person',
      name: 'Anna Berg',
      jobTitle: 'Redaktör',
      description: 'Skriver om kaffe.\nOch bönor.',
      sameAs: ['https://anna.se/om', 'https://x.com/anna'],
      image: { '@type': 'ImageObject', url: 'https://api.example.com/uploads/content/a1.webp', width: 400, height: 400 },
    });
    expect((profile.hasPart as unknown[]).length).toBe(2);
    expect(crumbs['@type']).toBe('BreadcrumbList');
    state.noindex = false;
    state.token = 'owner';
    html = await render();
    expect(ldOf(html)).toHaveLength(0);
    state.token = null;
    state.store = { ...STORE, status: 'DRAFT' };
    expect(ldOf(await render())).toHaveLength(0);
  });

  it('en page: Person id from the primary-locale URL, url in the locale', async () => {
    const html = await render('anna-berg', { lang: 'en' });
    const [profile] = (JSON.parse(ldOf(html)[0]!) as { '@graph': Record<string, unknown>[] })['@graph'];
    expect(profile['@id']).toBe('https://anna.se/en/blog/author/anna-berg');
    expect((profile.mainEntity as Record<string, unknown>)['@id']).toBe('https://anna.se/blog/author/anna-berg#person');
    expect((profile.mainEntity as Record<string, unknown>).url).toBe('https://anna.se/en/blog/author/anna-berg');
  });

  it('M185 rule: a template with only the magic section renders the same markup and JSON-LD; hidden header keeps an sr-only h1', async () => {
    const fallback = await render();
    state.template = { snapshot: { sections: [{ id: 'm1', section_key: 'blog-listing', settings: { ...BLOG_LISTING_DEFAULT_SETTINGS }, sort_order: 1, translations: [] }] } };
    const templated = await render();
    expect(magicHtml(templated)).toBe(magicHtml(fallback));
    expect(ldOf(templated)).toEqual(ldOf(fallback));
    state.template = {
      snapshot: { sections: [{ id: 'm1', section_key: 'blog-listing', settings: { ...BLOG_LISTING_DEFAULT_SETTINGS, header_style: 'hidden' }, sort_order: 1, translations: [] }] },
    };
    const hidden = await render();
    expect(hidden).toContain('<h1 class="sr-only">Anna Berg</h1>');
    expect(hidden).not.toContain('data-blog-author-head');
    expect(hidden).not.toContain('data-blog-author-links');
  });
});
