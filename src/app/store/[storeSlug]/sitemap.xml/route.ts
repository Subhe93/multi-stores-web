import { storefront } from '@/lib/api';
import { buildStoreOrigin, buildStoreAlternates, storeLocalePath } from '@/lib/storeUrl';
import { requestMarketRef, requestNoindex, type MarketRoute } from '@/lib/market';
import { collectionHref } from '@/lib/collectionPath';
import { publicLocales } from '@/lib/storeLocales';
import { marketUrlSlots, usesLocalePaths } from '@/lib/localePaths';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import { focusedSitemapData, focusedStorefront } from '@/lib/focusedStorefront';
import { productPathByLocale, slugRecordToTranslations, type ProductAlternatesStore } from '@/lib/productPaths';
import { isAppEnabled, type StorefrontApps } from '@/lib/storeApps';
import { blogSitemapEntries, fitBlogEntries, type SitemapRoot } from '@/lib/blog/sitemap';
import type { BlogSitemap } from '@/lib/blog/types';

interface SitemapPage {
  slug: string;
  /** Null when the API has no modification date (e.g. a default template). */
  lastmod: string | Date | null;
  /** Markets app only: translated slug per locale (products). */
  slugs?: Record<string, string>;
}

/** Collection entry (M6.7): `path` = slugs root → self for the hierarchical URL. */
interface SitemapCollection extends SitemapPage {
  path?: string[];
}

interface SitemapData {
  locales: string[];
  primaryLocale: string;
  home: { lastmod: string | Date | null } | null;
  static_pages: SitemapPage[];
  landing_pages: SitemapPage[];
  products: SitemapPage[];
  collections?: SitemapCollection[];
  legal_pages?: SitemapPage[];
  /** Markets app only (M1-DESIGN §4.3): present when `?market=` was sent. */
  market?: MarketRoute | null;
  markets?: MarketRoute[];
}

interface RouteCtx {
  params: Promise<{ storeSlug: string }>;
}

// XML escape — sitemap URLs can technically contain & in query strings.
function xe(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Format a date for <lastmod>. Accepts both Date objects and ISO strings (the
// API serialises Date → ISO over JSON). Null / unparsable → null, and the
// entry is emitted without <lastmod> (the tag is optional).
function toIso(d: string | Date | null | undefined): string | null {
  if (!d) return null;
  const date = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * M166 C: lastmod of the /products listing: the newest product date, else
 * the home date, else none (never the generation time, which would move on
 * every crawl without any content change).
 */
function listingLastmod(data: Pick<SitemapData, 'products' | 'home'>): string | null {
  let newest: string | null = null;
  for (const p of data.products ?? []) {
    const iso = toIso(p.lastmod);
    if (iso && (!newest || iso > newest)) newest = iso;
  }
  return newest ?? toIso(data.home?.lastmod);
}

function lastmodLine(d: string | Date | null | undefined): string[] {
  const iso = toIso(d);
  return iso ? [`    <lastmod>${iso}</lastmod>`] : [];
}

/**
 * Per-store sitemap. Lists home + static + landing + product URLs, each with
 * xhtml:link alternates for every locale the store supports + an x-default
 * pointing at the primary locale. This is the shape Google uses for hreflang.
 *
 * URL pattern matches the storefront router: ?lang= is the locale switch.
 */
export async function GET(req: Request, ctx: RouteCtx) {
  const { storeSlug } = await ctx.params;
  // Market of the request host (markets app) — forwarded by the proxy. A
  // market-preview host never reaches this handler (the proxy answers an
  // empty sitemap itself); the flag is read for completeness.
  const marketKey = requestMarketRef(req.headers);
  let data: SitemapData;
  try {
    data = (await storefront.getSitemapData(storeSlug, marketKey)) as SitemapData;
  } catch {
    return new Response('Not found', { status: 404 });
  }

  // Canonical store base = the subdomain origin (custom_domain wins). The
  // internal `/store/{slug}` path is a routing detail and must never appear
  // in the sitemap, otherwise Google crawls the proxy redirect instead.
  let customDomain: string | null = null;
  // Focused storefront (src/lib/focusedStorefront.ts): home, content pages,
  // collections and the product listing redirect to the external site, so
  // only product pages are listed. False for every other store.
  let focused = false;
  let blogOn = false;
  try {
    const store = (await storefront.getStore(storeSlug, marketKey)) as {
      custom_domain?: string | null;
      checkout?: unknown;
      apps?: StorefrontApps | null;
    };
    customDomain = store?.custom_domain || null;
    focused = focusedStorefront(normalizeCheckoutSettings(store?.checkout), req.headers.get('host')) !== null;
    blogOn = isAppEnabled(store, 'blog');
  } catch {
    customDomain = null;
  }
  if (focused) data = focusedSitemapData(data);

  const noindex = requestNoindex(req.headers);
  // M184: blog entries (posts, categories, tags), one extra read, only for a
  // store with the blog app on that is not focused (the blog redirects
  // there). A failed read leaves the blog out, never the whole sitemap.
  let blogData: BlogSitemap | null = null;
  if (blogOn && !focused && !noindex) {
    try {
      blogData = await storefront.getBlogSitemap(storeSlug, marketKey);
    } catch {
      blogData = null;
    }
  }

  // Request the proxy flagged noindex (M6.1 `x-store-noindex`: NEVER, or
  // AUTO on the platform subdomain): nothing to advertise. robots.txt still
  // allows crawling so the pages' noindex can be read.
  const xml = noindex
    ? wrapUrlset([])
    : marketKey && data.market
      ? buildMarketSitemap(storeSlug, data, data.market, customDomain, !focused, blogData)
      : buildLegacySitemap(storeSlug, data, customDomain, !focused, blogData);

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      // 5-minute CDN cache — sitemaps don't need to be real-time fresh and the
      // storefront aggregator query touches several tables.
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
}

function wrapUrlset(entries: string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    entries.join('\n'),
    '</urlset>',
  ].join('\n');
}

// Stores without the markets app: one <url> per page (primary slug), one
// origin, language-only alternates — exactly the previous output.
// `withListing` = the `/products` listing entry (left out by a focused
// storefront, where the listing redirects).
function buildLegacySitemap(
  storeSlug: string,
  data: SitemapData,
  customDomain: string | null,
  withListing = true,
  blogData: BlogSitemap | null = null,
): string {
  const base = buildStoreOrigin(storeSlug, customDomain);

  // Locales in review ('ku') are served but never listed.
  const allLocales = publicLocales(data.locales.length ? data.locales : [data.primaryLocale]);
  const primary = data.primaryLocale || allLocales[0];

  // Build one <url> entry. `path` is subdomain-relative ('' for home, `/foo`).
  // Primary locale = no prefix; secondary locales use `/{locale}/...` (Google
  // prefers path-prefix over query strings for hreflang).
  function urlEntry(path: string, lastmod: string | Date | null): string {
    const canonical = storeLocalePath(base, primary, primary, path);

    const alternates = allLocales
      .map(
        (loc) =>
          `    <xhtml:link rel="alternate" hreflang="${xe(loc)}" href="${xe(storeLocalePath(base, loc, primary, path))}" />`,
      )
      .join('\n');

    return [
      '  <url>',
      `    <loc>${xe(canonical)}</loc>`,
      ...lastmodLine(lastmod),
      alternates,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${xe(canonical)}" />`,
      '  </url>',
    ].join('\n');
  }

  const entries: string[] = [];

  if (data.home) entries.push(urlEntry('', data.home.lastmod));
  for (const p of data.static_pages) entries.push(urlEntry(`/${p.slug}`, p.lastmod));
  for (const p of data.landing_pages) entries.push(urlEntry(`/${p.slug}`, p.lastmod));
  for (const p of data.products) entries.push(urlEntry(`/products/${p.slug}`, p.lastmod));
  // Collections and legal pages were both absent, so nothing pointed crawlers
  // at them. The listing page is included too — it is the catalogue entry point.
  for (const c of data.collections ?? []) entries.push(urlEntry(collectionHref(c), c.lastmod));
  for (const p of data.legal_pages ?? []) entries.push(urlEntry(`/legal/${p.slug}`, p.lastmod));
  if (withListing) entries.push(urlEntry('/products', listingLastmod(data)));
  // M184: blog slugs differ per locale, so the blog gets one <url> per
  // locale (not the single primary-path entry above).
  if (blogData) {
    entries.push(
      ...blogEntries(storeSlug, blogData, entries.length, {
        custom_domain: customDomain,
        language_config: { primary_locale: primary, secondary_locales: allLocales.filter((l) => l !== primary) },
      }, allLocales.map((locale) => ({ locale }))),
    );
  }

  return wrapUrlset(entries);
}

/** Blog entries under the URL limit (tags dropped first, with a warning). */
function blogEntries(
  storeSlug: string,
  blogData: BlogSitemap,
  existing: number,
  store: ProductAlternatesStore,
  roots: SitemapRoot[],
): string[] {
  const { entries, dropped } = fitBlogEntries(blogSitemapEntries({ storeSlug, store, roots, data: blogData }), existing);
  if (dropped > 0) console.warn(`[sitemap] ${storeSlug}: ${dropped} blog URLs left out (50 000 URL limit)`);
  return entries;
}

// Markets app (M1-DESIGN §4.3): one <url> per page × locale of THIS market,
// each with alternates across every LIVE market (same helper as the pages'
// metadata, so hreflang codes match). Products use their translated slug per
// locale when the API provides one.
function buildMarketSitemap(
  storeSlug: string,
  data: SitemapData,
  market: MarketRoute,
  customDomain: string | null,
  withListing = true,
  blogData: BlogSitemap | null = null,
): string {
  const base = buildStoreOrigin(storeSlug, customDomain, market);
  const primary = market.default_locale;
  // Locales in review ('ku') are served but never listed.
  const marketLocales = publicLocales(Array.from(new Set([primary, ...market.locales])));
  const markets = data.markets?.length ? data.markets : [market];
  // One <url> per URL root of this market: the locales as before, or (M156,
  // locale-path market) the root plus every active language-country path,
  // each with its own canonical. `pathPrefix` undefined keeps the old URLs.
  const pathMarket = usesLocalePaths(market);
  const roots: { locale: string; pathPrefix?: string }[] = pathMarket
    ? marketUrlSlots(market)
        .filter((slot) => marketLocales.includes(slot.locale))
        .map((slot) => ({ locale: slot.locale, pathPrefix: slot.prefix }))
    : marketLocales.map((loc) => ({ locale: loc }));

  function urlEntries(path: string, lastmod: string | Date | null, pathByLocale?: Record<string, string>): string[] {
    return roots.map(({ locale: loc, pathPrefix }) => {
      const { canonical, languages } = buildStoreAlternates({
        origin: base,
        locale: loc,
        pathPrefix,
        market,
        primaryLocale: primary,
        secondaryLocales: market.locales,
        path,
        markets,
        storeSlug,
        storeCustomDomain: customDomain,
        pathByLocale,
      });
      const alternates = Object.entries(languages)
        .map(([code, href]) => `    <xhtml:link rel="alternate" hreflang="${xe(code)}" href="${xe(href)}" />`)
        .join('\n');
      return [
        '  <url>',
        `    <loc>${xe(canonical)}</loc>`,
        ...lastmodLine(lastmod),
        alternates,
        '  </url>',
      ].join('\n');
    });
  }

  const entries: string[] = [];
  if (data.home) entries.push(...urlEntries('', data.home.lastmod));
  for (const p of data.static_pages) entries.push(...urlEntries(`/${p.slug}`, p.lastmod));
  for (const p of data.landing_pages) entries.push(...urlEntries(`/${p.slug}`, p.lastmod));
  for (const p of data.products) {
    // Same helper as the product page (M161 A): one source of truth.
    const pathByLocale = productPathByLocale(slugRecordToTranslations(p.slugs));
    entries.push(...urlEntries(`/products/${p.slug}`, p.lastmod, pathByLocale));
  }
  for (const c of data.collections ?? []) entries.push(...urlEntries(collectionHref(c), c.lastmod));
  for (const p of data.legal_pages ?? []) entries.push(...urlEntries(`/legal/${p.slug}`, p.lastmod));
  if (withListing) entries.push(...urlEntries('/products', listingLastmod(data)));
  if (blogData) {
    entries.push(
      ...blogEntries(
        storeSlug,
        blogData,
        entries.length,
        {
          custom_domain: customDomain,
          language_config: { primary_locale: primary, secondary_locales: market.locales },
          market,
          markets,
        },
        roots,
      ),
    );
  }

  return wrapUrlset(entries);
}
