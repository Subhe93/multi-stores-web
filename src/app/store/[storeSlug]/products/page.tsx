import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { buildStoreOrigin, storeLocalePath, buildStoreAlternates } from '@/lib/storeUrl';
import { productLinkFallbackLocale, productLinkPath, productLinkSlug } from '@/lib/productPaths';
import type { MarketRoute } from '@/lib/market';
import { getRequestMarket, getRequestNoindex, getRequestPathPrefix } from '@/lib/market.server';
import { buildCollectionPage, buildBreadcrumb, ldJsonSafe } from '@/lib/jsonld';
import { Search, ArrowUpDown } from 'lucide-react';
import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { toCardExtras, type CardSourceRow } from '@/lib/productCard/model';
import { cardPayloadOf, cardQuery, readProductCard, unpagedLimitQuery } from '@/lib/productCard/settings';
import { resolveHero, type StoreHero } from '@/lib/hero';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import { metaDescriptionFallback } from '@/lib/pageExcerpt';
import { resolveTheme } from '@/themes/registry';
import { SectionRenderer } from '@/themes/SectionRenderer';
import { storeMotionOf } from '@/themes/creative/creativeAttrs';
import { stagger, surface, type MotionProp } from '@/themes/creative/recipes';
import { productLinkRewriter } from '@/lib/productLinkCanonical.server';
import { preloadSectionData } from '@/lib/preloadSections';
import type { ListingContext, SectionInstance } from '@/themes/types';
import { listingProjector, toListingCard, toListingProduct } from '@/lib/listing';
import { loadListing } from '@/lib/listingLoad';
import { ListingPagedGrid } from '@/components/listing/ListingPagedGrid';
import { promotionsForProduct } from '@/lib/requiresShipping';
import { redirectFocusedBrowsing } from '@/lib/focusedStorefront.server';
import { readListingSettings } from '@/lib/listingFilters/settings';
import { isRefinedView, parseFilterState } from '@/lib/listingFilters/query';
import { loadExplorerPage, type ExplorerInit } from '@/lib/listingFilters/explorer';
import { ListingExplorer } from '@/components/listing/explorer/ListingExplorer.client';
import { pageLinkPrefix } from '@/lib/localePaths';
import { canonicalRedirectHref } from '@/lib/slugRoute';
import { isListingPageOutOfRange, listingBaseQuery, listingPageCanonical, parseListingPage } from '@/lib/listingPageParam';
import { EXPLORER_PAGE_SIZE } from '@/lib/listingFilters/explorer';
import { relatedLabels, searchMetaLabels } from '@/lib/searchMeta';
import { SearchMetaLine } from '@/components/listing/SearchMetaLine';
import { isAppEnabled, normalizeStoreApps } from '@/lib/storeApps';
import {
  HEADING_LINK_CLASS,
  SearchResultsHeading,
  SearchZeroState,
  searchHeadingLabels,
} from '@/components/search/SearchResultsHeading';
import { ChangeSearchButton, OwnSearchField, SearchBannerGate } from '@/components/search/SearchPageParts.client';

/** Query keys of the built-in listing links (server mode pager), in order. */
const LISTING_LINK_KEYS = ['search', 'category', 'creator_category', 'sort'] as const;

interface ProductPromotion {
  type?: string;
  value?: unknown;
  translations?: { title?: string }[];
}

interface Product {
  id: string;
  base_price: number;
  /** b2b app only: estimated tax rate for the company net view. */
  tax_rate_bp?: number | null;
  compare_at_price?: number;
  created_at?: string;
  translations: { locale: string; title: string; slug: string }[];
  images: { url: string }[];
  promotions?: ProductPromotion[];
  vendor?: { company_name: string } | null;
  /** False = service / digital product (read through `lib/requiresShipping`). */
  requires_shipping?: boolean | null;
}

interface CreatorCategory {
  id: string;
  slug: string;
  is_active?: boolean;
  thumbnail_url?: string | null;
  translations: { locale: string; name: string }[];
  children?: CreatorCategory[];
}

interface StoreProductsProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{
    search?: string;
    category?: string;
    creator_category?: string;
    lang?: string;
    sort?: string;
    /** M166 A: `?page=N` (N > 1) of the paginated listing. */
    page?: string;
    // Filtered listing (opt-in): collection, type, color, size, price_*, in_stock.
    [key: string]: string | string[] | undefined;
  }>;
}

// The catalogue listing is a store's most commercially valuable page, and it
// had no metadata at all: it inherited the store name as its title and, worse,
// the layout's canonical, telling search engines it was a duplicate of the
// homepage. Filtered and searched views are noindex'd (they are thin,
// near-infinite permutations) while still being followed so products get
// discovered through them.
export async function generateMetadata({
  params,
  searchParams,
}: StoreProductsProps): Promise<Metadata> {
  const { storeSlug } = await params;
  const query = await searchParams;
  const { lang, search, category, creator_category, sort } = query;
  try {
    const [store, t] = await Promise.all([
      storefront.getStore(storeSlug, await getRequestMarket()) as Promise<{
        name?: string;
        description?: string | null;
        custom_domain?: string | null;
        language_config?: { primary_locale?: string; secondary_locales?: string[] } | null;
        theme?: { translations?: Record<string, { name?: string; description?: string }>; hero?: StoreHero };
        theme_customizations?: unknown;
        market?: MarketRoute | null;
        markets?: MarketRoute[];
        logo_url?: string | null;
      } | null>,
      getTranslations(),
    ]);
    const primaryLocale = store?.language_config?.primary_locale || 'en';
    const secondary: string[] = store?.language_config?.secondary_locales || [];
    const locale = lang || primaryLocale;
    const storeName = store?.theme?.translations?.[locale]?.name || store?.name || '';

    const pathPrefix = await getRequestPathPrefix();
    const alternates = buildStoreAlternates({
      pathPrefix,
      origin: buildStoreOrigin(storeSlug, store?.custom_domain || null, store?.market),
      locale,
      primaryLocale,
      secondaryLocales: secondary,
      path: '/products',
      markets: store?.markets,
      market: store?.market,
      noindex: await getRequestNoindex(),
      storeCustomDomain: store?.custom_domain ?? null,
      storeSlug,
    });

    // Filtered listing: every refined view (filters, search, sort) is
    // noindex too; the canonical stays the clean /products URL.
    const isFiltered =
      Boolean(search || category || creator_category || sort) ||
      (readListingSettings(store?.theme_customizations) !== null &&
        isRefinedView(parseFilterState(query, { legacyCollection: true })));

    // The store description is rich text: plain text, clipped (M161 D).
    const description = metaDescriptionFallback(
      store?.theme?.translations?.[locale]?.description || store?.description,
    );
    const heroImage = store?.theme?.hero?.products?.image_url;

    // M166 A: page N > 1 is its own canonical (not page 1) and carries no
    // hreflang (another market may hide products, so its page N differs).
    // Refined views keep their clean canonical (they are noindex anyway).
    const pageParam = parseListingPage(query.page);
    const page = 'page' in pageParam ? pageParam.page : 1;
    const paged = page > 1 && !isFiltered;
    const baseTitle = `${t('common.products')} — ${storeName}`.trim();
    const title = paged ? `${baseTitle} - ${t('product.pageN', { n: page })}` : baseTitle;
    if (paged) {
      alternates.canonical = listingPageCanonical(alternates.canonical, page);
      alternates.languages = {};
    }

    return {
      title,
      description,
      alternates,
      robots: isFiltered ? { index: false, follow: true } : undefined,
      // M161 C: og:locale and an image (the listing hero, else the logo).
      openGraph: buildStoreOpenGraph({
        title,
        description,
        url: alternates.canonical,
        image: heroImage ? resolveMediaUrl(heroImage) : undefined,
        fallbackImage: ogFallbackImage(store, resolveMediaUrl),
        locale,
        country: requestCountry(store?.market, pathPrefix),
      }),
    };
  } catch {
    return {};
  }
}

export default async function StoreProductsPage({ params, searchParams }: StoreProductsProps) {
  const { storeSlug } = await params;
  // Focused storefront: browsing pages lead to the external site (307).
  await redirectFocusedBrowsing(storeSlug, '/products');
  const query = await searchParams;
  const { search, category, creator_category, lang, sort } = query;
  const t = await getTranslations();
  // Link prefix: the proxy's path prefix on a locale-path market (M156),
  // else the URL's own locale folder.
  const pathPrefix = await getRequestPathPrefix();
  const lp = pageLinkPrefix(pathPrefix, lang);
  // M166 A: `?page=N`. A non-canonical value (1, 01, 0, junk, repeated)
  // gets one 308 to the URL without it; other keys and the prefix are kept.
  const pageParam = parseListingPage(query.page);
  if ('redirect' in pageParam) {
    const rest = { ...query };
    delete rest.page;
    permanentRedirect(canonicalRedirectHref('/products', rest, pathPrefix));
  }
  const page = pageParam.page;

  // The store is read first (cached): without a locale prefix in the URL the
  // catalogue is rendered in the store's primary locale, not in English.
  const marketKey = await getRequestMarket();
  const storeData = (await storefront.getStore(storeSlug, marketKey)) as {
    currency?: string;
    custom_domain?: string | null;
    language_config?: { primary_locale?: string } | null;
    theme?: { hero?: StoreHero };
    theme_key?: string;
    theme_customizations?: unknown;
    market?: MarketRoute | null;
    /** Enabled store apps (raw block). */
    apps?: unknown;
  };
  const locale = lang || storeData?.language_config?.primary_locale || 'en';
  // Product links take the canonical slug of this locale (M163).
  const linkFallbackLocale = productLinkFallbackLocale(storeData?.language_config?.primary_locale, storeData?.market);
  // Product card settings of the store (null = the classic card, classic requests).
  const cardSettings = readProductCard(storeData?.theme_customizations, storeData?.apps);
  // Filtered listing (opt-in per store). Null = the listing as before.
  const listingSettings = readListingSettings(storeData?.theme_customizations);
  const explorerState = listingSettings ? parseFilterState(query, { legacyCollection: true }) : null;

  const queryParams: Record<string, string> = { locale };
  if (search) queryParams.search = search;
  if (category) queryParams.category = category;
  if (creator_category) queryParams.creator_category = creator_category;
  // Last key, only with card settings: the default request does not move.
  Object.assign(queryParams, cardQuery(cardSettings, storeData?.apps));
  // supplier_sync stores only: the full-list request is bounded (no key otherwise).
  Object.assign(queryParams, unpagedLimitQuery(storeData?.apps));

  // Only the creator's own collections are shown on the storefront — admin/provider
  // taxonomy categories live at the platform level and don't belong on the store page.
  // A catalogue above LISTING_SERVER_THRESHOLD is paginated by the API
  // (server mode: first page only, sorted by the API); at or below it the
  // route makes today's exact request and renders as before.
  const [first, creatorCategories, template] = await Promise.all([
    explorerState
      ? loadExplorerPage<Product>(storeSlug, { locale, state: explorerState, card: Boolean(cardSettings), ...cardPayloadOf(cardSettings, storeData?.apps), page }, marketKey).then(
          (explorerPage) => ({ explorerPage }),
        )
      : loadListing<Product>(storeSlug, { queryParams, sort, page }, marketKey).then((loaded) => ({ loaded })),
    storefront.getCreatorCategories(storeSlug) as Promise<CreatorCategory[]>,
    // Published CATALOG_TEMPLATE snapshot; null when the creator hasn't
    // published one (or the endpoint is unavailable) — the built-in markup
    // below is the fallback in that case.
    storefront.getPublishedCatalogTemplate(storeSlug).catch(() => null) as Promise<{
      snapshot?: { sections?: SectionInstance[] };
    } | null>,
  ]);
  // The filtered listing renders when its first page loaded; without the
  // setting the listing was loaded exactly as before, and when the filtered
  // request failed it is loaded that way now.
  const explorerPage = 'explorerPage' in first ? first.explorerPage : null;
  const loaded =
    'loaded' in first
      ? first.loaded
      : explorerPage
        ? ({ mode: 'legacy', products: explorerPage.items } as const)
        : await loadListing<Product>(storeSlug, { queryParams, sort, page }, marketKey);
  // M166 A: a page beyond the last one is a 404 (legacy mode renders the
  // full list, so it has page 1 only).
  if (page > 1) {
    const outOfRange = explorerPage
      ? isListingPageOutOfRange(page, explorerPage.total, EXPLORER_PAGE_SIZE)
      : loaded.mode === 'legacy' || isListingPageOutOfRange(page, loaded.pagination.total, loaded.pagination.pageSize);
    if (outOfRange) notFound();
  }
  const products: Product[] = loaded.products;
  // Smart search (store app): absent without the app, the listing is as before.
  const searchMeta = explorerPage ? explorerPage.searchMeta : 'searchMeta' in loaded ? loaded.searchMeta : undefined;
  const pagination =
    loaded.mode === 'server'
      ? { ...loaded.pagination, links: { path: `${lp}/products`, query: listingBaseQuery(query, LISTING_LINK_KEYS) } }
      : undefined;
  // Server mode counts every matching product, not just the first page.
  const productCount = pagination ? pagination.total : products.length;
  const currency = storeData?.currency;

  // Hero/banner settings (configurable from store settings → Page Banners).
  const hero = resolveHero(storeData?.theme?.hero?.products, { height: 'md' });
  const heroImage = hero.imageUrl ? resolveMediaUrl(hero.imageUrl) : undefined;

  // Flatten creator categories one level deep so children can render indented inline
  type FlatCreatorCategory = CreatorCategory & { depth: number };
  const flatCreatorCategories: FlatCreatorCategory[] = [];
  for (const parent of creatorCategories || []) {
    if (parent.is_active === false) continue;
    flatCreatorCategories.push({ ...parent, depth: 0 });
    for (const child of parent.children || []) {
      if (child.is_active === false) continue;
      flatCreatorCategories.push({ ...child, depth: 1 });
    }
  }

  // Sort products (legacy mode; in server mode the API already sorted them)
  if (loaded.mode === 'legacy' && !explorerPage) {
    if (sort === 'price_asc') {
      products.sort((a, b) => Number(a.base_price) - Number(b.base_price));
    } else if (sort === 'price_desc') {
      products.sort((a, b) => Number(b.base_price) - Number(a.base_price));
    } else if (sort === 'newest') {
      products.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    }
  }

  const isFiltered = !!(search || category || creator_category) || (explorerState ? isRefinedView(explorerState) : false);

  // Store app `smart_search`: a search request of the built-in listing gets
  // a results heading (term, count, correction) instead of the page banner,
  // and the header's search field is the page's one search field. Without
  // the app (or without a search) nothing below changes.
  const smartSearch = isAppEnabled({ apps: normalizeStoreApps(storeData?.apps) }, 'smart_search');
  const searchTerm = smartSearch ? (search ?? '').trim() : '';
  const searchPage = searchTerm !== '';

  const explorer: ExplorerInit | null =
    explorerPage && listingSettings && explorerState
      ? {
          storeSlug,
          locale,
          lp,
          fallbackLocale: linkFallbackLocale,
          lang,
          basePath: '/products',
          kind: 'catalog',
          currency: storeData?.currency,
          settings: listingSettings,
          state: explorerState,
          products: explorerPage.items.map(listingProjector(Boolean(cardSettings), toListingCard, locale)),
          ...(page > 1 ? { page } : {}),
          total: explorerPage.total,
          hasMore: explorerPage.hasMore,
          facets: explorerPage.facets,
          ...(searchMeta ? { searchMeta } : {}),
          card: Boolean(cardSettings),
          ...cardPayloadOf(cardSettings, storeData?.apps),
          priorityFirst: !hero.enabled || !heroImage,
        }
      : null;

  // JSON-LD for the catalogue. Skipped on filtered views: those are noindex,
  // and describing a filtered subset as "the catalogue" would be inaccurate.
  const ldOrigin = buildStoreOrigin(storeSlug, storeData?.custom_domain || null, storeData?.market);
  const ldPrimary = storeData?.language_config?.primary_locale || 'en';
  const listingUrl = storeLocalePath(ldOrigin, locale, ldPrimary, '/products', pathPrefix);
  const listingLd = isFiltered
    ? null
    : buildCollectionPage({
        name: t('common.products'),
        // M166 A: the page URL (`?page=N`), like its canonical.
        url: listingPageCanonical(listingUrl, page),
        items: products.map((p) => {
          const tr =
            p.translations?.find((x) => x.locale === locale) ||
            p.translations?.find((x) => x.locale === ldPrimary) ||
            p.translations?.[0];
          return {
            name: tr?.title || '',
            // Same path as the rendered card href (M163), never an empty slug.
            url: storeLocalePath(
              ldOrigin,
              locale,
              ldPrimary,
              productLinkPath(p.translations, { locale, fallbackLocale: linkFallbackLocale, id: p.id }),
              pathPrefix,
            ),
            image: p.images?.[0]?.url ? resolveMediaUrl(p.images[0].url) : undefined,
          };
        }),
      });
  const listingBreadcrumbLd = buildBreadcrumb([
    { name: t('common.home'), url: storeLocalePath(ldOrigin, locale, ldPrimary, '', pathPrefix) },
    { name: t('common.products'), url: listingUrl },
  ]);

  // If the creator has published a CATALOG_TEMPLATE, render the page through
  // the active theme using its sections + this listing as the magic context.
  // The default layout below stays as the fallback for stores without one.
  // SEO output (JSON-LD) is identical in both branches.
  if (template?.snapshot?.sections && template.snapshot.sections.length > 0) {
    const tplLocale = lang || ldPrimary;
    // M165 product references (every store) + M164 owner-typed product links
    // (market stores only) -> canonical URL of this locale.
    const productLinks = await productLinkRewriter(storeSlug, storeData, tplLocale);
    const templateSections = await productLinks.sections(template.snapshot.sections);
    // M6.4: collection-products sections render their list from the server.
    const preloaded = await preloadSectionData(storeSlug, templateSections, {
      locale: tplLocale,
      refSlug: productLinks.refSlug,
      fallbackLocale: linkFallbackLocale,
      marketRef: marketKey,
      card: cardSettings,
      apps: storeData?.apps,
    });
    const listing: ListingContext = {
      kind: 'catalog',
      // Card-level projection only — see lib/listing.ts.
      products: products.map(listingProjector(Boolean(cardSettings), pagination ? toListingCard : toListingProduct, locale)),
      collections: creatorCategories || [],
      query: { search, sort, category, creator_category },
      hero: storeData?.theme?.hero?.products,
      basePath: '/products',
      isFiltered,
      ...(pagination ? { pagination } : {}),
      ...(explorer ? { explorer } : {}),
      ...(searchMeta ? { searchMeta } : {}),
    };
    return (
      <div className="min-h-screen" dir={tplLocale === 'ar' ? 'rtl' : 'ltr'}>
        {listingLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: ldJsonSafe(listingLd) }}
          />
        )}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(listingBreadcrumbLd) }}
        />
        <SectionRenderer
          theme={resolveTheme(storeData?.theme_key)}
          sections={templateSections}
          locale={tplLocale}
          primaryLocale={ldPrimary}
          pathPrefix={pathPrefix}
          storeSlug={storeSlug}
          motion={storeMotionOf(storeData)}
          currency={currency}
          listing={listing}
          preloaded={preloaded}
        />
      </div>
    );
  }

  // Store motion style on the built-in listing: commerce timing, cards rise
  // row by row as they enter. Unset = today's markup.
  const m: MotionProp = storeMotionOf(storeData) ? 'scroll' : undefined;

  // The listing URL of another search text (null: without a search), the
  // other filters kept.
  const searchHref = (q: string | null) => {
    const p = new URLSearchParams();
    if (q) p.set('search', q);
    if (category) p.set('category', category);
    if (creator_category) p.set('creator_category', creator_category);
    if (lang) p.set('lang', lang);
    if (sort) p.set('sort', sort);
    const qs = p.toString();
    return `${lp}/products${qs ? `?${qs}` : ''}`;
  };

  // Page header banner — toggled and styled from store settings.
  const banner = hero.enabled ? (
    <div
      className={`relative overflow-hidden text-center ${hero.heightClass}`}
      style={
        heroImage
          ? {
              backgroundImage: `linear-gradient(rgba(0,0,0,${hero.overlayAlpha}), rgba(0,0,0,${hero.overlayAlpha})), url(${heroImage})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              color: hero.textColor,
            }
          : {
              background:
                'linear-gradient(135deg, var(--store-primary, #2563eb) 0%, var(--store-secondary, #1e40af) 100%)',
              color: hero.textColor,
            }
      }
    >
      {!heroImage && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ backgroundColor: `rgba(0,0,0,${hero.overlayAlpha})` }}
        />
      )}
      <div className="relative container mx-auto px-4">
        <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight" style={{ color: hero.textColor }}>
          {t('common.products')}
        </h1>
        {/* The filtered listing shows its own, live count. */}
        {hero.showCount && !explorer && products.length > 0 && (
          <p className="text-sm mt-2 opacity-70" style={{ color: hero.textColor }}>
            {productCount} {productCount === 1 ? t('store.productSingular') : t('store.productsCount')}
          </p>
        )}
      </div>
      {/* Small wave */}
      <div className="absolute bottom-0 left-0 right-0 h-6 overflow-hidden">
        <svg viewBox="0 0 1440 24" preserveAspectRatio="none" className="w-full h-6">
          <path d="M0,12 C480,24 960,0 1440,12 L1440,24 L0,24 Z" fill="white" />
        </svg>
      </div>
    </div>
  ) : null;

  return (
    <div className="min-h-screen" dir={locale === 'ar' ? 'rtl' : 'ltr'} {...surface(m, 'listing', true)}>
      {listingLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(listingLd) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJsonSafe(listingBreadcrumbLd) }}
      />
      {/* Page header banner. Store app `smart_search`: a search shows its
          results heading instead (the filtered listing can start or end a
          search without a navigation, hence the gate). */}
      {smartSearch && explorer ? <SearchBannerGate searching={searchPage}>{banner}</SearchBannerGate> : searchPage ? null : banner}

      {explorer ? (
        // Filtered listing: toolbar, filters, chips, grid and paging.
        <div className="container mx-auto px-4 py-6 md:py-8">
          {/* The results heading belongs to the built-in page only: a
              published catalog template keeps its own title. */}
          <ListingExplorer init={smartSearch ? { ...explorer, searchHeading: true } : explorer} motion={m} />
        </div>
      ) : (
      <div className="container mx-auto px-4 py-8">
        {/* Store app `smart_search`: the heading of a search request. */}
        {searchPage && (
          <SearchResultsHeading
            term={searchTerm}
            countText={
              products.length > 0
                ? `${productCount} ${productCount === 1 ? t('store.productSingular') : t('store.productsCount')}`
                : undefined
            }
            meta={searchMeta}
            labels={searchHeadingLabels(t)}
            empty={products.length === 0}
            hrefFor={searchHref}
            actions={
              <>
                <ChangeSearchButton term={searchTerm} label={t('smartSearch.changeSearch')} />
                <Link href={searchHref(null)} className={HEADING_LINK_CLASS}>
                  {t('smartSearch.clearSearch')}
                </Link>
              </>
            }
          />
        )}
        {/* Search + filter bar */}
        <div className="flex flex-col md:flex-row gap-4 mb-8">
          {/* Search (on a smart search request only where the header has no search field). */}
          {(() => {
            const form = (
          <form method="GET" className="flex-1 max-w-md">
            {category && <input type="hidden" name="category" value={category} />}
            {creator_category && (
              <input type="hidden" name="creator_category" value={creator_category} />
            )}
            {lang && <input type="hidden" name="lang" value={lang} />}
            <div className="relative">
              <Search className="absolute inset-s-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                name="search"
                defaultValue={search || ''}
                placeholder={t('product.searchPlaceholder')}
                className="w-full ps-10 pe-4 py-2.5 border border-gray-200 rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:border-transparent shadow-sm"
                style={{ '--tw-ring-color': 'var(--store-primary, #2563eb)' } as React.CSSProperties}
              />
            </div>
          </form>
            );
            return searchPage ? <OwnSearchField>{form}</OwnSearchField> : form;
          })()}

          {/* Category pills + Store Collections */}
          {(() => {
            // URL builder that preserves the other active filters and the locale
            const buildFilterUrl = (overrides: {
              category?: string | null;
              creator_category?: string | null;
            }) => {
              const p = new URLSearchParams();
              if (search) p.set('search', search);
              const nextCategory =
                overrides.category === null
                  ? undefined
                  : overrides.category !== undefined
                  ? overrides.category
                  : category;
              const nextCreatorCategory =
                overrides.creator_category === null
                  ? undefined
                  : overrides.creator_category !== undefined
                  ? overrides.creator_category
                  : creator_category;
              if (nextCategory) p.set('category', nextCategory);
              if (nextCreatorCategory) p.set('creator_category', nextCreatorCategory);
              if (lang) p.set('lang', lang);
              if (sort) p.set('sort', sort);
              const qs = p.toString();
              return `${lp}/products${qs ? `?${qs}` : ''}`;
            };

            const hasCreatorCategories = flatCreatorCategories.length > 0;
            if (!hasCreatorCategories) return null;

            return (
              <div className="flex flex-col gap-3 md:flex-1">
                {/* Store Collections — the creator's own categories. Admin/provider
                    taxonomy is intentionally hidden on the storefront. */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-gray-500 shrink-0 mr-1">
                    {t('store.store_collections')}
                  </span>
                  <Link
                    href={buildFilterUrl({ creator_category: null })}
                    className={`px-4 py-2 rounded-full text-xs font-semibold transition-all border ${
                      !creator_category
                        ? 'shadow-sm border-transparent'
                        : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:shadow-sm'
                    }`}
                    style={
                      !creator_category
                        ? { backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)', borderColor: 'var(--store-primary, #2563eb)' }
                        : {}
                    }
                  >
                    {t('product.all')}
                  </Link>
                  {flatCreatorCategories.map((cc) => {
                    const ccTranslation =
                      cc.translations.find((tr) => tr.locale === locale) ||
                      cc.translations.find((tr) => tr.locale === 'en') ||
                      cc.translations[0];
                    const isActive = creator_category === cc.slug;
                    return (
                      <Link
                        key={cc.id}
                        href={buildFilterUrl({ creator_category: cc.slug })}
                        className={`px-4 py-2 rounded-full text-xs font-semibold transition-all border ${
                          isActive
                            ? 'shadow-sm border-transparent'
                            : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:shadow-sm'
                        } ${cc.depth > 0 ? 'ms-4' : ''}`}
                        style={
                          isActive
                            ? { backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)', borderColor: 'var(--store-primary, #2563eb)' }
                            : {}
                        }
                      >
                        {cc.depth > 0 ? '— ' : ''}
                        {ccTranslation?.name || 'Unnamed'}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Sort + count bar */}
        {products.length > 0 && (() => {
          const buildSortUrl = (s: string) => {
            const p = new URLSearchParams();
            if (search) p.set('search', search);
            if (category) p.set('category', category);
            if (creator_category) p.set('creator_category', creator_category);
            if (lang) p.set('lang', lang);
            if (s) p.set('sort', s);
            const qs = p.toString();
            return `${lp}/products${qs ? `?${qs}` : ''}`;
          };
          const sortOptions = [
            { value: '', label: t('product.sortDefault') },
            { value: 'price_asc', label: t('product.sortPriceLow') },
            { value: 'price_desc', label: t('product.sortPriceHigh') },
            { value: 'newest', label: t('product.sortNewest') },
          ];
          return (
            // Stacks on mobile: the four sort pills don't fit beside the count
            // on narrow screens, and an unwrapped row would overflow the page.
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
              <p className="text-sm text-gray-500 shrink-0">
                {productCount} {productCount === 1 ? t('store.productSingular') : t('store.productsCount')}
              </p>
              <div className="flex items-center gap-1.5 min-w-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <div className="flex flex-wrap gap-1">
                  {sortOptions.map((opt) => (
                    <Link
                      key={opt.value}
                      href={buildSortUrl(opt.value)}
                      className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all border ${
                        (sort || '') === opt.value
                          ? 'border-transparent shadow-sm'
                          : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'
                      }`}
                      style={(sort || '') === opt.value ? { backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' } : {}}
                    >
                      {opt.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Smart search: "showing results for" / "did you mean" (nothing without
            the search block; with the app on the heading above carries it). */}
        {!searchPage && (
          <SearchMetaLine
            meta={searchMeta}
            labels={() => ({ ...searchMetaLabels(t, 'listing.'), nearOnly: relatedLabels(t).nearOnly })}
            empty={products.length === 0}
            term={search}
            hrefFor={searchHref}
            className={products.length === 0 ? 'text-sm text-gray-500 text-center' : undefined}
          />
        )}

        {/* Products grid */}
        {products.length === 0 && searchPage ? (
          <SearchZeroState term={searchTerm} labels={searchHeadingLabels(t)} browseHref={`${lp}/products`} />
        ) : products.length === 0 ? (
          <div className="text-center py-24">
            <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
              <Search className="w-7 h-7 text-gray-300" />
            </div>
            <p className="text-gray-500 font-medium">{t('common.noProducts')}</p>
            {isFiltered && (
              <Link
                href={`${lp}/products`}
                className="inline-block mt-4 text-sm font-semibold hover:underline"
                style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
              >
                {t('product.clearFilters')}
              </Link>
            )}
          </div>
        ) : pagination ? (
          // Server mode: first page from the server, next pages by "load more".
          <ListingPagedGrid
            storeSlug={storeSlug}
            initial={products.map(listingProjector(Boolean(cardSettings), toListingCard, locale))}
            pagination={pagination}
            locale={locale}
            fallbackLocale={linkFallbackLocale}
            lp={lp}
            currency={currency}
            gridClassName="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6"
            motion={m}
            variant="catalog"
            // Smart search: related products get their divider (nothing without them).
            {...(searchMeta?.semantic ? { searchMeta, relatedLabels: relatedLabels(t) } : {})}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6" {...stagger(m)}>
            {products.map((product) => {
              const translation =
                product.translations.find((tr) => tr.locale === locale) ||
                product.translations.find((tr) => tr.locale === 'en') ||
                product.translations[0];
              // The canonical slug of this locale (M163): only a *usable* slug
              // (a degenerate "-" would resolve to a 404), else the market
              // default / primary locale's slug, else any usable one.
              const linkSlug = productLinkSlug(product.translations, locale, linkFallbackLocale) || product.id;
              // Card badge: the first promotion; a product without shipping
              // never advertises free shipping (same as the listing section).
              const promo = promotionsForProduct(product, product.promotions)[0];

              return (
                <StoreProductCard
                  key={product.id}
                  // Enhanced card only (the store has card settings): its model
                  // and the ids quick add reads. Without settings: today's props.
                  {...(cardSettings
                    ? {
                        card: toCardExtras(product as unknown as CardSourceRow, locale),
                        productId: product.id,
                        productSlug: linkSlug,
                      }
                    : {})}
                  href={`${lp}/products/${linkSlug}`}
                  title={translation?.title || 'Untitled'}
                  price={Number(product.base_price)}
                  taxRateBp={product.tax_rate_bp}
                  comparePrice={
                    product.compare_at_price ? Number(product.compare_at_price) : undefined
                  }
                  imageUrl={
                    product.images[0]?.url
                      ? resolveMediaUrl(product.images[0].url)
                      : undefined
                  }
                  currency={currency}
                  promotionLabel={
                    promo
                      ? promo.type === 'PERCENTAGE' || promo.type === 'FLASH_SALE'
                        ? `${promo.value}% off`
                        : promo.type === 'FREE_SHIPPING'
                        ? 'Free Shipping'
                        : promo.translations?.[0]?.title || 'Offer'
                      : undefined
                  }
                  vendorName={product.vendor?.company_name}
                  motion={m}
                />
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
