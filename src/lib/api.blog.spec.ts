import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blogPostsQuery, storefront } from './api';

// M184 9.3: fixed-order blog list query (one cache entry per equal request),
// search reads never cached, slugs encoded once.

let calls: { url: string; init: RequestInit & { next?: { tags?: string[] } } }[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/cache-config')) return { ok: true, status: 200, json: async () => ({ data: { enabled: true } }) } as Response;
      return { ok: true, status: 200, json: async () => ({ data: { items: [], total: 0, page: 1, limit: 10, has_more: false } }) } as Response;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const path = (u: string) => u.replace(/^.*\/storefront/, '');

describe('blogPostsQuery', () => {
  it('fixed key order whatever the input order; page 1 and off flags are not sent', () => {
    expect(
      blogPostsQuery({ exclude: 'a,b', sticky: true, featured: true, limit: 6, page: 2, s: 'röd & blå', tag: 't', category: 'c', locale: 'sv' }),
    ).toBe('locale=sv&category=c&tag=t&s=r%C3%B6d+%26+bl%C3%A5&page=2&limit=6&featured=1&sticky=1&exclude=a%2Cb');
    expect(blogPostsQuery({ locale: 'en', page: 1, featured: false, sticky: false })).toBe('locale=en');
    // M186: `author` right after `tag`.
    expect(blogPostsQuery({ page: 2, author: 'anna-berg', locale: 'sv' })).toBe('locale=sv&author=anna-berg&page=2');
    expect(blogPostsQuery({ author: 'åsa', tag: 't', locale: 'sv' })).toBe('locale=sv&tag=t&author=%C3%A5sa');
  });
});

describe('storefront blog reads', () => {
  // Production cache options: the store tag (dev builds read everything no-store).
  const postsCall = () => calls.find((c) => c.url.includes('/blog/posts'))!;

  it('list read is cached under the store tag; the market suffix is appended', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await storefront.getBlogPosts('anna', { locale: 'sv', page: 2 }, 'se');
    } finally {
      vi.unstubAllEnvs();
    }
    expect(path(postsCall().url)).toBe('/anna/blog/posts?locale=sv&page=2&market=se');
    expect(postsCall().init.cache).not.toBe('no-store');
    expect(postsCall().init.next?.tags?.length).toBeGreaterThan(0);
  });

  it('search read is no-store and carries no cache tag, also in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await storefront.searchBlogPosts('anna', { locale: 'sv', s: 'mugg' });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(path(postsCall().url)).toBe('/anna/blog/posts?locale=sv&s=mugg');
    expect(postsCall().init.cache).toBe('no-store');
    expect(postsCall().init.next).toBeUndefined();
  });

  it('post read encodes the decoded slug once and sends the locale', async () => {
    await storefront.getBlogPost('anna', 'hej världen', 'sv');
    expect(path(calls[0]!.url)).toBe('/anna/blog/posts/hej%20v%C3%A4rlden?locale=sv');
  });

  it('sidebar, categories and sitemap URLs', async () => {
    await storefront.getBlogSidebar('anna', 'ar', { key: 'eu', preview: true });
    await storefront.getBlogCategories('anna', 'en');
    await storefront.getBlogSitemap('anna', 'eu');
    expect(path(calls[0]!.url)).toBe('/anna/blog/sidebar?locale=ar&market=eu&preview=1');
    expect(path(calls[1]!.url)).toBe('/anna/blog/categories?locale=en');
    expect(path(calls[2]!.url)).toBe('/anna/blog/sitemap?market=eu');
  });
});

describe('published blog templates (M185)', () => {
  it('one public read per kind, under the store tag', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      for (const kind of ['index', 'post', 'category', 'tag', 'author'] as const) await storefront.getPublishedBlogTemplate('anna', kind);
    } finally {
      vi.unstubAllEnvs();
    }
    const reads = calls.filter((c) => c.url.includes('/v2/blog-'));
    expect(reads.map((c) => path(c.url))).toEqual([
      '/anna/v2/blog-index-template',
      '/anna/v2/blog-post-template',
      '/anna/v2/blog-category-template',
      '/anna/v2/blog-tag-template',
      '/anna/v2/blog-author-template',
    ]);
    for (const c of reads) expect(c.init.next?.tags?.length).toBeGreaterThan(0);
  });
});
