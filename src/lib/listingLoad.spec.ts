import { beforeEach, describe, expect, it, vi } from 'vitest';

const getProducts = vi.fn();
const getProductsPage = vi.fn();
vi.mock('./api', () => ({
  storefront: {
    getProducts: (...a: unknown[]) => getProducts(...a),
    getProductsPage: (...a: unknown[]) => getProductsPage(...a),
  },
}));

import { loadListing } from './listingLoad';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
const paged = (items: unknown[], total: number, page = 1, limit = items.length) => ({
  items,
  total,
  page,
  limit,
  has_more: page * limit < total,
  legacy: false,
});

const QUERY = { locale: 'sv', search: 'mugg', category: 'dead', creator_category: 'kok' };

beforeEach(() => {
  getProducts.mockReset();
  getProductsPage.mockReset();
});

describe('loadListing', () => {
  it('probes with page 1 and one item (no sort, no dead category)', async () => {
    getProductsPage.mockResolvedValueOnce(paged(rows(1), 3));
    getProducts.mockResolvedValueOnce(rows(3));
    await loadListing('namez-se', { queryParams: QUERY, sort: 'price_asc' }, 'se');
    expect(getProductsPage).toHaveBeenCalledTimes(1);
    expect(getProductsPage).toHaveBeenCalledWith(
      'namez-se',
      { locale: 'sv', creator_category: 'kok', search: 'mugg', page: 1, limit: 1 },
      'se',
    );
  });

  it('a failed probe falls back to today\'s request', async () => {
    getProductsPage.mockRejectedValueOnce(new Error('down'));
    getProducts.mockResolvedValueOnce(rows(5));
    const res = await loadListing('namez-se', { queryParams: QUERY }, undefined);
    expect(res).toEqual({ mode: 'legacy', products: rows(5) });
    expect(getProducts).toHaveBeenCalledWith('namez-se', QUERY, undefined);
  });

  it('an array probe (older API) is the full list: no second request', async () => {
    getProductsPage.mockResolvedValueOnce({ items: rows(80), total: 80, page: 1, limit: 80, has_more: false, legacy: true });
    const res = await loadListing('namez-se', { queryParams: QUERY, sort: 'newest' }, undefined);
    expect(res).toEqual({ mode: 'legacy', products: rows(80) });
    expect(getProductsPage).toHaveBeenCalledTimes(1);
    expect(getProducts).not.toHaveBeenCalled();
  });

  it('a total of 60 stays legacy with today\'s exact request', async () => {
    getProductsPage.mockResolvedValueOnce(paged(rows(1), 60));
    getProducts.mockResolvedValueOnce(rows(60));
    const res = await loadListing('namez-se', { queryParams: QUERY, sort: 'price_desc' }, 'se');
    expect(res).toEqual({ mode: 'legacy', products: rows(60) });
    expect(getProductsPage).toHaveBeenCalledTimes(1);
    expect(getProducts).toHaveBeenCalledTimes(1);
    expect(getProducts).toHaveBeenCalledWith('namez-se', QUERY, 'se');
  });

  it('a total of 61 loads the first page of 60 with the sort, nothing else', async () => {
    getProductsPage.mockResolvedValueOnce(paged(rows(1), 61));
    getProductsPage.mockResolvedValueOnce(paged(rows(60), 61, 1, 60));
    const res = await loadListing('namez-se', { queryParams: QUERY, sort: 'price_desc' }, 'se');
    expect(getProductsPage).toHaveBeenCalledTimes(2);
    expect(getProductsPage).toHaveBeenLastCalledWith(
      'namez-se',
      { locale: 'sv', creator_category: 'kok', search: 'mugg', sort: 'price_desc', page: 1, limit: 60 },
      'se',
    );
    expect(getProducts).not.toHaveBeenCalled();
    expect(res).toEqual({
      mode: 'server',
      products: rows(60),
      pagination: {
        total: 61,
        pageSize: 60,
        hasMore: true,
        request: { locale: 'sv', creator_category: 'kok', search: 'mugg', sort: 'price_desc' },
      },
    });
  });

  it('an unknown sort is the default order (not sent)', async () => {
    getProductsPage.mockResolvedValueOnce(paged(rows(1), 100));
    getProductsPage.mockResolvedValueOnce(paged(rows(60), 100, 1, 60));
    const res = await loadListing('s', { queryParams: { locale: 'ar' }, sort: 'popular' }, undefined);
    expect(getProductsPage).toHaveBeenLastCalledWith('s', { locale: 'ar', page: 1, limit: 60 }, undefined);
    expect(res.mode === 'server' && res.pagination.request).toEqual({ locale: 'ar' });
  });

  it('a first page answered as an array falls back to legacy with it', async () => {
    getProductsPage.mockResolvedValueOnce(paged(rows(1), 100));
    getProductsPage.mockResolvedValueOnce({ items: rows(100), total: 100, page: 1, limit: 100, has_more: false, legacy: true });
    const res = await loadListing('s', { queryParams: { locale: 'sv' } }, undefined);
    expect(res).toEqual({ mode: 'legacy', products: rows(100) });
  });

  // Smart search (store app): the `search_meta` of the answer rides along.
  describe('search meta', () => {
    const META = { mode: 'corrected' as const, corrected: 'mugg' };

    it('legacy mode takes it from the probe (the full list is a plain array)', async () => {
      getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 3), search_meta: META });
      getProducts.mockResolvedValueOnce(rows(3));
      const res = await loadListing('namez-se', { queryParams: QUERY }, undefined);
      expect(res).toEqual({ mode: 'legacy', products: rows(3), searchMeta: META });
    });

    it('server mode takes it from the page it renders', async () => {
      getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 200), search_meta: { mode: 'exact' } });
      getProductsPage.mockResolvedValueOnce({ ...paged(rows(60), 200, 1, 60), search_meta: META });
      const res = await loadListing('namez-se', { queryParams: QUERY }, undefined);
      expect(res.mode).toBe('server');
      expect(res.searchMeta).toEqual(META);
    });

    it('no block: no key in either mode', async () => {
      getProductsPage.mockResolvedValueOnce(paged(rows(1), 3));
      getProducts.mockResolvedValueOnce(rows(3));
      expect('searchMeta' in (await loadListing('namez-se', { queryParams: QUERY }, undefined))).toBe(false);
      getProductsPage.mockResolvedValueOnce(paged(rows(1), 200));
      getProductsPage.mockResolvedValueOnce(paged(rows(60), 200, 1, 60));
      expect('searchMeta' in (await loadListing('namez-se', { queryParams: QUERY }, undefined))).toBe(false);
    });
  });
});

// Smart search stage 2: related products exist in the paged answer only, so
// a search that has them is rendered from pages whatever its size.
describe('loadListing with related products (search_meta.semantic)', () => {
  const NEAR = { mode: 'exact' as const, semantic: true as const, near_ids: ['p2'] };

  it('a small result with related products is loaded as a page, never as the full list', async () => {
    getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 3), search_meta: { mode: 'exact', semantic: true } });
    getProductsPage.mockResolvedValueOnce({ ...paged(rows(3), 3, 1, 60), search_meta: NEAR });
    const res = await loadListing('namez-se', { queryParams: QUERY }, 'se');
    expect(getProducts).not.toHaveBeenCalled();
    expect(getProductsPage).toHaveBeenLastCalledWith('namez-se', { locale: 'sv', creator_category: 'kok', search: 'mugg', page: 1, limit: 60 }, 'se');
    expect(res).toMatchObject({ mode: 'server', products: rows(3), searchMeta: NEAR, pagination: { total: 3, hasMore: false } });
  });

  it('a sorted small result keeps the full-list request: a sorted list has no related products', async () => {
    getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 3), search_meta: { mode: 'relaxed', semantic: true, suggestions: ['mugg'] } });
    getProducts.mockResolvedValueOnce(rows(2));
    const res = await loadListing('namez-se', { queryParams: QUERY, sort: 'price_asc' }, 'se');
    expect(getProducts).toHaveBeenCalledTimes(1);
    expect(getProductsPage).toHaveBeenCalledTimes(1);
    // The meta of that list says nothing about related products.
    expect(res).toEqual({ mode: 'legacy', products: rows(2), searchMeta: { mode: 'relaxed', suggestions: ['mugg'] } });
  });

  it('sorted and related-only: the full list is the plain title search, with no search meta', async () => {
    getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 2), search_meta: { mode: 'relaxed', semantic: true, near_only: true, near_ids: ['p1'] } });
    getProducts.mockResolvedValueOnce([]);
    const res = await loadListing('namez-se', { queryParams: QUERY, sort: 'price_asc' }, 'se');
    expect(res).toEqual({ mode: 'legacy', products: [] });
  });

  it('the same small result without them keeps the full-list request of before', async () => {
    getProductsPage.mockResolvedValueOnce({ ...paged(rows(1), 3), search_meta: { mode: 'exact' } });
    getProducts.mockResolvedValueOnce(rows(3));
    const res = await loadListing('namez-se', { queryParams: QUERY }, 'se');
    expect(getProducts).toHaveBeenCalledTimes(1);
    expect(getProductsPage).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ mode: 'legacy', products: rows(3), searchMeta: { mode: 'exact' } });
  });
});
