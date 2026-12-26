// Loads the products of a listing route (/products, a collection page) and
// decides between the legacy full list and the opt-in server pagination.
//
// The size is learnt cheaply: a probe asks for page 1 with one item and
// reads `total` (one count-sized request, cached under the store tag). At or
// below LISTING_SERVER_THRESHOLD the route makes today's exact request, so
// its output is unchanged; above it, only the first page (or the `?page=N`
// page, M166 A) is loaded. There is never a second full fetch.

import { storefront } from './api';
import type { MarketRef } from './market';
import { withoutNear, type SearchMeta } from './searchMeta';
import {
  LISTING_PAGE_SIZE,
  LISTING_SERVER_THRESHOLD,
  listingApiSort,
  type ListingPagination,
} from './listingPaging';

/**
 * `searchMeta`: smart search only (the API sent `search_meta`), absent
 * otherwise. The full-list answer of legacy mode is a plain array, so there
 * the block is the one of the probe (same search, same store).
 */
export type ListingLoadResult<T> =
  | { mode: 'legacy'; products: T[]; searchMeta?: SearchMeta }
  | { mode: 'server'; products: T[]; pagination: ListingPagination; searchMeta?: SearchMeta };

export async function loadListing<T>(
  slug: string,
  input: {
    /**
     * Today's request of the route (legacy mode sends exactly this). A route
     * of a store with card settings adds `card: '1'` last (`cardQuery`); the
     * first page then asks for it too. The probe of such a store never
     * does: it only counts.
     * A store with the supplier_sync app sends `card: '2'` and a `limit`
     * (`unpagedLimitQuery`), which only the legacy request carries. Its
     * probe asks for the trimmed card too (the one probed product would
     * otherwise be read with all its variants), and a failed probe does not
     * fall back to the legacy request: that request is capped for such a
     * store, so it would render the first 100 products of a large catalogue
     * as if they were all of it. The paged request is made instead.
     */
    queryParams: Record<string, string>;
    /** The URL `?sort=` value. */
    sort?: string;
    /**
     * M166 A: page to load in server mode (`?page=N`, default 1). Legacy
     * mode renders the full list, so a page above 1 does not exist there
     * (the route answers 404).
     */
    page?: number;
  },
  market?: MarketRef,
): Promise<ListingLoadResult<T>> {
  const { queryParams, sort } = input;
  const page = input.page && input.page > 1 ? input.page : 1;
  const legacy = async (searchMeta?: SearchMeta): Promise<ListingLoadResult<T>> => ({
    mode: 'legacy',
    products: (await storefront.getProducts(slug, queryParams, market)) as T[],
    ...(searchMeta ? { searchMeta } : {}),
  });

  const request: ListingPagination['request'] = { locale: queryParams.locale };
  if (queryParams.creator_category) request.creator_category = queryParams.creator_category;
  if (queryParams.search) request.search = queryParams.search;

  const trimmed = queryParams.card === '2';
  let probe;
  try {
    probe = await storefront.getProductsPage(slug, { ...request, page: 1, limit: 1, ...(trimmed ? { card: '2' as const } : {}) }, market);
  } catch {
    if (!trimmed) return legacy();
    probe = null;
  }
  if (probe) {
    // An older API ignored `page` and answered the full list: use it as is.
    if (probe.legacy) return { mode: 'legacy', products: probe.items as T[] };
    // Smart search added related products: they exist in the paged answer
    // only (the full list never carries them), so the search is rendered
    // from pages whatever its size. Without them: the request of before.
    // A sorted list has no related products either (the API adds them in
    // relevance order only), so it keeps the full-list request too.
    if (probe.total <= LISTING_SERVER_THRESHOLD) {
      if (!probe.search_meta?.semantic) return legacy(probe.search_meta);
      if (listingApiSort(sort)) return legacy(withoutNear(probe.search_meta));
    }
  }

  const apiSort = listingApiSort(sort);
  if (apiSort) request.sort = apiSort;
  const first = await storefront.getProductsPage(
    slug,
    { ...request, page, limit: LISTING_PAGE_SIZE, ...(queryParams.card === '1' || queryParams.card === '2' ? { card: queryParams.card } : {}) },
    market,
  );
  if (first.legacy) return { mode: 'legacy', products: first.items as T[] };
  return {
    mode: 'server',
    products: first.items as T[],
    pagination: {
      total: first.total,
      pageSize: LISTING_PAGE_SIZE,
      hasMore: first.has_more,
      ...(page > 1 ? { page } : {}),
      request,
    },
    ...(first.search_meta ? { searchMeta: first.search_meta } : {}),
  };
}
