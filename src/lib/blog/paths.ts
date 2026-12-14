// Blog URL paths, canonical / hreflang and the slug redirect rule (M184,
// plans/blog/BLOG-DESIGN.md D3, 6.1, 6.4). The pages, the sitemap and the
// language switcher build their URLs here from the same data, so the sitemap
// alternates equal the in-page alternates.
//
// Store-relative paths carry no locale prefix; the prefix is added per
// surface rule (`pageLinkPrefix` on the page, `storeLocalePath` for absolute
// URLs). Slugs are stored decoded and encoded where a URL is built.
//
// Pure module: no `next/*` imports.

import { buildStoreAlternates, buildStoreOrigin } from '../storeUrl';
import { productLinkFallbackLocale, type ProductAlternatesStore } from '../productPaths';
import { linkPrefix, localePathPrefix, usesLocalePaths } from '../localePaths';
import { decodeRouteParam, encodeUrlPath, isUsableSlug, routeSlug, slugsEqual } from '../slugRoute';

export const BLOG_PATH = '/blog';
export const BLOG_FEED_PATH = '/blog/feed';

export const blogPostPath = (slug: string) => `${BLOG_PATH}/${slug}`;
export const blogCategoryPath = (slug: string) => `${BLOG_PATH}/category/${slug}`;
export const blogTagPath = (slug: string) => `${BLOG_PATH}/tag/${slug}`;
/** M186: author archive (one slug per author in every locale). */
export const blogAuthorPath = (slug: string) => `${BLOG_PATH}/author/${slug}`;

/** `href` of a store-relative blog path under a link prefix (slug segments encoded). */
export function blogHref(lp: string, path: string): string {
  return `${lp}${encodeBlogPath(path)}`;
}

/** Percent-encodes the slug segments of a store-relative blog path (query kept). */
export function encodeBlogPath(path: string): string {
  return encodeUrlPath(path);
}

/** Locale -> sub-path of the rows with a usable slug (`build` gives the path). */
export function blogPathByLocale(
  rows: readonly { locale?: string | null; slug?: string | null }[] | null | undefined,
  build: (slug: string) => string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows ?? []) {
    if (row.locale && isUsableSlug(row.slug)) out[row.locale] = build(row.slug);
  }
  return out;
}

/**
 * Paths of the language switcher (`MarketPathsRegistrar`): the translated
 * page where one exists, the blog index for every other served locale (D5:
 * a missing translation is never a dead link).
 */
export function switcherPathByLocale(pathByLocale: Record<string, string>, locales: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of locales) out[l] = pathByLocale[l] ?? BLOG_PATH;
  return out;
}

/** Locales the store (or its request market) serves, default first. */
export function servedLocales(store: ProductAlternatesStore | null | undefined): string[] {
  if (store?.market) return Array.from(new Set([store.market.default_locale, ...(store.market.locales ?? [])].filter(Boolean)));
  const primary = store?.language_config?.primary_locale || 'en';
  return Array.from(new Set([primary, ...(store?.language_config?.secondary_locales ?? [])].filter(Boolean)));
}

/** Locale a blog URL falls back to: the market default, else the store primary. */
export function blogFallbackLocale(store: ProductAlternatesStore | null | undefined): string {
  return productLinkFallbackLocale(store?.language_config?.primary_locale, store?.market);
}

/**
 * Canonical + hreflang of a blog page. `pathByLocale` holds the page path of
 * every locale it exists in (null = one path for all, the index); only
 * `locales` are advertised. `x-default` and the fallback path use the
 * market default / store primary locale when listed, else the first listed.
 */
export function blogAlternates(opts: {
  storeSlug: string;
  store: ProductAlternatesStore | null | undefined;
  locale: string;
  /** Locales the page exists in (public translations / index_locales). */
  locales: readonly string[];
  pathByLocale?: Record<string, string> | null;
  /** Path when `pathByLocale` has no entry for a locale (the index: `/blog`). */
  path?: string;
  pathPrefix?: string;
  noindex?: boolean;
}): { canonical: string; languages: Record<string, string> } {
  const store = opts.store;
  const primaryLocale = store?.language_config?.primary_locale || 'en';
  const fallback = blogFallbackLocale(store);
  const byLocale = opts.pathByLocale ?? null;
  const firstListed = opts.locales.find((l) => byLocale?.[l]);
  const path =
    opts.path ??
    (byLocale ? (byLocale[fallback] ?? (firstListed ? byLocale[firstListed] : undefined)) : undefined) ??
    BLOG_PATH;
  return buildStoreAlternates({
    pathPrefix: opts.pathPrefix,
    origin: buildStoreOrigin(opts.storeSlug, store?.custom_domain || null, store?.market),
    locale: opts.locale,
    primaryLocale,
    secondaryLocales: store?.language_config?.secondary_locales || [],
    path,
    markets: store?.markets,
    market: store?.market,
    noindex: opts.noindex,
    storeCustomDomain: store?.custom_domain ?? null,
    storeSlug: opts.storeSlug,
    pathByLocale: byLocale,
    perLocalePaths: true,
    onlyLocales: opts.locales,
  });
}

/** Alternates of a post from its public translations. */
export function blogPostAlternates(opts: {
  storeSlug: string;
  store: ProductAlternatesStore | null | undefined;
  translations: readonly { locale: string; slug: string }[];
  locale: string;
  pathPrefix?: string;
  noindex?: boolean;
}): { canonical: string; languages: Record<string, string> } {
  const pathByLocale = blogPathByLocale(opts.translations, blogPostPath);
  return blogAlternates({ ...opts, locales: Object.keys(pathByLocale), pathByLocale });
}

/**
 * Link prefix of another locale of the request's store / market (the 307 of
 * D5): '' for the default locale, the locale-path row on an M156 market
 * (keeping the visitor's country when it has one), else `/<locale>`.
 */
export function blogLocalePrefix(
  store: ProductAlternatesStore | null | undefined,
  locale: string,
  country: string | null = null,
): string {
  const market = store?.market;
  if (market && usesLocalePaths(market)) return localePathPrefix(market, locale, country);
  const primary = market?.default_locale || store?.language_config?.primary_locale || 'en';
  return linkPrefix({ locale, primaryLocale: primary });
}

/**
 * Slug to permanently redirect a post / term request to, or null to render.
 *
 *  - `allowLocaleRedirect` (not a preview, review locale or focused store):
 *    the slug of the served locale (`servedSlug`, the canonical);
 *  - otherwise only the letter-case / Unicode-form rule: the stored slug the
 *    request matched.
 *
 * Never towards a degenerate slug, a stored slug holding `%xx` octets (the
 * rebuilt URL would decode back and loop) or the slug already requested, so
 * the target is a fixed point.
 */
export function blogSlugRedirect(opts: {
  /** Route param as Next hands it (percent-encoded). */
  rawSlug: string;
  /** Slug of the served locale (post / term `slug`). */
  servedSlug: string;
  /** Every stored slug the resource answers to (public translations). */
  slugs: readonly string[];
  allowLocaleRedirect: boolean;
}): string | null {
  const requested = routeSlug(opts.rawSlug);
  const matched = [opts.servedSlug, ...opts.slugs].find((s) => s && slugsEqual(s, requested)) ?? null;
  const target = opts.allowLocaleRedirect ? opts.servedSlug : matched;
  if (!target || !isUsableSlug(target)) return null;
  if (decodeRouteParam(target) !== target) return null;
  if (decodeRouteParam(opts.rawSlug) === target) return null;
  return target;
}
