import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// M184 post route: app switch, the slug / locale redirects (308 / 307 D5),
// previews never redirect, embeds become cards, JSON-LD only when indexable,
// canonical + hreflang from the public translations.

const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';

const state = {
  store: {} as Record<string, unknown>,
  post: {} as Record<string, unknown>,
  token: null as string | null,
  focus: null as unknown,
  noindex: false,
  postError: null as unknown,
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
  productLinkRewriter: async () => ({ html: async (h: string) => h, refSlug: () => null }),
}));
vi.mock('@/lib/preloadSections', () => ({
  preloadBlogProducts: async (_s: string, ids: string[]) => {
    seen.preloadIds = ids;
    return Object.fromEntries(ids.map((id) => [id, { id, title: `P ${id.slice(-1)}` }]));
  },
}));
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
