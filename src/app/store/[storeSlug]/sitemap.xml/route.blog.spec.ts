import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NAMEZ_EU, NAMEZ_SE } from '@/lib/localePaths.fixtures';
import { blogPostAlternates } from '@/lib/blog/paths';

// M184 6.6: blog entries in the store sitemap. Only with the blog app on, not
// focused, not noindex; a failed blog read never breaks the sitemap; the
// entry alternates equal the post page hreflang.

const data = {
  locales: ['sv', 'en'],
  primaryLocale: 'sv',
  home: null,
  static_pages: [],
  landing_pages: [],
  products: [{ slug: 'x', lastmod: '2026-11-01T00:00:00.000Z' }],
  collections: [],
  legal_pages: [],
};

const blog = {
  index_locales: ['sv', 'en'],
  index_lastmod: '2026-12-01T00:00:00.000Z',
  posts: [{ slugs: { sv: 'hej', en: 'hello' }, lastmod: '2026-12-01T00:00:00.000Z' }],
  categories: [{ slugs: { sv: 'nyheter' }, lastmod: null }],
  tags: [{ slugs: { en: 'red' }, lastmod: null }],
};

const store = { current: {} as Record<string, unknown> };
const getSitemapData = vi.fn(async (): Promise<unknown> => data);
const getBlogSitemap = vi.fn(async (): Promise<unknown> => blog);

vi.mock('@/lib/api', () => ({
  storefront: {
    getSitemapData: (...a: unknown[]) => getSitemapData(...(a as [])),
    getStore: vi.fn(async () => store.current),
    getBlogSitemap: (...a: unknown[]) => getBlogSitemap(...(a as [])),
  },
}));

import { GET } from './route';

const BLOG_ON = { blog: { enabled: true } };

async function xmlFor(host = 'anna.se', headers: Record<string, string> = {}, slug = 'anna') {
  const res = await GET(new Request(`https://${host}/sitemap.xml`, { headers: { host, ...headers } }), {
    params: Promise.resolve({ storeSlug: slug }),
  });
  return res.text();
}
const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
function entryAlternates(xml: string, loc: string): Record<string, string> {
  const block = xml.split('<url>').find((b) => b.includes(`<loc>${loc}</loc>`)) ?? '';
  return Object.fromEntries([...block.matchAll(/hreflang="([^"]*)" href="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

beforeEach(() => {
  getSitemapData.mockClear();
  getBlogSitemap.mockClear();
  store.current = { custom_domain: 'anna.se', apps: BLOG_ON };
});

describe('store sitemap.xml blog entries', () => {
  it('lists index, posts, categories and tags per locale with their own slugs', async () => {
    const xml = await xmlFor();
    const blogLocs = locs(xml).filter((l) => l.includes('/blog'));
    expect(blogLocs).toEqual([
      'https://anna.se/blog',
      'https://anna.se/en/blog',
      'https://anna.se/blog/hej',
      'https://anna.se/en/blog/hello',
      'https://anna.se/blog/category/nyheter',
      'https://anna.se/en/blog/tag/red',
    ]);
    const page = blogPostAlternates({
      storeSlug: 'anna',
      store: { custom_domain: 'anna.se', language_config: { primary_locale: 'sv', secondary_locales: ['en'] } },
      translations: [{ locale: 'sv', slug: 'hej' }, { locale: 'en', slug: 'hello' }],
      locale: 'sv',
    });
    expect(entryAlternates(xml, 'https://anna.se/en/blog/hello')).toEqual(page.languages);
    // Product entries are untouched.
    expect(locs(xml)).toContain('https://anna.se/products/x');
  });

  it('blog app off: no blog read, no blog entries', async () => {
    store.current = { custom_domain: 'anna.se' };
    const xml = await xmlFor();
    expect(getBlogSitemap).not.toHaveBeenCalled();
    expect(xml).not.toContain('/blog');
  });

  it('focused storefront: no blog entries', async () => {
    store.current = {
      custom_domain: 'anna.se',
      apps: BLOG_ON,
      checkout: { external_site_url: 'https://anna.example/', external_focus: true },
    };
    const xml = await xmlFor();
    expect(getBlogSitemap).not.toHaveBeenCalled();
    expect(xml).not.toContain('/blog');
  });

  it('a failed blog read keeps the rest of the sitemap', async () => {
    getBlogSitemap.mockRejectedValueOnce(new Error('down'));
    const xml = await xmlFor();
    expect(xml).not.toContain('/blog');
    expect(locs(xml)).toContain('https://anna.se/products/x');
  });

  it('market with locale paths: blog post listed under every root of its locales only', async () => {
    getSitemapData.mockResolvedValueOnce({ ...data, market: NAMEZ_EU, markets: [NAMEZ_SE, NAMEZ_EU] });
    getBlogSitemap.mockResolvedValueOnce({
      index_locales: [],
      index_lastmod: null,
      posts: [{ slugs: { en: 'hello', de: 'hallo' }, lastmod: null }],
      categories: [],
      tags: [],
    });
    store.current = { custom_domain: null, apps: BLOG_ON };
    const xml = await xmlFor('namez.shop', { 'x-market': 'eu' }, 'namez-se');
    const blogLocs = locs(xml).filter((l) => l.includes('/blog'));
    expect(blogLocs).toEqual(['https://namez.shop/blog/hello', 'https://namez.shop/de-de/blog/hallo', 'https://namez.shop/de-at/blog/hallo']);
    const alt = entryAlternates(xml, 'https://namez.shop/de-at/blog/hallo');
    expect(alt['de-AT']).toBe('https://namez.shop/de-at/blog/hallo');
    expect(alt.en).toBe('https://namez.shop/blog/hello');
    expect(Object.keys(alt).some((k) => k.startsWith('fr') || k.startsWith('sv'))).toBe(false);
  });
});
