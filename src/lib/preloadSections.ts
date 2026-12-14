// Server-side preloading of section data (M6.4).
//
// Some builder sections fetch their data client-side on mount (so the builder
// preview iframe works without a token). On the storefront that leaves the
// data out of the server HTML, invisible to crawlers. Routes that render page
// sections call `preloadSectionData` first and hand the result to
// `SectionRenderer`, which forwards each section its own entry as `preloaded`.
// A section that receives it renders from it on the server and skips its
// mount fetch; a missing entry (failed request, builder preview) leaves the
// client behaviour unchanged.
//
// The request params are built here, by the same function the client
// component uses, so the preloaded list is exactly what the client would
// have fetched.

import { storefront } from './api';
import type { MarketRef } from './market';
import { cardQuery, type ProductCardSettings } from './productCard/settings';
import type { SectionInstance } from '@/themes/types';
import type { BlogPostsParams } from './blog/types';
import { toBlogCardProduct } from './blog/templateContext';
import type { BlogCardProduct } from './blog/templateTypes';
import {
  PICKED_MAX_SLUGS,
  PICKED_SECTION_KEYS,
  pickedKeys,
  pickKeyProductId,
  toPickedProduct,
  type PickedPreload,
  type PickedProduct,
  type PickedSourceRow,
} from '@/themes/creative/data/pickedProducts';

export const COLLECTION_PRODUCTS_SECTION_KEY = 'collection-products';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Product limit of a collection-products section, clamped like the schema. */
export function collectionProductsLimit(settings: Record<string, unknown>): number {
  const raw = Number(settings.limit ?? 8);
  return clamp(Number.isFinite(raw) ? raw : 8, 1, 24);
}

/**
 * Query params of `GET /storefront/:slug/products` for a collection-products
 * section. `category` is a collection id (uuid, maps to `creator_category_id`
 * and accepts INTERNAL labels) or a legacy slug (maps to `creator_category`).
 */
export function collectionProductsParams(input: {
  locale: string;
  limit: number;
  category: string;
}): Record<string, string> {
  const params: Record<string, string> = { locale: input.locale, limit: String(input.limit) };
  if (input.category) {
    if (UUID_RE.test(input.category)) params.creator_category_id = input.category;
    else params.creator_category = input.category;
  }
  return params;
}

export const FEATURED_PRODUCTS_SECTION_KEY = 'featured-products';

/** Product limit of a featured-products section, clamped like the schema. */
export function featuredProductsLimit(settings: Record<string, unknown>): number {
  const raw = Number(settings.limit ?? 4);
  return clamp(Number.isFinite(raw) ? raw : 4, 1, 12);
}

/** Query params of `GET /storefront/:slug/products` for a featured-products section. */
export function featuredProductsParams(input: {
  locale: string;
  limit: number;
  filter: string;
}): Record<string, string> {
  const params: Record<string, string> = { locale: input.locale, limit: String(input.limit) };
  if (input.filter === 'featured') params.featured = 'true';
  return params;
}

export const PRODUCT_SLIDER_SECTION_KEY = 'product-slider';

/** Product limit of a product-slider section, clamped like the schema. */
export function productSliderLimit(settings: Record<string, unknown>): number {
  const raw = Number(settings.limit ?? 8);
  return clamp(Number.isFinite(raw) ? raw : 8, 1, 24);
}

/** Query params of `GET /storefront/:slug/products` for a product-slider section (same as featured-products). */
export function productSliderParams(input: {
  locale: string;
  limit: number;
  filter: string;
}): Record<string, string> {
  return featuredProductsParams(input);
}

/** The products request a section makes on mount, or null if it fetches nothing. */
function sectionProductsRequest(s: SectionInstance, locale: string): { params: Record<string, string>; limit: number } | null {
  const settings = s.settings || {};
  if (s.section_key === COLLECTION_PRODUCTS_SECTION_KEY) {
    // An empty category lists all products (same request as the client).
    const limit = collectionProductsLimit(settings);
    return { limit, params: collectionProductsParams({ locale, limit, category: (settings.category as string) || '' }) };
  }
  if (s.section_key === FEATURED_PRODUCTS_SECTION_KEY) {
    const limit = featuredProductsLimit(settings);
    return { limit, params: featuredProductsParams({ locale, limit, filter: (settings.filter as string) || 'newest' }) };
  }
  if (s.section_key === PRODUCT_SLIDER_SECTION_KEY) {
    const limit = productSliderLimit(settings);
    return { limit, params: productSliderParams({ locale, limit, filter: (settings.filter as string) || 'newest' }) };
  }
  return null;
}

/**
 * Preload keys a brand section (cover-hero, look-spread, object-study) links
 * to, over all its locales: typed slugs and `product:<id>` references (M165),
 * at most PICKED_MAX_SLUGS together.
 */
function sectionPickedSlugs(s: SectionInstance): string[] {
  if (!(PICKED_SECTION_KEYS as readonly string[]).includes(s.section_key)) return [];
  const out = pickedKeys(s.section_key, s.settings || {}, {});
  for (const tr of s.translations || []) {
    for (const key of pickedKeys(s.section_key, s.settings || {}, tr.content || {})) {
      if (!out.includes(key)) out.push(key);
    }
  }
  return out.slice(0, PICKED_MAX_SLUGS);
}

/**
 * Live products of the brand sections: one request per distinct key, in
 * parallel, failures dropped. A reference key is fetched by a slug of its
 * product (`refSlug`, from the id map of the link rewriter); without one the
 * key is dropped (no card, the link falls back). Returns
 * `{ [section.id]: PickedPreload }`.
 */
async function preloadPickedProducts(
  storeSlug: string,
  sections: SectionInstance[],
  opts: { locale: string; fallbackLocale?: string; marketRef?: MarketRef; refSlug?: (id: string) => Promise<string | null> },
): Promise<Record<string, PickedPreload>> {
  const wanted = sections.flatMap((s) => {
    if (s.is_hidden) return [];
    const slugs = sectionPickedSlugs(s);
    return slugs.length ? [{ id: s.id, slugs }] : [];
  });
  if (wanted.length === 0) return {};
  const all = [...new Set(wanted.flatMap((w) => w.slugs))];
  const fetchSlugs = await Promise.all(
    all.map(async (key) => {
      const id = pickKeyProductId(key);
      if (!id) return key;
      if (!opts.refSlug) return null;
      try {
        return await opts.refSlug(id);
      } catch {
        return null;
      }
    }),
  );
  const rows = await Promise.allSettled(
    all.map((_key, i) => {
      const slug = fetchSlugs[i];
      return slug ? (storefront.getProduct(storeSlug, slug, opts.locale, opts.marketRef) as Promise<unknown>) : Promise.resolve(null);
    }),
  );
  const bySlug: Record<string, PickedProduct> = {};
  rows.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !r.value || typeof r.value !== 'object') return;
    const row = r.value as PickedSourceRow & { currency?: unknown };
    // The owner slug (or, for a reference, the fetched slug) is the link of
    // last resort; the preload key stays the map key.
    const product = toPickedProduct(row, fetchSlugs[i] ?? all[i], opts.locale, opts.fallbackLocale ?? opts.locale, typeof row.currency === 'string' ? row.currency : undefined);
    if (product) bySlug[all[i]] = product;
  });
  const out: Record<string, PickedPreload> = {};
  for (const w of wanted) {
    const products: Record<string, PickedProduct> = {};
    for (const slug of w.slugs) if (bySlug[slug]) products[slug] = bySlug[slug];
    if (Object.keys(products).length) out[w.id] = { products };
  }
  return out;
}

/**
 * M184: live products of a blog post page (related products and body
 * embeds), keyed by lower-case product id. Same steps as the picked products
 * above: one slug per id through `refSlug` (the id index of the link
 * rewriter, this store's products only), one cached `getProduct` per id in
 * parallel, failures and unknown ids dropped (the card is then not shown).
 * `ids` is already the capped, ordered list (`blogCardProductIds`).
 */
export async function preloadBlogProducts(
  storeSlug: string,
  ids: readonly string[],
  opts: { locale: string; fallbackLocale?: string; marketRef?: MarketRef; refSlug?: (id: string) => Promise<string | null> },
): Promise<Record<string, BlogCardProduct>> {
  if (ids.length === 0 || !opts.refSlug) return {};
  const refSlug = opts.refSlug;
  const slugs = await Promise.all(
    ids.map(async (id) => {
      try {
        return await refSlug(id);
      } catch {
        return null;
      }
    }),
  );
  const rows = await Promise.allSettled(
    ids.map((_id, i) => {
      const slug = slugs[i];
      return slug ? (storefront.getProduct(storeSlug, slug, opts.locale, opts.marketRef) as Promise<unknown>) : Promise.resolve(null);
    }),
  );
  const out: Record<string, BlogCardProduct> = {};
  rows.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !r.value || typeof r.value !== 'object') return;
    // M185 D7: the picked product plus the id and tax rate the store card needs.
    const product = toBlogCardProduct(r.value, ids[i]!, slugs[i]!, opts.locale, opts.fallbackLocale ?? opts.locale);
    if (product) out[ids[i]!] = product;
  });
  return out;
}

export const BLOG_LATEST_POSTS_SECTION_KEY = 'blog-latest-posts';

/** Post limit of a latest-posts section, clamped like the schema (1..12, default 3). */
export function latestPostsLimit(settings: Record<string, unknown>): number {
  const raw = Number(settings.limit ?? 3);
  return clamp(Number.isFinite(raw) ? Math.round(raw) : 3, 1, 12);
}

/** Request of a latest-posts section (`source: featured` = the sticky posts only). */
export function latestPostsParams(input: { locale: string; settings: Record<string, unknown> }): BlogPostsParams {
  return {
    locale: input.locale,
    limit: latestPostsLimit(input.settings),
    ...(input.settings.source === 'featured' ? { featured: true } : null),
  };
}

function blogAppOn(apps: unknown): boolean {
  const entry = apps && typeof apps === 'object' ? (apps as Record<string, unknown>).blog : null;
  return Boolean(entry && typeof entry === 'object' && (entry as { enabled?: unknown }).enabled === true);
}

/**
 * Fetch, on the server, the data of every visible section that supports
 * preloading. Returns `{ [section.id]: data }`; sections whose request failed
 * are omitted so they fall back to client fetching.
 */
export async function preloadSectionData(
  storeSlug: string,
  sections: SectionInstance[],
  opts: {
    locale: string;
    /** Locale a picked product's link slug falls back to without its own
     *  (`productLinkFallbackLocale`: market default, else primary; M163). */
    fallbackLocale?: string;
    marketRef?: MarketRef;
    /** Slug of a referenced product (`productLinkRewriter(...).refSlug`, M165). */
    refSlug?: (id: string) => Promise<string | null>;
    /** The store's card settings (`readProductCard`): the lists then carry the card fields, as the sections ask. */
    card?: ProductCardSettings | null;
    /** The store's `apps` block: a supplier_sync store asks for trimmed cards with or without card settings. */
    apps?: unknown;
  },
): Promise<Record<string, unknown>> {
  const targets = sections.flatMap((s) => {
    if (s.is_hidden) return [];
    const req = sectionProductsRequest(s, opts.locale);
    return req ? [{ id: s.id, ...req }] : [];
  });
  const pickedData: Record<string, unknown> = { ...(await preloadPickedProducts(storeSlug, sections, opts)) };
  // M184: latest-posts sections, only for a store with the blog app on (the
  // section renders nothing otherwise). A failed read is left out.
  const blogTargets = blogAppOn(opts.apps)
    ? sections.filter((s) => !s.is_hidden && s.section_key === BLOG_LATEST_POSTS_SECTION_KEY)
    : [];
  if (blogTargets.length > 0) {
    const lists = await Promise.allSettled(
      blogTargets.map((s) =>
        storefront.getBlogPosts(storeSlug, latestPostsParams({ locale: opts.locale, settings: s.settings || {} }), opts.marketRef),
      ),
    );
    lists.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) pickedData[blogTargets[i]!.id] = r.value;
    });
  }
  if (targets.length === 0) return pickedData;

  const results = await Promise.allSettled(
    targets.map(async ({ params, limit }) => {
      // `card` last, exactly as the sections build their own request.
      const list = (await storefront.getProducts(storeSlug, { ...params, ...cardQuery(opts.card, opts.apps) }, opts.marketRef)) as unknown;
      return Array.isArray(list) ? list.slice(0, limit) : [];
    }),
  );

  const out: Record<string, unknown> = { ...pickedData };
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') out[targets[i].id] = r.value;
  });
  return out;
}
