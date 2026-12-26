import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Search, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { buildStoreOrigin, storeLocalePath, buildStoreAlternates } from '@/lib/storeUrl';
import { productLinkFallbackLocale, productLinkPath, productLinkSlug } from '@/lib/productPaths';
import type { MarketRoute } from '@/lib/market';
import { getRequestMarket, getRequestNoindex, getRequestPathPrefix } from '@/lib/market.server';
import { buildCollectionPage, buildBreadcrumb, ldJsonSafe } from '@/lib/jsonld';
import { collectionHref, collectionPathInChain, resolveCollectionChain } from '@/lib/collectionPath';
import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { toCardExtras, type CardSourceRow } from '@/lib/productCard/model';
import { cardPayloadOf, cardQuery, readProductCard, unpagedLimitQuery } from '@/lib/productCard/settings';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { resolveHero, type StoreHero } from '@/lib/hero';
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
import { canonicalRedirectHref, isNonCanonicalSlugForm } from '@/lib/slugRoute';
import { redirectFocusedBrowsing } from '@/lib/focusedStorefront.server';
import { collectionIsNoindex, collectionMetaDescription, collectionMetaTitle, stripHtmlToText } from '@/lib/collectionSeo';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import { readListingSettings } from '@/lib/listingFilters/settings';
import { isRefinedView, parseFilterState } from '@/lib/listingFilters/query';
import { EXPLORER_PAGE_SIZE, loadExplorerPage, type ExplorerInit } from '@/lib/listingFilters/explorer';
import { isListingPageOutOfRange, listingBaseQuery, listingPageCanonical, parseListingPage } from '@/lib/listingPageParam';
import { ListingExplorer } from '@/components/listing/explorer/ListingExplorer.client';
import { pageLinkPrefix } from '@/lib/localePaths';
import { relatedLabels, searchMetaLabels } from '@/lib/searchMeta';
import { SearchMetaLine } from '@/components/listing/SearchMetaLine';

/** Query keys of the built-in collection links (server mode pager), in order. */
const LISTING_LINK_KEYS = ['search', 'sort'] as const;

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

interface CreatorCategoryTranslation {
  locale: string;
  name: string;
  description?: string | null;
  // M4.4 category SEO (optional; absent on stores that never set them).
  meta_title?: string | null;
  meta_desc?: string | null;
  /** M6.2: long SEO description HTML (sanitised by the API), shown below the products. */
  long_description?: string | null;
}

interface CreatorCategory {
  id: string;
  slug: string;
  is_active?: boolean;
  thumbnail_url?: string | null;
  noindex_when_empty?: boolean;
  // M6.3: the public tree only ever carries PUBLIC rows; typed for completeness.
  visibility?: 'PUBLIC' | 'INTERNAL';
  published_product_count?: number;
  /** M6.7: slugs root → self (hierarchical URL). */
  path?: string[];
  translations: CreatorCategoryTranslation[];
  children?: CreatorCategory[];
}

interface CollectionPageProps {
  /** M6.7: catch-all segments `/collections/<root>/<child>/<grandchild>`. */
  params: Promise<{ storeSlug: string; path: string[] }>;
  searchParams: Promise<{
    search?: string;
    lang?: string;
    sort?: string;
    /** M166 A: `?page=N` (N > 1) of the paginated listing. */
    page?: string;
    [key: string]: string | string[] | undefined;
  }>;
}

/**
 * M6.7: resolve the URL segments against the public tree — root first, each
 * next segment a child of the previous, all active. A flat child URL
 * (`/collections/<child>`), a wrong order, an extra segment or more than
 * three segments do not resolve. Returns the chain root → leaf, or null.
 */
function resolveCollection(tree: CreatorCategory[], segments: string[]): CreatorCategory[] | null {
  return resolveCollectionChain(tree, segments);
}

function pickTranslation(
  translations: CreatorCategoryTranslation[] | undefined,
  locale: string,
): CreatorCategoryTranslation | undefined {
  if (!translations?.length) return undefined;
  return (
    translations.find((tr) => tr.locale === locale) ||
    translations.find((tr) => tr.locale === 'en') ||
    translations[0]
  );
}

export default async function CollectionPage({
  params,
  searchParams,
}: CollectionPageProps) {
  const { storeSlug, path: pathSegments } = await params;
  // Focused storefront: browsing pages lead to the external site (307).
  await redirectFocusedBrowsing(storeSlug, '/collections');
  const query = await searchParams;
  const { search, lang, sort } = query;
  const t = await getTranslations();
  // Link prefix: the proxy's path prefix on a locale-path market (M156),
  // else the URL's own locale folder.
  const pathPrefix = await getRequestPathPrefix();
  const lp = pageLinkPrefix(pathPrefix, lang);

  // Fetch the tree first so we can render the hero with the matching collection.
  // We also need the store currency for product prices.
  // The store is read first (cached): without a locale prefix in the URL the
  // collection is rendered in the store's primary locale, not in English.
  // Preview-aware market reference (a draft market on its preview host
  // needs `preview=1` on every read, not just the store payload).
  const marketRef = await getRequestMarket();
  const storeData = (await storefront.getStore(storeSlug, marketRef)) as {
      currency?: string;
      custom_domain?: string | null;
      market?: MarketRoute | null;
      markets?: MarketRoute[];
      language_config?: { primary_locale?: string } | null;
      theme?: { hero?: StoreHero };
      theme_key?: string;
      theme_customizations?: unknown;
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
  const explorerState = listingSettings ? parseFilterState(query) : null;

  const [creatorCategoriesTree, template] = await Promise.all([
    storefront.getCreatorCategories(storeSlug) as Promise<CreatorCategory[]>,
    // Published COLLECTION_TEMPLATE snapshot; null when the creator hasn't
    // published one (or the endpoint is unavailable) — the built-in markup
    // below is the fallback in that case.
    storefront.getPublishedCollectionTemplate(storeSlug).catch(() => null) as Promise<{
      snapshot?: { sections?: SectionInstance[] };
    } | null>,
  ]);

  const chain = resolveCollection(creatorCategoriesTree || [], pathSegments || []);
  if (!chain) notFound();
  const collection = chain[chain.length - 1]!;
  // The product filter keeps using the leaf slug; URLs use the full path.
  const handle = collection.slug;
  // Stored slugs root → leaf. URLs are built from these, never from the
  // (percent-encoded, possibly differently cased) request segments.
  const chainSlugs = chain.map((n) => n.slug);
  // Same collection requested in another letter case or Unicode form
  // (`/collections/Kläder`, NFD): one permanent hop to the stored form, like
  // WordPress' canonical redirect. Stored slugs are the fixed point, so this
  // cannot loop.
  if ((pathSegments || []).some((seg, i) => isNonCanonicalSlugForm(seg, chainSlugs[i]!))) {
    permanentRedirect(canonicalRedirectHref(collectionHref({ path: chainSlugs, slug: handle }), query, pathPrefix));
  }
  const collectionBase = collectionHref({ path: chainSlugs, slug: handle });
  // M166 A: `?page=N`. A non-canonical value (1, 01, 0, junk, repeated)
  // gets one 308 to the URL without it; other keys and the prefix are kept.
  const pageParam = parseListingPage(query.page);
  if ('redirect' in pageParam) {
    const rest = { ...query };
    delete rest.page;
    permanentRedirect(canonicalRedirectHref(collectionBase, rest, pathPrefix));
  }
  const page = pageParam.page;

  const collectionTranslation = pickTranslation(collection.translations, locale);
  const collectionName = collectionTranslation?.name || handle;
  // Ancestors root → parent (M6 §3): the breadcrumb is Home ›
  // ancestors… › this. Every ancestor is active (the resolver rejects the
  // URL otherwise), and each links to its own hierarchical URL.
  const ancestors = chain.slice(0, -1);
  const ancestorHref = (index: number) =>
    collectionHref({ path: collectionPathInChain(chain, index), slug: chain[index]!.slug });
  const collectionDescription = collectionTranslation?.description || undefined;
  // M6.2: long SEO text below the products. Skipped when the editor saved
  // only empty markup (e.g. "<p></p>").
  const collectionLongDescription = stripHtmlToText(collectionTranslation?.long_description)
    ? collectionTranslation?.long_description || undefined
    : undefined;
  const currency = storeData?.currency;

  // Pull products filtered by this collection (backend resolves MANUAL vs TAGS).
  // A collection above LISTING_SERVER_THRESHOLD is paginated by the API
  // (server mode: first page only, sorted by the API); at or below it the
  // route makes today's exact request and renders as before.
  const queryParams: Record<string, string> = { locale, creator_category: handle };
  if (search) queryParams.search = search;
  // Last key, only with card settings: the default request does not move.
  Object.assign(queryParams, cardQuery(cardSettings, storeData?.apps));
  // supplier_sync stores only: the full-list request is bounded (no key otherwise).
  Object.assign(queryParams, unpagedLimitQuery(storeData?.apps));
  // The filtered listing renders when its first page loaded; otherwise (or
  // without the setting) the listing is loaded exactly as before.
  const explorerPage = explorerState
    ? await loadExplorerPage<Product>(
        storeSlug,
        { locale, baseCollection: handle, state: explorerState, card: Boolean(cardSettings), ...cardPayloadOf(cardSettings, storeData?.apps), page },
        marketRef,
      )
    : null;
  const loaded = explorerPage
    ? ({ mode: 'legacy', products: explorerPage.items } as const)
    : await loadListing<Product>(storeSlug, { queryParams, sort, page }, marketRef);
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
      ? { ...loaded.pagination, links: { path: `${lp}${collectionBase}`, query: listingBaseQuery(query, LISTING_LINK_KEYS) } }
      : undefined;
  // Server mode counts every matching product, not just the first page.
  const productCount = pagination ? pagination.total : products.length;

  // Sort client-side (cheap, mirrors /products page behavior); legacy mode
  // only, in server mode the API already sorted them.
  if (loaded.mode === 'legacy' && !explorerPage) {
    if (sort === 'price_asc') {
      products.sort((a, b) => Number(a.base_price) - Number(b.base_price));
    } else if (sort === 'price_desc') {
      products.sort((a, b) => Number(b.base_price) - Number(a.base_price));
    } else if (sort === 'newest') {
      products.sort((a, b) =>
        (b.created_at || '').localeCompare(a.created_at || ''),
      );
    }
  }

  const isRTL = locale === 'ar';
  const Crumb = isRTL ? ChevronLeft : ChevronRight;

  // Hero/banner settings (configurable from store settings → Page Banners).
  // The collection's own thumbnail takes priority as the background; the
  // store-level hero image is the fallback when a collection has no thumbnail.
  const hero = resolveHero(storeData?.theme?.hero?.collections, { height: 'lg' });
  const heroImage = collection.thumbnail_url
    ? resolveMediaUrl(collection.thumbnail_url)
    : hero.imageUrl
    ? resolveMediaUrl(hero.imageUrl)
    : undefined;

  const explorer: ExplorerInit | null =
    explorerPage && listingSettings && explorerState
      ? {
          storeSlug,
          locale,
          lp,
          fallbackLocale: linkFallbackLocale,
          lang,
          basePath: collectionBase,
          kind: 'collection',
          baseCollection: handle,
          currency,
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
          priorityFirst: !(hero.enabled && heroImage),
        }
      : null;

  // Helper to build sort URLs that preserve the active search.
  const buildSortUrl = (s: string) => {
    const p = new URLSearchParams();
    if (search) p.set('search', search);
    if (lang) p.set('lang', lang);
    if (s) p.set('sort', s);
    const qs = p.toString();
    return `${lp}${collectionBase}${qs ? `?${qs}` : ''}`;
  };

  // JSON-LD: this page is a product listing and a step in the site hierarchy.
  // Neither was expressed before, so crawlers saw an ordinary page. Built from
  // data already in scope, so it costs nothing extra to render.
  const ldOrigin = buildStoreOrigin(storeSlug, storeData?.custom_domain || null, storeData?.market);
  const ldPrimary = storeData?.language_config?.primary_locale || 'en';
  const collectionUrl = storeLocalePath(
    ldOrigin,
    locale,
    ldPrimary,
    collectionBase,
    pathPrefix,
  );
  const collectionLd = buildCollectionPage({
    name: collectionName,
    description: stripHtmlToText(collectionDescription) || undefined,
    // M166 A: the page URL (`?page=N`), like its canonical.
    url: listingPageCanonical(collectionUrl, page),
    // Only what this page actually renders — a list that disagrees with the
    // visible products would be a structured-data violation.
    items: products.map((p) => {
      const tr =
        p.translations?.find((t) => t.locale === locale) ||
        p.translations?.find((t) => t.locale === ldPrimary) ||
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
  const collectionBreadcrumbLd = buildBreadcrumb([
    { name: t('common.home'), url: storeLocalePath(ldOrigin, locale, ldPrimary, '', pathPrefix) },
    ...ancestors.map((a, i) => ({
      name: pickTranslation(a.translations, locale)?.name || a.slug,
      url: storeLocalePath(ldOrigin, locale, ldPrimary, ancestorHref(i), pathPrefix),
    })),
    { name: collectionName, url: collectionUrl },
  ]);

  // If the creator has published a COLLECTION_TEMPLATE, render the page
  // through the active theme using its sections + this listing as the magic
  // context. The default layout below stays as the fallback for stores
  // without one. SEO output (JSON-LD) is identical in both branches.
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
      marketRef,
      card: cardSettings,
      apps: storeData?.apps,
    });
    const listing: ListingContext = {
      kind: 'collection',
      // Card-level projection only — see lib/listing.ts.
      products: products.map(listingProjector(Boolean(cardSettings), pagination ? toListingCard : toListingProduct, locale)),
      // The tree only feeds the catalog pills; a collection page reads
      // `collection.children` instead, so it stays out of the RSC payload.
      collections: [],
      collection,
      collectionPath: ancestors,
      query: { search, sort },
      hero: storeData?.theme?.hero?.collections,
      basePath: collectionBase,
      isFiltered: !!search || (explorerState ? isRefinedView(explorerState) : false),
      ...(pagination ? { pagination } : {}),
      ...(explorer ? { explorer } : {}),
      ...(searchMeta ? { searchMeta } : {}),
    };
    return (
      <div className="min-h-screen" dir={tplLocale === 'ar' ? 'rtl' : 'ltr'}>
        {collectionLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: ldJsonSafe(collectionLd) }}
          />
        )}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(collectionBreadcrumbLd) }}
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

  return (
    <div className="min-h-screen" dir={isRTL ? 'rtl' : 'ltr'} {...surface(m, 'listing', true)}>
      {collectionLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(collectionLd) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJsonSafe(collectionBreadcrumbLd) }}
      />
      {/* Hero banner — toggled and styled from store settings; uses the
          collection thumbnail (or store hero image) as background when present */}
      {/* M6.2: with an image the banner keeps a 4:3 / 2:1 minimum height on
          mobile/tablet (the image is cropped from its centre like a
          competitor banner) while the text keeps its desktop size; on
          desktop the padding preset sets the height as before. */}
      {hero.enabled && (
        <div
          className={`relative overflow-hidden ${
            heroImage ? 'flex flex-col justify-center min-h-[75vw] sm:min-h-[50vw] md:min-h-0' : ''
          }`}
          style={
            heroImage
              ? { color: hero.textColor }
              : {
                  background:
                    'linear-gradient(135deg, var(--store-primary, #2563eb) 0%, var(--store-secondary, #1e40af) 100%)',
                  color: hero.textColor,
                }
          }
        >
          {heroImage && (
            <StoreImage
              src={heroImage}
              alt=""
              aria-hidden="true"
              fill
              sizes="100vw"
              preload
              fetchPriority="high"
              unoptimized={isSvgSrc(heroImage)}
              className="object-cover object-center"
            />
          )}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ backgroundColor: `rgba(0,0,0,${hero.overlayAlpha})` }}
          />
          <div className={`relative container mx-auto px-4 ${hero.heightClass}`}>
            {/* Breadcrumb: Home › ancestors… › this (M6 §3) */}
            <nav
              className="flex items-center flex-wrap gap-1 text-xs font-semibold opacity-85 mb-4"
              aria-label="Breadcrumb"
              style={{ color: hero.textColor }}
            >
              <Link href={`${lp}/`} className="hover:opacity-100 hover:underline transition">
                {t('common.home')}
              </Link>
              {ancestors.map((a, i) => (
                <span key={a.id} className="contents">
                  <Crumb className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <Link href={`${lp}${ancestorHref(i)}`} className="hover:opacity-100 hover:underline transition">
                    {pickTranslation(a.translations, locale)?.name || a.slug}
                  </Link>
                </span>
              ))}
              <Crumb className="w-3.5 h-3.5 opacity-60 shrink-0" />
              <span aria-current="page">{collectionName}</span>
            </nav>

            <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight drop-shadow-sm" style={{ color: hero.textColor }}>
              {collectionName}
            </h1>

            {collectionDescription && (
              <div
                className="mt-3 max-w-2xl text-sm md:text-base opacity-85 leading-relaxed prose prose-invert [&_p]:my-1.5 [&_*]:!text-[color:inherit]"
                style={{ color: hero.textColor }}
                dangerouslySetInnerHTML={{ __html: collectionDescription }}
              />
            )}

            {/* The filtered listing shows its own, live count. */}
            {hero.showCount && !explorer && products.length > 0 && (
              <p className="mt-4 text-xs font-semibold opacity-70" style={{ color: hero.textColor }}>
                {productCount}{' '}
                {productCount === 1
                  ? t('store.productSingular')
                  : t('store.productsCount')}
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
      )}

      {explorer ? (
        // Filtered listing: toolbar, filters, chips, grid and paging.
        <div className="container mx-auto px-4 py-6 md:py-8">
          <ListingExplorer init={explorer} motion={m} />
          {collectionLongDescription && (
            <div
              className="mt-12 pt-10 border-t border-gray-100 prose prose-zinc max-w-none leading-relaxed wrap-break-word [&_img]:h-auto [&_img]:max-w-full [&_table]:block [&_table]:overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: collectionLongDescription }}
            />
          )}
        </div>
      ) : (
      <div className="container mx-auto px-4 py-8">
        {/* Search form scoped to this collection */}
        <div className="flex flex-col md:flex-row gap-4 mb-8 items-start md:items-center justify-between">
          <form method="GET" className="flex-1 max-w-md">
            {lang && <input type="hidden" name="lang" value={lang} />}
            {sort && <input type="hidden" name="sort" value={sort} />}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="text"
                name="search"
                defaultValue={search || ''}
                placeholder={t('product.searchPlaceholder')}
                className="w-full pl-10 pr-4 py-2.5 border border-gray-200 rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:border-transparent shadow-sm"
                style={
                  {
                    '--tw-ring-color': 'var(--store-primary, #2563eb)',
                  } as React.CSSProperties
                }
              />
            </div>
          </form>

          {/* Sort */}
          {products.length > 0 && (
            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
              <div className="flex gap-1 flex-wrap">
                {[
                  { value: '', label: t('product.sortDefault') },
                  { value: 'price_asc', label: t('product.sortPriceLow') },
                  { value: 'price_desc', label: t('product.sortPriceHigh') },
                  { value: 'newest', label: t('product.sortNewest') },
                ].map((opt) => (
                  <Link
                    key={opt.value}
                    href={buildSortUrl(opt.value)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all border ${
                      (sort || '') === opt.value
                        ? 'border-transparent shadow-sm'
                        : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'
                    }`}
                    style={
                      (sort || '') === opt.value
                        ? { backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }
                        : {}
                    }
                  >
                    {opt.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sub-collections strip — if this collection has children, render them as quick links */}
        {collection.children && collection.children.length > 0 && (
          <div className="mb-8 flex flex-wrap gap-2">
            {collection.children
              .filter((c) => c.is_active !== false)
              .map((child) => {
                const tr = pickTranslation(child.translations, locale);
                return (
                  <Link
                    key={child.id}
                    href={`${lp}${collectionHref({ path: child.path ?? [...chainSlugs, child.slug], slug: child.slug })}`}
                    className="px-4 py-2 rounded-full text-xs font-semibold bg-white text-gray-600 border border-gray-200 hover:border-gray-300 hover:shadow-sm transition-all"
                  >
                    {tr?.name || child.slug}
                  </Link>
                );
              })}
          </div>
        )}

        {/* Smart search: "showing results for" / "did you mean" (nothing without the app). */}
        <SearchMetaLine
          meta={searchMeta}
          labels={() => ({ ...searchMetaLabels(t, 'listing.'), nearOnly: relatedLabels(t).nearOnly })}
          empty={products.length === 0}
          term={search}
          hrefFor={(q) => {
            const p = new URLSearchParams();
            p.set('search', q);
            if (lang) p.set('lang', lang);
            if (sort) p.set('sort', sort);
            return `${lp}${collectionBase}?${p.toString()}`;
          }}
          className={products.length === 0 ? 'text-sm text-gray-500 text-center' : undefined}
        />

        {/* Products grid */}
        {products.length === 0 ? (
          <div className="text-center py-24">
            <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
              <Search className="w-7 h-7 text-gray-300" />
            </div>
            <p className="text-gray-500 font-medium">{t('common.noProducts')}</p>
            <Link
              href={`${lp}/products`}
              className="inline-block mt-4 text-sm font-semibold hover:underline"
              style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
            >
              {t('common.viewAll')}
            </Link>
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
            variant="collection"
            // Smart search: related products get their divider (nothing without them).
            {...(searchMeta?.semantic ? { searchMeta, relatedLabels: relatedLabels(t) } : {})}
            // Banner image is the LCP when shown; else the first cards.
            priorityFirst={!(hero.enabled && heroImage)}
          />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6" {...stagger(m)}>
            {products.map((product, index) => {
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
                      ? promo.type === 'PERCENTAGE' ||
                        promo.type === 'FLASH_SALE'
                        ? `${promo.value}% off`
                        : promo.type === 'FREE_SHIPPING'
                        ? 'Free Shipping'
                        : promo.translations?.[0]?.title ||
                          'Offer'
                      : undefined
                  }
                  vendorName={product.vendor?.company_name}
                  motion={m}
                  sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                  // Banner image is the LCP when shown; else the first cards.
                  priority={!(hero.enabled && heroImage) && index < 2}
                  eager={index < 4}
                />
              );
            })}
          </div>
        )}

        {/* M6.2: long SEO description below the products. Server-rendered so
            crawlers see it without JS; HTML is sanitised on write by the API.
            `dir` is inherited from the page wrapper, so RTL stays correct. */}
        {collectionLongDescription && (
          <div
            className="mt-12 pt-10 border-t border-gray-100 prose prose-zinc max-w-none leading-relaxed wrap-break-word [&_img]:h-auto [&_img]:max-w-full [&_table]:block [&_table]:overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: collectionLongDescription }}
          />
        )}
      </div>
      )}
    </div>
  );
}

export async function generateMetadata({
  params,
  searchParams,
}: CollectionPageProps) {
  const { storeSlug, path: pathSegments } = await params;
  const query = await searchParams;
  const { lang } = query;

  try {
    const [tree, store, t] = await Promise.all([
      storefront.getCreatorCategories(storeSlug) as Promise<CreatorCategory[]>,
      storefront.getStore(storeSlug, await getRequestMarket()) as Promise<{
        custom_domain?: string | null;
        market?: MarketRoute | null;
        markets?: MarketRoute[];
        language_config?: { primary_locale?: string; secondary_locales?: string[] } | null;
        theme_customizations?: unknown;
        theme?: { hero?: { collections?: { image_url?: string } } } | null;
        logo_url?: string | null;
      } | null>,
      getTranslations(),
    ]);
    const primaryLocale = store?.language_config?.primary_locale || 'en';
    const secondary: string[] = store?.language_config?.secondary_locales || [];
    const locale = lang || primaryLocale;

    const chain = resolveCollection(tree || [], pathSegments || []);
    if (!chain) return {};
    const collection = chain[chain.length - 1]!;
    const handle = collection.slug;
    const tr = pickTranslation(collection.translations, locale);

    // Previously title + description only, so a collection inherited the
    // layout's canonical and declared itself a duplicate of the homepage.
    const pathPrefix = await getRequestPathPrefix();
    const alternates = buildStoreAlternates({
      pathPrefix,
      origin: buildStoreOrigin(storeSlug, store?.custom_domain || null, store?.market),
      locale,
      primaryLocale,
      secondaryLocales: secondary,
      path: collectionHref({ path: chain.map((n) => n.slug), slug: handle }),
      markets: store?.markets,
      market: store?.market,
      noindex: await getRequestNoindex(),
      storeCustomDomain: store?.custom_domain ?? null,
      storeSlug,
    });

    // M166 A: page N > 1 is its own canonical (not page 1) and carries no
    // hreflang (another market may hide products, so its page N differs).
    // Refined views keep their clean canonical (they are noindex anyway).
    const refined = readListingSettings(store?.theme_customizations) !== null && isRefinedView(parseFilterState(query));
    const pageParam = parseListingPage(query.page);
    const page = 'page' in pageParam ? pageParam.page : 1;
    const paged = page > 1 && !refined;
    if (paged) {
      alternates.canonical = listingPageCanonical(alternates.canonical, page);
      alternates.languages = {};
    }

    const baseTitle = collectionMetaTitle(tr, handle);
    const title = paged ? `${baseTitle} - ${t('product.pageN', { n: page })}` : baseTitle;
    const description = collectionMetaDescription(tr);
    // M161 C: the thumbnail, else the collections hero, else the store logo.
    const heroImage = store?.theme?.hero?.collections?.image_url;
    const image = collection.thumbnail_url
      ? resolveMediaUrl(collection.thumbnail_url)
      : heroImage
        ? resolveMediaUrl(heroImage)
        : undefined;

    return {
      title,
      description,
      alternates,
      openGraph: buildStoreOpenGraph({
        title,
        description,
        url: alternates.canonical,
        image,
        fallbackImage: ogFallbackImage(store, resolveMediaUrl),
        locale,
        country: requestCountry(store?.market, pathPrefix),
      }),
      // M4.4: a flagged collection with no published product stays out of
      // the index (and out of the sitemap, filtered by the API). A refined
      // view of the filtered listing (filters, search, sort) too, while the
      // canonical stays the clean collection URL.
      ...(collectionIsNoindex(collection) || refined
        ? { robots: { index: false, follow: true } }
        : {}),
    };
  } catch {
    return {};
  }
}
