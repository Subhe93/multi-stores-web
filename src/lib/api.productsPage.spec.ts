import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storefront, toProductsPage } from './api';

// Paged product list helper (opt-in pagination contract).

let urls: string[];
let answer: unknown;

beforeEach(() => {
  urls = [];
  answer = { items: [], total: 0, page: 1, limit: 24, has_more: false };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ data: answer }) } as Response;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const path = (u: string) => u.replace(/^.*\/storefront/, '');

describe('storefront.getProductsPage URL', () => {
  it('writes the keys in a fixed order whatever the input order', async () => {
    await storefront.getProductsPage('namez-se', {
      limit: 60,
      page: 2,
      sort: 'price_desc',
      search: 'mugg',
      creator_category_id: 'abc',
      creator_category: 'kok',
      locale: 'sv',
    });
    expect(path(urls[0])).toBe(
      '/namez-se/products?locale=sv&creator_category=kok&creator_category_id=abc&search=mugg&sort=price_desc&page=2&limit=60',
    );
  });

  it('omits empty optional filters', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'ar', page: 1, limit: 1, search: '' });
    expect(path(urls[0])).toBe('/namez-se/products?locale=ar&page=1&limit=1');
  });

  it('appends the market (and preview) suffix', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 1, limit: 1 }, 'se');
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 1, limit: 1 }, { key: 'no', preview: true });
    expect(path(urls[0])).toBe('/namez-se/products?locale=sv&page=1&limit=1&market=se');
    expect(path(urls[1])).toBe('/namez-se/products?locale=sv&page=1&limit=1&market=no&preview=1');
  });

  it('encodes free-text search', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 1, limit: 1, search: 'röd & blå' });
    expect(path(urls[0])).toBe('/namez-se/products?locale=sv&search=r%C3%B6d+%26+bl%C3%A5&page=1&limit=1');
  });

  it('passes a paged answer through', async () => {
    answer = { items: [{ id: 'a' }], total: 61, page: 1, limit: 60, has_more: true };
    await expect(storefront.getProductsPage('s', { locale: 'sv', page: 1, limit: 60 })).resolves.toEqual({
      items: [{ id: 'a' }],
      total: 61,
      page: 1,
      limit: 60,
      has_more: true,
      legacy: false,
    });
  });

  it('an array (older API) becomes one complete legacy page', async () => {
    answer = [{ id: 'a' }, { id: 'b' }];
    await expect(storefront.getProductsPage('s', { locale: 'sv', page: 1, limit: 1 })).resolves.toEqual({
      items: [{ id: 'a' }, { id: 'b' }],
      total: 2,
      page: 1,
      limit: 2,
      has_more: false,
      legacy: true,
    });
  });

  it('getProducts is unchanged', async () => {
    answer = [];
    await storefront.getProducts('namez-se', { locale: 'sv', limit: '4' }, 'se');
    await storefront.getProducts('namez-se');
    expect(path(urls[0])).toBe('/namez-se/products?locale=sv&limit=4&market=se');
    expect(path(urls[1])).toBe('/namez-se/products');
  });
});

describe('toProductsPage', () => {
  it('throws on any other shape', () => {
    for (const bad of [null, undefined, 'x', 3, {}, { items: [] }, { items: {}, total: 1 }, { items: [], total: '1' }]) {
      expect(() => toProductsPage(bad)).toThrow();
    }
  });
});

// Smart search (store app): the optional `search_meta` block of a page.
describe('search_meta', () => {
  const base = { items: [{ id: 'a' }], total: 1, page: 1, limit: 24, has_more: false };

  it('absent or malformed: the page has no such key', () => {
    for (const extra of [{}, { search_meta: null }, { search_meta: 'exact' }, { search_meta: { mode: 'other' } }, { search_meta: { mode: 'corrected' } }]) {
      const page = toProductsPage({ ...base, ...extra });
      expect('search_meta' in page).toBe(false);
    }
    // The array of an older API never carries it.
    expect('search_meta' in toProductsPage([{ id: 'a' }])).toBe(false);
  });

  it('a block of the contract is kept, cleaned', () => {
    expect(toProductsPage({ ...base, search_meta: { mode: 'exact' } }).search_meta).toEqual({ mode: 'exact' });
    expect(toProductsPage({ ...base, search_meta: { mode: 'corrected', corrected: 'troja' } }).search_meta).toEqual({
      mode: 'corrected',
      corrected: 'troja',
    });
    expect(toProductsPage({ ...base, search_meta: { mode: 'relaxed', suggestions: ['mugg', 7], extra: 1 } }).search_meta).toEqual({
      mode: 'relaxed',
      suggestions: ['mugg'],
    });
    expect(toProductsPage({ ...base, search_meta: { mode: 'relaxed' } }).search_meta).toEqual({ mode: 'relaxed' });
  });

  it('getProductsPage hands it over next to the facets', async () => {
    answer = { ...base, facets: null, search_meta: { mode: 'corrected', corrected: 'mugg' } };
    const page = await storefront.getProductsPage('s', { locale: 'sv', page: 1, limit: 24, search: 'mgug', facets: '1' });
    expect(page.search_meta).toEqual({ mode: 'corrected', corrected: 'mugg' });
    expect(page.items).toEqual([{ id: 'a' }]);
  });
});

// A list request with a search never lands in the Next data cache (unbounded
// keys); every other list keeps the store tag. Production options only: a
// dev build reads everything no-store.
describe('cache options of a list read', () => {
  type Call = { url: string; init: RequestInit & { next?: { tags?: string[] } } };
  let calls: Call[];

  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        const data = url.includes('/cache-config') ? { enabled: true } : url.includes('page=') ? { items: [], total: 0, page: 1, limit: 24, has_more: false } : [];
        return { ok: true, status: 200, json: async () => ({ data }) } as Response;
      }),
    );
    vi.stubEnv('NODE_ENV', 'production');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const listCall = () => calls.find((c) => c.url.includes('/products'))!;

  it('paged list without a search: cached under the store tag', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 1, limit: 24, creator_category: 'kok' }, 'se');
    expect(listCall().init.cache).not.toBe('no-store');
    expect(listCall().init.next?.tags?.length).toBeGreaterThan(0);
  });

  it('paged list with a search: no-store, no tag, the same URL as before', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 2, limit: 24, search: 'mugg', sort: 'price_asc' }, 'se');
    expect(path(listCall().url)).toBe('/namez-se/products?locale=sv&search=mugg&sort=price_asc&page=2&limit=24&market=se');
    expect(listCall().init.cache).toBe('no-store');
    expect(listCall().init.next).toBeUndefined();
  });

  it('an empty search is not a search', async () => {
    await storefront.getProductsPage('namez-se', { locale: 'sv', page: 1, limit: 24, search: '' });
    expect(listCall().init.cache).not.toBe('no-store');
    expect(listCall().init.next?.tags?.length).toBeGreaterThan(0);
  });

  it('the full-list request follows the same rule', async () => {
    await storefront.getProducts('namez-se', { locale: 'sv', search: 'mugg' });
    expect(path(listCall().url)).toBe('/namez-se/products?locale=sv&search=mugg');
    expect(listCall().init.cache).toBe('no-store');
    expect(listCall().init.next).toBeUndefined();
    calls = [];
    await storefront.getProducts('namez-se', { locale: 'sv' });
    expect(listCall().init.cache).not.toBe('no-store');
    expect(listCall().init.next?.tags?.length).toBeGreaterThan(0);
    calls = [];
    await storefront.getProducts('namez-se');
    expect(listCall().init.next?.tags?.length).toBeGreaterThan(0);
  });
});
