import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// M184 post route: app switch, the slug / locale redirects (308 / 307 D5),
// previews never redirect, embeds become cards, JSON-LD only when indexable,
// canonical + hreflang from the public translations.
// M185: the published template branch against the built-in page.

const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';

const state = {
  store: {} as Record<string, unknown>,
  post: {} as Record<string, unknown>,
  token: null as string | null,
  focus: null as unknown,
  noindex: false,
  postError: null as unknown,
  template: null as unknown,
};
const seen = { body: null as unknown, preloadIds: null as unknown, related: null as unknown, share: 0 };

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
    getBlogPost: async () => {
      if (state.postError) throw state.postError;
      return structuredClone(state.post);
    },
    getBlogSidebar: async () => null,
    getPublishedBlogTemplate: async () => structuredClone(state.template),
  },
  resolveMediaUrl: (u?: string | null) => (u ? (u.startsWith('http') ? u : `https://api.example.com${u}`) : ''),
  getSingleReadPreviewToken: async () => state.token,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestNoindex: async () => state.noindex,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({
  requestFocusedStorefront: async () => state.focus,
  redirectFocusedBrowsing: async () => undefined,
}));
vi.mock('@/lib/productLinkCanonical.server', () => ({
  productLinkRewriter: async () => ({ html: async (h: string) => h, sections: async (s: unknown) => s, refSlug: () => null }),
}));
vi.mock('@/lib/preloadSections', () => ({
  preloadBlogProducts: async (_s: string, ids: string[]) => {
    seen.preloadIds = ids;
    return Object.fromEntries(ids.map((id) => [id, { id, title: `P ${id.slice(-1)}` }]));
  },
  preloadSectionData: async () => ({}),
}));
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
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/layout/ProductPreview', () => ({ BlogPreviewBanner: () => <div data-testid="preview-banner" /> }));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));
vi.mock('@/components/blog/BlogBody', () => ({
  BlogBody: (p: { segments: unknown }) => {
    seen.body = p.segments;
    return <div data-testid="body" />;
  },
}));
vi.mock('@/components/blog/BlogShare', () => ({
  BlogShare: () => {
    seen.share += 1;
    return <div data-testid="share" />;
  },
}));
vi.mock('@/components/blog/BlogRelated', () => ({
  BlogRelatedProducts: (p: { ids: string[] }) => {
    seen.related = p.ids;
    return null;
  },
  BlogRelatedPosts: () => null,
}));

import BlogPostPage, { generateMetadata } from './page';
import { BLOG_ARTICLE_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

const STORE = {
  name: 'Anna',
  currency: 'SEK',
  custom_domain: 'anna.se',
  language_config: { primary_locale: 'sv', secondary_locales: ['en'] },
  apps: { blog: { enabled: true } },
};

const POST = {
  id: 'p1',
  locale: 'sv',
  requested_locale: 'sv',
  slug: 'hej',
  title: 'Hej världen',
  excerpt: 'Kort',
  cover: null,
  published_at: '2026-12-01T10:00:00Z',
  modified_at: '2026-12-02T10:00:00Z',
  reading_minutes: 3,
  is_featured: false,
  category: { slug: 'nyheter', name: 'Nyheter' },
  blog: { title: null, description: null, show_author: true, show_reading_time: true, show_share: true, posts_per_page: 10, sidebar_widgets: [] },
  preview: false,
  author_name: null,
  first_image_url: null,
  body_html: `<p>A</p><figure class="ms-product-embed"><a href="product:${ID2}">Mugg</a></figure><p><a href="/blog/x">x</a></p>`,
  meta_title: null,
  meta_desc: null,
  category_ancestors: [],
  tags: [{ slug: 'red', name: 'Red' }],
  translations: [
    { locale: 'sv', slug: 'hej', title: 'Hej världen' },
    { locale: 'en', slug: 'hello', title: 'Hello world' },
  ],
  products: [{ kind: 'product', id: ID1 }],
  related_posts: [],
  previous: null,
  next: { slug: 'nasta', title: 'Nästa' },
};

const props = (slug: string, query: Record<string, string> = {}) => ({
  params: Promise.resolve({ storeSlug: 'anna', slug }),
  searchParams: Promise.resolve(query),
});

async function render(slug = 'hej', query: Record<string, string> = {}) {
  return renderToStaticMarkup(await BlogPostPage(props(slug, query)));
}

beforeEach(() => {
  state.store = structuredClone(STORE);
  state.post = structuredClone(POST);
  state.token = null;
  state.focus = null;
  state.noindex = false;
  state.postError = null;
  state.template = null;
  seen.body = null;
  seen.preloadIds = null;
  seen.related = null;
  seen.share = 0;
});

describe('blog post route', () => {
  it('app off: 404 before any post read', async () => {
    state.store = { ...STORE, apps: {} };
    await expect(render()).rejects.toThrow('NOT_FOUND');
  });

  it('API 404: page 404', async () => {
    state.postError = Object.assign(new Error('nf'), { status: 404 });
    await expect(render()).rejects.toThrow('NOT_FOUND');
  });

  it('renders: embed cards, related first, JSON-LD BlogPosting + breadcrumb, share, tags', async () => {
    const html = await render();
    expect(html).toContain('<h1');
    expect(html).toContain('Hej världen');
    expect(seen.preloadIds).toEqual([ID1, ID2]);
    expect(seen.related).toEqual([ID1]);
    expect((seen.body as { kind: string }[]).map((s) => s.kind)).toEqual(['html', 'product', 'html']);
    expect(html).toContain('"@type":"BlogPosting"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"url":"https://anna.se/blog/hej"');
    expect(html).not.toContain('"@type":"Product"');
    expect(html).toContain('href="/blog/tag/red"');
    expect(html).toContain('rel="tag"');
    expect(seen.share).toBe(1);
  });

  it('another locale slug: 308 to the served slug', async () => {
    await expect(render('hello')).rejects.toThrow('308 /blog/hej');
  });

  it('letter case: 308 to the stored slug; query kept', async () => {
    await expect(render('HEJ', { utm: 'x' })).rejects.toThrow('308 /blog/hej?utm=x');
  });

  it('D5: requested locale without a translation -> 307 to the fallback locale post', async () => {
    state.post = { ...POST, requested_locale: 'en', translations: [{ locale: 'sv', slug: 'hej', title: 'Hej' }] };
    await expect(render('hej', { lang: 'en' })).rejects.toThrow('307 /blog/hej');
  });

  it('owner preview: no redirect, noindex render, no JSON-LD, no share, banner shown', async () => {
    state.post = { ...POST, preview: true };
    state.token = 'owner';
    const html = await render('hello');
    expect(html).toContain('data-testid="preview-banner"');
    expect(html).not.toContain('application/ld+json');
    expect(seen.share).toBe(0);
  });

  it('focused storefront still rendering: only the case rule', async () => {
    state.focus = { host: 'x' };
    const html = await render('hello');
    expect(html).toContain('Hej världen');
  });

  it('metadata: canonical, hreflang of the translations, article OG, RSS link', async () => {
    const meta = await generateMetadata(props('hej'));
    expect(meta.alternates?.canonical).toBe('https://anna.se/blog/hej');
    expect(meta.alternates?.languages).toEqual({
      sv: 'https://anna.se/blog/hej',
      en: 'https://anna.se/en/blog/hello',
      'x-default': 'https://anna.se/blog/hej',
    });
    expect((meta.openGraph as { type?: string }).type).toBe('article');
    expect(JSON.stringify(meta.alternates?.types)).toContain('https://anna.se/blog/feed');
    expect(meta.robots).toEqual({ 'max-image-preview': 'large' });
  });

  it('metadata: request noindex -> robots noindex, no hreflang', async () => {
    state.noindex = true;
    const meta = await generateMetadata(props('hej'));
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.alternates?.languages).toEqual({});
  });
});

// ── M185: published template vs built-in page ─────────────────────────────

const articleSection = (settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: 'a1',
  section_key: 'blog-article',
  settings: { ...BLOG_ARTICLE_DEFAULT_SETTINGS, ...settings },
  sort_order: 1,
  translations: [],
  ...extra,
});
const heroSection = () => ({ id: 'h1', section_key: 'hero-banner', settings: {}, sort_order: 0, translations: [] });
function magicHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.querySelector('[data-blog-article]')?.outerHTML ?? '';
}
const ldOf = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const h1Count = (html: string) => (html.match(/<h1[\s>]/g) ?? []).length;

describe('M185 blog post template', () => {
  it('a template with only the magic section at its defaults renders the same article markup and JSON-LD as the built-in page', async () => {
    const fallback = await render();
    state.template = { snapshot: { sections: [articleSection()] } };
    const templated = await render();
    expect(templated).toContain('data-section-key="blog-article"');
    expect(fallback).not.toContain('data-section-id');
    expect(magicHtml(fallback)).not.toBe('');
    expect(magicHtml(templated)).toBe(magicHtml(fallback));
    expect(ldOf(templated)).toEqual(ldOf(fallback));
    expect(h1Count(fallback)).toBe(1);
  });

  it('other sections are demoted (one h1); without a visible magic section: the built-in page', async () => {
    state.template = { snapshot: { sections: [heroSection(), articleSection()] } };
    const html = await render();
    expect(html).toContain('<h2 data-hero="">Hero</h2>');
    expect(h1Count(html)).toBe(1);
    state.template = { snapshot: { sections: [heroSection()] } };
    const fallback = await render();
    expect(fallback).not.toContain('data-hero');
    expect(fallback).toContain('data-blog-article');
  });

  it('redirects run before the template is used', async () => {
    state.template = { snapshot: { sections: [articleSection()] } };
    await expect(render('hello')).rejects.toThrow('308 /blog/hej');
  });

  it('settings of the template apply: share, tags and the body toggles', async () => {
    state.template = { snapshot: { sections: [articleSection({ show_share: false, show_tags: false })] } };
    const html = await render();
    expect(seen.share).toBe(0);
    expect(html).not.toContain('rel="tag"');
  });

  it('the store creative progress bar replaces the article bar', async () => {
    expect(await render()).toContain('data-blog-progress');
    state.store = { ...STORE, theme_customizations: { motion: { creative: { enabled: true, progress: 'bar' } } } };
    expect(await render()).not.toContain('data-blog-progress');
  });
});

// ── M186: author entity, byline link, author box, JSON-LD emission rule ───

const AUTHOR = {
  id: 'a1',
  slug: 'anna-berg',
  name: 'Anna Berg',
  avatar: { url: '/uploads/content/a1.webp', width: 400, height: 400 },
  job_title: 'Redaktör',
  bio: 'Skriver om kaffe.',
  links: [{ kind: 'x', url: 'https://x.com/anna' }],
  post_count: 3,
  translations: [{ locale: 'sv', slug: 'anna-berg' }],
  created_at: '2026-12-14T10:00:00.000Z',
  updated_at: '2026-12-14T12:00:00.000Z',
};
const graphOf = (html: string) => JSON.parse(ldOf(html)[0]!) as { '@graph': Record<string, unknown>[] };

describe('M186 blog post authors and structured data', () => {
  it('one JSON-LD graph: BlogPosting with the Person author, publisher logo, isPartOf; BreadcrumbList', async () => {
    state.post = { ...POST, author: AUTHOR, cover: { url: '/uploads/c.jpg', alt: null, width: 1600, height: 900 } };
    state.store = { ...STORE, logo_url: '/uploads/logo.png' };
    const html = await render();
    expect(ldOf(html)).toHaveLength(1);
    const [posting, crumbs] = graphOf(html)['@graph'];
    expect(posting['@type']).toBe('BlogPosting');
    expect(posting.author).toMatchObject({ '@type': 'Person', '@id': 'https://anna.se/blog/author/anna-berg#person', name: 'Anna Berg', jobTitle: 'Redaktör', sameAs: ['https://x.com/anna'] });
    expect(posting.publisher).toEqual({
      '@type': 'Organization',
      '@id': 'https://anna.se/#organization',
      name: 'Anna',
      url: 'https://anna.se',
      logo: { '@type': 'ImageObject', url: 'https://api.example.com/uploads/logo.png' },
    });
    expect(posting.image).toEqual([{ '@type': 'ImageObject', url: 'https://api.example.com/uploads/c.jpg', width: 1600, height: 900 }]);
    expect(posting.isPartOf).toEqual({ '@type': 'Blog', '@id': 'https://anna.se/blog#blog', name: 'title', url: 'https://anna.se/blog' });
    expect(crumbs['@type']).toBe('BreadcrumbList');
  });

  it('D7: JSON-LD also on a noindex request; not on a DRAFT store, an owner preview or a fallback render', async () => {
    state.noindex = true;
    expect(ldOf(await render())).toHaveLength(1);
    state.noindex = false;
    state.store = { ...STORE, status: 'DRAFT' };
    expect(ldOf(await render())).toHaveLength(0);
    state.store = { ...STORE, status: 'LIVE' };
    expect(ldOf(await render())).toHaveLength(1);
    state.post = { ...POST, preview: true };
    state.token = 'owner';
    expect(ldOf(await render())).toHaveLength(0);
    state.post = { ...POST, requested_locale: 'en', translations: [{ locale: 'sv', slug: 'hej', title: 'Hej' }] };
    state.token = null;
    state.focus = { host: 'x' };
    expect(ldOf(await render('hej', { lang: 'en' }))).toHaveLength(0);
  });

  it('typed legacy name: Person {name}, no byline link, no author box; no author: the store Organization', async () => {
    state.post = { ...POST, author_name: ' Sara ' };
    let html = await render();
    expect((graphOf(html)['@graph'][0] as { author: unknown }).author).toEqual({ '@type': 'Person', name: 'Sara' });
    expect(html).not.toContain('rel="author"');
    expect(html).not.toContain('data-blog-author-box');
    state.post = { ...POST };
    html = await render();
    expect((graphOf(html)['@graph'][0] as { author: unknown }).author).toEqual({
      '@type': 'Organization',
      '@id': 'https://anna.se/#organization',
      name: 'Anna',
      url: 'https://anna.se',
    });
  });

  it('entity: byline links to the author page; the author box shows the profile; template toggle hides the box', async () => {
    state.post = { ...POST, author: AUTHOR };
    let html = await render();
    expect(html).toMatch(/<a rel="author"[^>]*href="\/blog\/author\/anna-berg"/);
    expect(html).toContain('data-blog-author-box');
    expect(html).toContain('Skriver om kaffe.');
    expect(html).toContain('rel="me noopener noreferrer"');
    state.template = { snapshot: { sections: [articleSection({ show_author_box: false })] } };
    html = await render();
    expect(html).not.toContain('data-blog-author-box');
    expect(html).toContain('rel="author"');
  });

  it('an author without public posts in the locale has no link and no box', async () => {
    state.post = { ...POST, author: { ...AUTHOR, post_count: 0 } };
    const html = await render();
    expect(html).not.toContain('rel="author"');
    expect(html).not.toContain('data-blog-author-box');
    expect(html).toContain('Anna Berg');
    // JSON-LD follows the byline: the Person has no url to a missing page.
    const person = graphOf(html)['@graph'][0]!.author as Record<string, unknown>;
    expect(person['@type']).toBe('Person');
    expect(person.name).toBe('Anna Berg');
    expect(person).not.toHaveProperty('url');
  });

  it('byline hidden (blog or section toggle): JSON-LD author is only a name', async () => {
    state.post = { ...POST, author: AUTHOR, blog: { ...POST.blog, show_author: false } };
    let author = graphOf(await render())['@graph'][0]!.author as Record<string, unknown>;
    expect(author).toEqual({ '@type': 'Person', name: 'Anna Berg' });
    state.post = { ...POST, author: AUTHOR };
    state.template = { snapshot: { sections: [articleSection({ show_author: false })] } };
    author = graphOf(await render())['@graph'][0]!.author as Record<string, unknown>;
    expect(author).toEqual({ '@type': 'Person', name: 'Anna Berg' });
  });

  it('a multi-line excerpt reaches JSON-LD description with collapsed whitespace', async () => {
    state.post = { ...POST, meta_desc: null, excerpt: 'Rad ett\n\n  rad två' };
    expect(graphOf(await render())['@graph'][0]!.description).toBe('Rad ett rad två');
  });
});
