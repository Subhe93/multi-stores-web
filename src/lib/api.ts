import { cache } from 'react';
import { marketQuery, type MarketRef } from './market';
import { isStoreNotLiveError, PRODUCT_PREVIEW_COOKIE, STORE_PREVIEW_COOKIE, storeHomeHref } from './storeGate';
import { previewFetchOptions, previewTokenFor, readBrowserPreviewCookie, resolveStorefrontFetchOptions } from './storePreview';
import type { ListingApiSort } from './listingPaging';
import type { ApiFilterParams, ExplorerSort } from './listingFilters/query';
import { toListingFacets, type ListingFacets } from './listingFilters/types';
import { toSearchMeta, type SearchMeta } from './searchMeta';
import type { ProductShippingRates } from './productJsonLd';
import type { ProductPageContent } from './productContent';
import type { BlogPostsParams, BlogSidebarData, BlogSitemap, PublicCategory, PublicPost, PublicPostList } from './blog/types';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
export const API_ORIGIN = API_URL.replace(/\/api$/, '');

// Resolve image URLs — relative /uploads/... paths come from the API server
export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  // Inline images (data:) are complete as they are.
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  return `${API_ORIGIN}${url}`;
}

/** Error thrown by `api()` for a non-2xx response. */
export type ApiError = Error & {
  status?: number;
  code?: string;
  why?: string;
  /** ICU params of the coded message (e.g. `{label, max}`). */
  params?: Record<string, unknown>;
  field_id?: string;
  field_name?: string;
  /** Cart row id (order create) or line index (quote) the error refers to. */
  line_id?: string;
  line_index?: number;
  /** Personalization app: `PERSONALIZATION_INVALID` carries the evaluator errors (M4.1 §4.3). */
  errors?: unknown[];
  /** `CART_ITEMS_UNAVAILABLE` (409): the cart lines whose product / variant is gone. */
  unavailable?: unknown[];
  /** `CART_INSUFFICIENT_STOCK` (400): units of the stock row the cart may still take. */
  available?: number;
};

interface FetchOptions extends RequestInit {
  token?: string;
  next?: { revalidate?: number | false; tags?: string[] };
}

// Cache tag for everything belonging to a single store. Publishing or editing
// any store resource in the dashboard triggers revalidateTag(storeTag(slug)),
// so the storefront serves cached data yet reflects changes within seconds.
export const storeTag = (slug: string) => `store:${slug}`;

// Storefront data is cached for an hour as a fallback; on-demand revalidation
// (via /api/revalidate) is the primary freshness mechanism.
const STOREFRONT_REVALIDATE_SECONDS = 3600;

export async function api<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options;

  // Content-Type only with a body: on a browser GET it would turn the
  // cross-origin request into a CORS preflight + GET.
  const hasBody = fetchOptions.body != null;
  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(hasBody && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(fetchOptions.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${endpoint}`, {
    ...fetchOptions,
    headers,
  });

  // An error answer without a JSON body (a proxy's HTML 502/503 page, an
  // empty 429) still becomes an ApiError carrying its HTTP status, so
  // callers can tell "server unavailable" from "request rejected".
  const json = await res.json().catch((parseErr: unknown) => {
    if (res.ok) throw parseErr;
    return {};
  });

  if (!res.ok) {
    const err = new Error(json.message || 'API request failed') as ApiError;
    err.status = res.status;
    // Stable machine-readable error code (when present) for UI translation,
    // falling back to the English `message` above.
    err.code = typeof json.code === 'string' ? json.code : undefined;
    // Machine-readable reason next to some codes (b2b app M2.5:
    // B2B_REVERSE_CHARGE_NOT_CONFIRMED carries the decision's `why`).
    if (typeof json.why === 'string') err.why = json.why;
    // Personalization errors (M4.0 §4.2): ICU params and the field / cart
    // line they belong to. Only set when the API sent them.
    if (json.params && typeof json.params === 'object' && !Array.isArray(json.params)) err.params = json.params;
    if (typeof json.field_id === 'string') err.field_id = json.field_id;
    if (typeof json.field_name === 'string') err.field_name = json.field_name;
    if (typeof json.line_id === 'string') err.line_id = json.line_id;
    if (typeof json.line_index === 'number') err.line_index = json.line_index;
    if (Array.isArray(json.errors)) err.errors = json.errors;
    if (Array.isArray(json.unavailable)) err.unavailable = json.unavailable;
    // Cart stock refusal: `available` is also the `{available}` argument of
    // the translated message (`errors.CART_INSUFFICIENT_STOCK`).
    if (err.code === 'CART_INSUFFICIENT_STOCK' && typeof json.available === 'number' && Number.isFinite(json.available)) {
      err.available = json.available;
      err.params = { ...(err.params ?? {}), available: json.available };
    }
    // Cart / checkout / order calls of a store that is not LIVE (409
    // STORE_NOT_LIVE): send the browser to the store home, which renders
    // the coming-soon page. The error is still thrown for the caller.
    // The owner previewing the store (preview cookie) stays on the page:
    // the caller shows the error instead (only test payments are open).
    if (typeof window !== 'undefined' && isStoreNotLiveError(err) && !readBrowserPreviewCookie()) {
      window.location.assign(storeHomeHref(window.location.pathname));
    }
    throw err;
  }

  return json.data;
}

// Resolve cache options for a storefront read. Caching is production-only; in
// development we never cache so edits show instantly. In production each store
// carries a `cache_enabled` flag — when off, that store is served always-fresh.
// The flag fetch is store-tagged (toggling it triggers revalidation) and
// deduped per render via React cache(), so it adds no meaningful overhead.
const cacheOpts = cache(async (slug: string): Promise<FetchOptions> => {
  if (process.env.NODE_ENV !== 'production') return { cache: 'no-store' };
  // Browser fetch has no Next data cache, so tags / revalidate mean nothing
  // there; skip the cache-config round trip and use default fetch options.
  if (typeof window !== 'undefined') return {};

  let enabled = true;
  try {
    const cfg = await api<{ enabled: boolean }>(`/storefront/${slug}/cache-config`, {
      next: { tags: [storeTag(slug)], revalidate: 30 },
    });
    enabled = cfg.enabled;
  } catch {
    enabled = true; // fail open to cached behaviour on a flag-fetch hiccup
  }

  return enabled
    ? { next: { tags: [storeTag(slug)], revalidate: STOREFRONT_REVALIDATE_SECONDS } }
    : { cache: 'no-store' };
});

// ---------- Owner preview of a non-LIVE store (onboarding SPEC §3 / §7) ----------
//
// On the server the `ms_store_preview` cookie is read through a reader the
// store layout registers (`src/lib/storeGate.server.ts`), so this shared
// module never imports `next/headers`; in the browser `document.cookie` is
// read directly (the cookie is not HttpOnly). The token is attached only to
// the `storefront.*` reads of the slug it was accepted for, only while the
// public payload of that store is gated, and always with `cache: 'no-store'`.

type PreviewCookieReader = (cookieName: string) => Promise<string | null>;
let serverPreviewCookieReader: PreviewCookieReader | null = null;

/** Server side: registers how a preview cookie (by name) of the current request is read. */
export function registerServerPreviewCookieReader(reader: PreviewCookieReader): void {
  serverPreviewCookieReader = reader;
}

async function readPreviewCookie(cookieName: string = STORE_PREVIEW_COOKIE): Promise<string | null> {
  if (typeof window !== 'undefined') return readBrowserPreviewCookie(cookieName);
  if (!serverPreviewCookieReader) return null;
  try {
    return await serverPreviewCookieReader(cookieName);
  } catch {
    return null;
  }
}

/** Public (unauthenticated, normally cached) store payload, read once per request for the gate check. */
const publicStoreForGate = cache(async (slug: string): Promise<unknown> => {
  try {
    return await api(`/storefront/${slug}`, await cacheOpts(slug));
  } catch {
    return null;
  }
});

/**
 * Fetch options of a storefront read: the cached public options, or — for
 * a gated store whose preview cookie carries this slug's token — the
 * owner's Bearer token with no caching. Deduped per request on the server.
 */
const storefrontOpts = cache(async (slug: string): Promise<FetchOptions> => {
  const cookie = await readPreviewCookie();
  const fallback = await cacheOpts(slug);
  if (!cookie) return fallback;
  if (typeof window !== 'undefined') {
    // The browser cookie exists only while the store is gated (set by
    // StorePreviewUnlock, dropped by StorePreviewReset on a LIVE store), so
    // no extra gate read per call.
    const token = previewTokenFor(slug, cookie);
    return token ? previewFetchOptions(token) : fallback;
  }
  return resolveStorefrontFetchOptions({
    slug,
    store: (await publicStoreForGate(slug)) as { coming_soon?: boolean; paused?: boolean } | null,
    cookie,
    fallback,
  });
});

/** The owner preview token in force for this slug's storefront reads (null when not previewing). */
export async function getStorePreviewToken(slug: string): Promise<string | null> {
  const opts = await storefrontOpts(slug);
  return opts.token ?? null;
}

/**
 * Fetch options of a SINGLE-resource read (`GET /storefront/:slug/products/:productSlug`,
 * M184 also `GET /storefront/:slug/blog/posts/:postSlug`):
 * the store preview options when one is in force, else — on a LIVE store
 * too — the owner token of the `ms_product_preview` cookie bound to this
 * slug, with `cache: 'no-store'`, so the API may answer a DRAFT product to
 * its owner and that answer never lands in the Next data cache or under
 * the store tag. Every other storefront read keeps `storefrontOpts`
 * (lists stay public and cached). Deduped per request on the server.
 */
const singleReadOpts = cache(async (slug: string): Promise<FetchOptions> => {
  const opts = await storefrontOpts(slug);
  if (opts.token) return opts;
  const token = previewTokenFor(slug, await readPreviewCookie(PRODUCT_PREVIEW_COOKIE));
  return token ? previewFetchOptions(token) : opts;
});

/**
 * The owner token the single product read runs with (store preview cookie
 * or product preview cookie bound to this slug), null for the public.
 * M164: an owner preview never gets the cross-locale product redirect.
 */
export async function getProductPreviewToken(slug: string): Promise<string | null> {
  return (await singleReadOpts(slug)).token ?? null;
}

/**
 * M184: the same token for any single-resource read (a blog post preview
 * never gets the cross-locale or canonical-slug redirect either).
 */
export const getSingleReadPreviewToken = getProductPreviewToken;

/**
 * Fixed-order query of `GET /storefront/:slug/blog/posts` (M184), so equal
 * requests share one cache entry under the store tag. Page 1 sends no
 * `page`; flags are sent only when on.
 */
export function blogPostsQuery(params: BlogPostsParams): string {
  const q = new URLSearchParams();
  q.set('locale', params.locale);
  if (params.category) q.set('category', params.category);
  if (params.tag) q.set('tag', params.tag);
  if (params.author) q.set('author', params.author);
  if (params.s) q.set('s', params.s);
  if (params.page && params.page > 1) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.featured) q.set('featured', '1');
  if (params.sticky) q.set('sticky', '1');
  if (params.exclude) q.set('exclude', params.exclude);
  return q.toString();
}

/** Options of an uncached read: no data cache entry, no store tag (search). */
function uncached(opts: FetchOptions): FetchOptions {
  const rest = { ...opts };
  delete rest.next;
  return { ...rest, cache: 'no-store' };
}

/**
 * Options of a product list read. A request that carries a search text never
 * lands in the Next data cache (like the blog search): the keys are
 * unbounded and a cached answer could be up to an hour old. Every other
 * list keeps the store-tagged cache.
 */
async function listReadOpts(slug: string, search?: string): Promise<FetchOptions> {
  const opts = await storefrontOpts(slug);
  return search ? uncached(opts) : opts;
}

// Market → `?market=` suffix (markets app, M1-DESIGN §4.2), `marketQuery`
// of `src/lib/market.ts`. Appended to the URL so each market has its own
// cache entry (a preview adds `&preview=1`, its own entry again); the store
// tag is unchanged, so on-demand revalidation still covers every market of
// the store. Without a key the URL — and therefore the request — is
// byte-identical to before.

// Store legal page shapes (plans/store-legal-pages/SPEC.md, "API").
// MARKETPLACE stores always get `template` (filled with Namez AB as the seller).
export type StoreLegalSource = 'store_page' | 'template';

export interface StoreLegalPageSummary {
  slug: string;
  title: string;
  source: StoreLegalSource;
  /** Store page that serves this slug (`source: 'store_page'`), else null. */
  page_slug: string | null;
}

export type StoreLegalPage =
  // `locale` = the locale whose text was actually served (may fall back).
  | { source: 'template'; title: string; content: string; updated_at: null; locale?: string }
  | {
      source: 'store_page';
      title: string;
      page_slug: string;
      page_system: 'v2' | 'legacy';
      updated_at: string | null;
    };

/** One page of `GET /storefront/:slug/products?page=…` (opt-in pagination). */
export interface ProductsPage<T = unknown> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  has_more: boolean;
  /** Older API answered the plain full array. */
  legacy: boolean;
  /** Facet counts, only when the request asked `facets=1` (null = none sent). */
  facets?: ListingFacets | null;
  /**
   * Smart search (store app): how the search was answered. Absent without
   * the app, without a search, or when the API fell back to the plain search.
   */
  search_meta?: SearchMeta;
}

/** Parameters of a paged product list request. */
export interface ProductsPageParams {
  locale: string;
  page: number;
  limit: number;
  creator_category?: string;
  creator_category_id?: string;
  search?: string;
  /** The filtered listing also sends `name` (A to Z). */
  sort?: ListingApiSort | ExplorerSort;
  /** Enhanced product card: asks the API for the card fields (`cardQuery`); '2' = trimmed card (supplier_sync stores). */
  card?: '1' | '2';
  /** Filtered listing only: shopper filters and the facet counts. */
  filters?: ApiFilterParams;
  facets?: '1';
}

/**
 * Normalises the answer of a paged request. An array is an API that does not
 * paginate yet: it answered the full list, which becomes one complete page.
 */
export function toProductsPage(data: unknown): ProductsPage {
  if (Array.isArray(data)) {
    return { items: data, total: data.length, page: 1, limit: data.length, has_more: false, legacy: true };
  }
  const obj = data as Partial<ProductsPage> | null;
  if (obj && typeof obj === 'object' && Array.isArray(obj.items) && typeof obj.total === 'number') {
    // Absent or malformed: no key at all (the page of before).
    const searchMeta = toSearchMeta((obj as { search_meta?: unknown }).search_meta);
    return {
      items: obj.items,
      total: obj.total,
      page: Number(obj.page),
      limit: Number(obj.limit),
      has_more: obj.has_more === true,
      legacy: false,
      ...('facets' in obj ? { facets: toListingFacets((obj as { facets?: unknown }).facets) } : {}),
      ...(searchMeta ? { search_meta: searchMeta } : {}),
    };
  }
  throw new Error('Unexpected product page response');
}

// Storefront API helpers
export const storefront = {
  getStore: async (slug: string, market?: MarketRef) =>
    api(`/storefront/${slug}${marketQuery(market, false)}`, await storefrontOpts(slug)),

  getProducts: async (slug: string, params?: Record<string, string>, market?: MarketRef) => {
    const query = params ? '?' + new URLSearchParams(params).toString() : '';
    return api(`/storefront/${slug}/products${query}${marketQuery(market, Boolean(query))}`, await listReadOpts(slug, params?.search));
  },

  // Opt-in paged form of the same list (`page` present). Keys are written in
  // a fixed order so equal requests share one cache entry under the store
  // tag; an older API answers the full array (`legacy: true`). A request
  // with a `search` is read uncached (`listReadOpts`); its URL is unchanged.
  getProductsPage: async (slug: string, params: ProductsPageParams, market?: MarketRef): Promise<ProductsPage> => {
    const q = new URLSearchParams();
    q.set('locale', params.locale);
    if (params.creator_category) q.set('creator_category', params.creator_category);
    if (params.creator_category_id) q.set('creator_category_id', params.creator_category_id);
    if (params.search) q.set('search', params.search);
    if (params.sort) q.set('sort', params.sort);
    q.set('page', String(params.page));
    q.set('limit', String(params.limit));
    // After `limit`, before the market suffix: absent = the URL of before.
    if (params.card === '1' || params.card === '2') q.set('card', params.card);
    // Filtered listing only, after `card` (requests without them are unchanged).
    if (params.filters) {
      for (const [k, v] of Object.entries(params.filters)) if (v) q.set(k, v);
    }
    if (params.facets === '1') q.set('facets', '1');
    const data = await api<unknown>(
      `/storefront/${slug}/products?${q.toString()}${marketQuery(market, true)}`,
      await listReadOpts(slug, params.search),
    );
    return toProductsPage(data);
  },

  // Slug arguments are DECODED (pages run route params through `routeSlug`);
  // they are percent-encoded exactly once here.
  getProduct: async (slug: string, productSlug: string, locale?: string, market?: MarketRef) => {
    const query = locale ? `?locale=${locale}` : '';
    return api(`/storefront/${slug}/products/${encodeURIComponent(productSlug)}${query}${marketQuery(market, Boolean(query))}`, await singleReadOpts(slug));
  },

  // M161 B6: cheapest delivery rate per destination country (product JSON-LD
  // `shippingDetails`). Same options as the product read (cached on the store
  // tag; the owner's DRAFT preview uncached). Countries are upper-case ISO
  // codes, at most 10 (the API drops the rest).
  getProductShippingRates: async (slug: string, productSlug: string, countries: string[], market?: MarketRef) => {
    const query = `?countries=${encodeURIComponent(countries.join(','))}`;
    return api<ProductShippingRates>(
      `/storefront/${slug}/products/${encodeURIComponent(productSlug)}/shipping-rates${query}${marketQuery(market, true)}`,
      await singleReadOpts(slug),
    );
  },

  // M180 (store app `product_content`): the published page content of one
  // product, or null (no content, app off, custom product). Same options as
  // the product read: public answers are cached on the store tag, the
  // owner's DRAFT product preview is uncached. Called only for a store with
  // the app on, so every other store makes no request.
  getProductPageContent: async (slug: string, productSlug: string, locale?: string, market?: MarketRef) => {
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : '';
    return api<ProductPageContent | null>(
      `/storefront/${slug}/products/${encodeURIComponent(productSlug)}/page-content${query}${marketQuery(market, Boolean(query))}`,
      await singleReadOpts(slug),
    );
  },

  // M181 (store app `ab_testing`): the RUNNING experiment of one product
  // page, or null. The answer is the same for every visitor (no cookie, no
  // market, no locale), so it is one store-tagged cache entry per product.
  // A preview link (private token) is read uncached. Called only for a store
  // with the app on or for a well-formed preview token (the API answers a
  // preview while the app is only available), so every other request of
  // every other store makes no call.
  getProductExperiment: async (slug: string, productSlug: string, previewToken?: string | null) =>
    api<unknown>(
      `/storefront/${slug}/products/${encodeURIComponent(productSlug)}/experiment${
        previewToken ? `?preview_token=${encodeURIComponent(previewToken)}` : ''
      }`,
      previewToken ? { cache: 'no-store' } : await storefrontOpts(slug),
    ),

  // M171 (store app `reviews`): approved reviews of a product, 10 per page,
  // plus the rating summary. A list read: cached on the store tag like every
  // other one (never the DRAFT-preview options of the product read). Page 1
  // carries no parameter, so there is one cache entry per product and page.
  // Called only for a store with the app on (the API answers 403 otherwise).
  getProductReviews: async (slug: string, productSlug: string, page = 1) =>
    api<unknown>(
      `/storefront/${slug}/products/${encodeURIComponent(productSlug)}/reviews${page > 1 ? `?page=${page}` : ''}`,
      await storefrontOpts(slug),
    ),

  getCategories: async (slug: string) =>
    api(`/storefront/${slug}/categories`, await storefrontOpts(slug)),

  getCreatorCategories: async (slug: string) =>
    api(`/storefront/${slug}/creator-categories`, await storefrontOpts(slug)),

  // Navigation menus (WordPress-style) — chrome sections resolve a menu key
  // to its items via the storeContext built from this.
  getMenus: async (slug: string) =>
    api(`/storefront/${slug}/menus`, await storefrontOpts(slug)),

  getPage: async (slug: string, pageSlug: string) =>
    api(`/storefront/${slug}/pages/${encodeURIComponent(pageSlug)}`, await storefrontOpts(slug)),

  // v2 published page snapshot (null if no published version).
  getPublishedHome: async (slug: string) =>
    api(`/storefront/${slug}/v2/home`, await storefrontOpts(slug)),

  getPublishedPage: async (slug: string, pageSlug: string, type?: 'STATIC' | 'LANDING' | 'PRODUCT_TEMPLATE') => {
    const query = type ? `?type=${type}` : '';
    return api(`/storefront/${slug}/v2/pages/${encodeURIComponent(pageSlug)}${query}`, await storefrontOpts(slug));
  },

  // Single PRODUCT_TEMPLATE per store. Null when not published.
  getPublishedProductTemplate: async (slug: string) =>
    api(`/storefront/${slug}/v2/product-template`, await storefrontOpts(slug)),

  // Single CATALOG_TEMPLATE (serves /products) and COLLECTION_TEMPLATE (serves
  // every /collections/[handle]) per store. Null when not published — the
  // routes then fall back to their built-in listing markup.
  getPublishedCatalogTemplate: async (slug: string) =>
    api(`/storefront/${slug}/v2/catalog-template`, await storefrontOpts(slug)),

  getPublishedCollectionTemplate: async (slug: string) =>
    api(`/storefront/${slug}/v2/collection-template`, await storefrontOpts(slug)),

  // M185: published blog template of the store (index, post, category or
  // tag page); null while none is published (the blog routes then render
  // their built-in page).
  getPublishedBlogTemplate: async (slug: string, kind: 'index' | 'post' | 'category' | 'tag' | 'author') =>
    api(`/storefront/${slug}/v2/blog-${kind}-template`, await storefrontOpts(slug)),

  // Store-wide chrome. Null when the creator hasn't published the HEADER /
  // FOOTER pages yet — StoreLayout falls back to its built-in components.
  getPublishedHeader: async (slug: string) =>
    api(`/storefront/${slug}/v2/header`, await storefrontOpts(slug)),

  getPublishedFooter: async (slug: string) =>
    api(`/storefront/${slug}/v2/footer`, await storefrontOpts(slug)),

  // A real published product to use as the preview's sample. Null when the
  // store has no published products yet.
  getSampleProduct: async (slug: string) =>
    api(`/storefront/${slug}/v2/sample-product`, await storefrontOpts(slug)),

  // Store legal pages (Privacy / Terms / Refund / Shipping) served at
  // `/legal/{slug}` on the store host: the store's own page, else a filled
  // default template (MARKETPLACE stores: always the template, with Namez AB
  // as the seller). Store tagged like every storefront read; the platform
  // LegalPage texts are never involved, so no platform `legal` tags.
  getLegalPages: async (slug: string, locale: string, market?: MarketRef) =>
    api<StoreLegalPageSummary[]>(
      `/storefront/${slug}/legal?locale=${encodeURIComponent(locale)}${marketQuery(market, true)}`,
      await storefrontOpts(slug),
    ),

  // `legalSlug` is DECODED; it is percent-encoded exactly once here.
  getLegalPage: async (slug: string, legalSlug: string, locale: string, market?: MarketRef) =>
    api<StoreLegalPage>(
      `/storefront/${slug}/legal/${encodeURIComponent(legalSlug)}?locale=${encodeURIComponent(locale)}${marketQuery(market, true)}`,
      await storefrontOpts(slug),
    ),

  // Aggregated URL list for the storefront's sitemap.xml route.
  getSitemapData: async (slug: string, market?: MarketRef) =>
    api(`/storefront/${slug}/sitemap-data${marketQuery(market, false)}`, await storefrontOpts(slug)),

  // ── Blog (store app `blog`, M184; plans/blog/BLOG-DESIGN.md 6.2) ──────────
  // Called only for a store with the app on. Lists, terms and the sidebar are
  // store-tagged like every list (purged by the API's revalidation); each
  // URL carries `locale` and the market key, so a market host never shares
  // another market's entries.

  getBlogPosts: async (slug: string, params: BlogPostsParams, market?: MarketRef) =>
    api<PublicPostList>(
      `/storefront/${slug}/blog/posts?${blogPostsQuery(params)}${marketQuery(market, true)}`,
      await storefrontOpts(slug),
    ),

  // Search results (`?s=`): never in the Next data cache (unbounded keys).
  searchBlogPosts: async (slug: string, params: BlogPostsParams & { s: string }, market?: MarketRef) =>
    api<PublicPostList>(
      `/storefront/${slug}/blog/posts?${blogPostsQuery(params)}${marketQuery(market, true)}`,
      uncached(await storefrontOpts(slug)),
    ),

  // One post (decoded slug, encoded once here). Single-resource options: the
  // owner's draft preview is read with the owner token and never cached.
  getBlogPost: async (slug: string, postSlug: string, locale: string, market?: MarketRef) =>
    api<PublicPost>(
      `/storefront/${slug}/blog/posts/${encodeURIComponent(postSlug)}?locale=${encodeURIComponent(locale)}${marketQuery(market, true)}`,
      await singleReadOpts(slug),
    ),

  getBlogCategories: async (slug: string, locale: string, market?: MarketRef) =>
    api<PublicCategory[]>(
      `/storefront/${slug}/blog/categories?locale=${encodeURIComponent(locale)}${marketQuery(market, true)}`,
      await storefrontOpts(slug),
    ),

  // One cache entry per (store, locale, market).
  getBlogSidebar: async (slug: string, locale: string, market?: MarketRef) =>
    api<BlogSidebarData>(
      `/storefront/${slug}/blog/sidebar?locale=${encodeURIComponent(locale)}${marketQuery(market, true)}`,
      await storefrontOpts(slug),
    ),

  getBlogSitemap: async (slug: string, market?: MarketRef) =>
    api<BlogSitemap>(`/storefront/${slug}/blog/sitemap${marketQuery(market, false)}`, await storefrontOpts(slug)),
};

// Platform-wide legal pages (Privacy / Terms / Refund / Shipping). Public,
// no auth, served localized by the API with sensible fallbacks. These are
// the *platform* policies, shared across the marketing site and every store
// footer, so they live outside the per-store cache namespace.
export interface LegalPageSummary {
  slug: string;
  title: string;
  updated_at: string;
}

export interface LegalPage extends LegalPageSummary {
  content: string;
}

const LEGAL_REVALIDATE_SECONDS = 3600;

export const legal = {
  list: async (locale: string) =>
    api<LegalPageSummary[]>(`/legal?locale=${encodeURIComponent(locale)}`, {
      next: { tags: ['legal'], revalidate: LEGAL_REVALIDATE_SECONDS },
    }),

  // `slug` is DECODED (the pages run the route param through `routeSlug`),
  // so it is percent-encoded exactly once here.
  get: async (slug: string, locale: string) =>
    api<LegalPage>(`/legal/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`, {
      next: { tags: ['legal', `legal:${slug}`], revalidate: LEGAL_REVALIDATE_SECONDS },
    }),
};

// Canonical ordering used in footers — keep stable across locales so the
// link strip looks the same everywhere.
export const LEGAL_SLUGS = ['privacy', 'terms', 'refund', 'shipping'] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];
