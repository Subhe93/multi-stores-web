import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// M184 index, search and term archives: the search / page canonicals, the
// sticky read, the past-the-end 404, the term slug 308 and the metadata
// rules (search noindex without canonical, page > 1 self canonical).

const state = {
  store: {} as Record<string, unknown>,
  list: {} as Record<string, unknown>,
  token: null as string | null,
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
    getBlogCategories: async () => [],
    getBlogSidebar: async () => null,
  },
  resolveMediaUrl: (u?: string | null) => u ?? '',
  getSingleReadPreviewToken: async () => state.token,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestNoindex: async () => false,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({
  requestFocusedStorefront: async () => null,
  redirectFocusedBrowsing: async () => undefined,
}));
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));

import BlogIndexPage, { generateMetadata as indexMetadata } from './page';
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
