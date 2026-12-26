'use client';

// Component implementation. Definition lives in ProductListingMagic.tsx.
//
// Full-fidelity listing body for CATALOG_TEMPLATE (/products) and
// COLLECTION_TEMPLATE (/collections/[handle]). The markup is the standalone
// routes' listing markup moved here 1:1 so a published template matches the
// non-builder design; the creator's show/hide toggles simply gate each part.
// All data (filtering, sorting, hero config) is computed by the route and
// arrives through `listing` — this component only renders it, exactly like
// `product-page` renders from `product`.

import { useStorePathPrefix } from '@/hooks/useStorePathPrefix';
import { Fragment, useId, useRef } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Search, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import { resolveHero, type HeroHeight, type HeroPageConfig } from '@/lib/hero';
import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { CollapsibleHtml } from '@/components/common/CollapsibleHtml';
import { stripHtmlToText } from '@/lib/collectionSeo';
import { collectionHref, collectionPathInChain } from '@/lib/collectionPath';
import { productLinkFallbackLocale, productLinkSlug } from '@/lib/productPaths';
import { useMarket } from '@/hooks/useMarket';
import { useListingPages } from '@/hooks/useListingPages';
import { ListingExplorer } from '@/components/listing/explorer/ListingExplorer.client';
import { ListingLoadMore } from '@/components/listing/ListingLoadMore';
import { ListingPageLinks } from '@/components/listing/ListingPageLinks';
import { serverModePager } from '@/lib/listingPaging';
import { relatedDividerAt, relatedLabels, searchMetaLabels } from '@/lib/searchMeta';
import { RelatedDivider } from '@/components/search/RelatedDivider';
import { SearchMetaLine } from '@/components/listing/SearchMetaLine';
import { MotionText } from '../../../creative/primitives/Motion';
import { rise, stagger } from '../../../creative/recipes';
import type { ListingCollection, ListingProduct, SectionRenderProps } from '../../../types';

const NO_PRODUCTS: ListingProduct[] = [];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

// Card image aspect ratio — same option set as featured-products.
const CARD_ASPECT: Record<string, string> = {
  square: 'aspect-square',
  portrait: 'aspect-[4/5]',
  landscape: 'aspect-[4/3]',
};

const HERO_HEIGHTS: readonly HeroHeight[] = ['sm', 'md', 'lg'];
// Prose styling shared by both long-description positions.
const LONG_DESCRIPTION_CLASS =
  'prose prose-zinc max-w-none leading-relaxed wrap-break-word [&_img]:h-auto [&_img]:max-w-full [&_table]:block [&_table]:overflow-x-auto';

// Product links use a translation with a *usable* slug (`isUsableSlug`, via
// `productLinkSlug`). Secondary-locale translations sometimes have a degenerate
// slug (empty, or a stray "-" when slugifying a non-Latin title strips
// everything) — those would resolve to a 404. A letter or digit in any script
// is required. Without a slug in the locale the link takes the market default
// (else primary) locale's slug, like the canonical (M163).

function pickCollectionTranslation(translations: ListingCollection['translations'] | undefined, locale: string) {
  if (!translations?.length) return undefined;
  return (
    translations.find((tr) => tr.locale === locale) ||
    translations.find((tr) => tr.locale === 'en') ||
    translations[0]
  );
}

// Promotion badge text — mirrors the standalone routes' inline expression.
function promotionLabelFor(product: ListingProduct): string | undefined {
  const promo = (
    product.promotions as Array<{ type?: string; value?: unknown; translations?: Array<{ title?: string }> }> | undefined
  )?.[0];
  if (!promo) return undefined;
  if (promo.type === 'PERCENTAGE' || promo.type === 'FLASH_SALE') return `${promo.value}% off`;
  if (promo.type === 'FREE_SHIPPING') return 'Free Shipping';
  return promo.translations?.[0]?.title || 'Offer';
}

const SORT_KEYS = [
  { value: '', key: 'product.sortDefault' },
  { value: 'price_asc', key: 'product.sortPriceLow' },
  { value: 'price_desc', key: 'product.sortPriceHigh' },
  { value: 'newest', key: 'product.sortNewest' },
] as const;

export function ProductListingMagic({ settings, content, locale, primaryLocale, storeSlug, listing, currency, motion }: SectionRenderProps) {
  const t = useTranslations();
  // Scoped class so the per-breakpoint grid-template-columns rules in the
  // injected <style> below don't leak to other instances on the same page.
  // Hooks run before the early return to keep call order stable.
  const scopeClass = `pl-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Server mode (large catalogue): the route sent the first page and the
  // section appends the next ones. Without `pagination` this returns
  // `listing.products` as is and never fetches.
  const pages = useListingPages({ storeSlug, initial: listing?.products ?? NO_PRODUCTS, pagination: listing?.pagination, locale, searchMeta: listing?.searchMeta });
  const gridRef = useRef<HTMLDivElement>(null);
  // Link prefix of the request (M156 locale paths), else `/<locale>`.
  const lp = useStorePathPrefix(locale, primaryLocale);
  const linkFallbackLocale = productLinkFallbackLocale(primaryLocale, useMarket());

  // No listing in context (e.g. builder preview before data loads, or a
  // collection preview on a store with no collections) — show a recognisable
  // placeholder rather than crashing.
  if (!listing || (listing.kind === 'collection' && !listing.collection)) {
    return (
      <div
        className="text-center py-16 px-4"
        style={{
          backgroundColor: 'var(--theme-colors-surface)',
          border: '1px dashed var(--theme-colors-border)',
          borderRadius: 'var(--theme-radius-md)',
          color: 'var(--theme-colors-muted)',
        }}
      >
        <div className="text-xs uppercase tracking-wide">
          {locale === 'ar' ? 'قائمة المنتجات' : 'Product listing'}
        </div>
        <p className="text-sm mt-2">
          {locale === 'ar'
            ? 'تظهر هنا قائمة المنتجات (البانر، البحث، التصنيفات، الفرز وشبكة المنتجات).'
            : 'The product listing renders here (banner, search, collections, sorting and the product grid).'}
        </p>
      </div>
    );
  }

  const isCollection = listing.kind === 'collection';
  const { query, basePath, isFiltered, pagination } = listing;
  const products = pages.products;
  const firstPageCount = listing.products.length;
  // Server mode counts every matching product, not just the loaded ones.
  const explorer = listing.explorer;
  // M166 A: crawlable links to the other pages (`?page=N`, server mode).
  const pager = serverModePager(pagination, pages.firstPage, pages.lastPage);
  const productCount = explorer ? explorer.total : pagination ? pages.total : products.length;
  const { search, sort, category, creator_category } = query;

  // Secondary locales get a path prefix AND a `lang` query param (the proxy
  // rewrites `/{locale}/…` to `?lang=`); the primary locale stays canonical.
  // Mirrors how the standalone routes build `lp` and `p.set('lang', lang)`.
  const lang = locale !== primaryLocale ? locale : undefined;
  const base = `${lp}${basePath}`;

  // ── Settings ──
  const showHero = settings.show_hero !== false;
  const showSearch = settings.show_search !== false;
  const showCollections = settings.show_collections !== false;
  const showSort = settings.show_sort !== false;
  const showDescription = settings.show_description !== false;
  // The collection description (hero) is collapsed to a few lines with a
  // "Show more" toggle unless turned off; WP imports put long SEO text here.
  const descriptionCollapsed = settings.description_collapsed !== false;
  const descriptionLines = Math.min(
    12,
    Math.max(2, Number(settings.description_lines) || 3),
  );
  const showBackLink = settings.show_back_link !== false;
  // M6.2: the long SEO text is an explicit section setting so the builder
  // shows everything the collection page renders. Defaults keep older
  // templates unchanged (on, below the products).
  const showLongDescription = settings.show_long_description !== false;
  const longDescriptionAbove = settings.long_description_position === 'above';
  // Shown in full by default; collapsed to a few lines with a "Show more"
  // toggle only when the section turns it on.
  const longDescriptionCollapsed = settings.long_description_collapsed === true;
  const longDescriptionLines = Math.min(
    12,
    Math.max(2, Number(settings.long_description_lines) || 3),
  );
  const renderLongDescription = (html: string, extra: string) =>
    longDescriptionCollapsed ? (
      <CollapsibleHtml
        html={html}
        lines={longDescriptionLines}
        className={`${LONG_DESCRIPTION_CLASS} ${extra}`}
      />
    ) : (
      <div
        className={`${LONG_DESCRIPTION_CLASS} ${extra}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  const columns = clamp((settings.columns as number) ?? 4, 1, 6);
  const columnsTablet = clamp((settings.columns_tablet as number) ?? Math.min(columns, 3), 1, 6);
  const columnsMobile = clamp((settings.columns_mobile as number) ?? Math.min(columnsTablet, 2), 1, 4);
  const aspectClass = CARD_ASPECT[(settings.aspect as string) || 'square'] || CARD_ASPECT.square;

  // Hero: `auto` keeps the store setting (falling back to today's per-page
  // default — md for the catalog, lg for a collection); an explicit size
  // overrides the store setting.
  const explicitHeight = HERO_HEIGHTS.find((h) => h === settings.hero_height);
  const heroCfg: HeroPageConfig | undefined = explicitHeight ? { ...listing.hero, height: explicitHeight } : listing.hero;
  const hero = resolveHero(heroCfg, { height: isCollection ? 'lg' : 'md' });
  // The sort-bar count only follows the section toggle; the hero count also
  // honours the store's banner "show count" flag — same split as the routes.
  const showCount = settings.show_count !== false;
  const showHeroCount = showCount && hero.showCount;
  // The collection's own thumbnail takes priority as the background; the
  // store-level hero image is the fallback when a collection has no thumbnail.
  const collectionThumb = isCollection ? listing.collection?.thumbnail_url : undefined;
  const heroImage = collectionThumb
    ? resolveMediaUrl(collectionThumb)
    : hero.imageUrl
    ? resolveMediaUrl(hero.imageUrl)
    : undefined;
  const heroGradientStyle: React.CSSProperties = {
    background:
      'linear-gradient(135deg, var(--store-primary, #2563eb) 0%, var(--store-secondary, #1e40af) 100%)',
    color: hero.textColor,
  };
  // Catalog banner: image + overlay render as layers (see JSX) so the image
  // goes through the optimizer; only the text color stays on the box.
  const heroStyle: React.CSSProperties = heroImage ? { color: hero.textColor } : heroGradientStyle;
  // Banner image is the LCP when shown; otherwise the first product cards are.
  const heroImageShown = !!heroImage && showHero && hero.enabled;
  // Card widths per the scoped grid rules below.
  const cardSizes = `(min-width: 1024px) ${Math.ceil(100 / columns)}vw, (min-width: 768px) ${Math.ceil(100 / columnsTablet)}vw, ${Math.ceil(100 / columnsMobile)}vw`;

  // ── Catalog-only data ──
  const heading = (content.heading as string) || t('common.products');
  const subheading = (content.subheading as string) || '';
  // Flatten creator categories (root / child / grandchild, M6 §3) so deeper
  // levels render as indented pills inline.
  type FlatCollection = ListingCollection & { depth: number };
  const flatCollections: FlatCollection[] = [];
  const MAX_PILL_DEPTH = 2;
  const pushPills = (nodes: ListingCollection[] | undefined, depth: number) => {
    for (const node of nodes || []) {
      if (node.is_active === false) continue;
      flatCollections.push({ ...node, depth });
      if (depth < MAX_PILL_DEPTH) pushPills(node.children, depth + 1);
    }
  };
  if (!isCollection) pushPills(listing.collections, 0);

  // ── Collection-only data ──
  const collection = listing.collection;
  const collectionTranslation = pickCollectionTranslation(collection?.translations, locale);
  const collectionName = collectionTranslation?.name || collection?.slug || '';
  const collectionDescription = collectionTranslation?.description || undefined;
  // M6.2: long SEO text below the products. It arrives with the tree data,
  // so it is part of the server-rendered HTML. Skipped when the editor saved
  // only empty markup (e.g. "<p></p>").
  const collectionLongDescription =
    isCollection && showLongDescription && stripHtmlToText(collectionTranslation?.long_description)
      ? collectionTranslation?.long_description || undefined
      : undefined;
  const isRTL = locale === 'ar';
  const Crumb = isRTL ? ChevronLeft : ChevronRight;
  // Ancestors of the current collection, root first (M6 §3).
  const collectionPath = (listing.collectionPath || []).filter((c) => c.is_active !== false);
  const subCollections = (collection?.children || []).filter((c) => c.is_active !== false);
  // M6.7 hierarchical URLs: an ancestor's `path`, else its prefix of the
  // ancestors chain; a child's `path`, else the current basePath + its slug.
  const ancestorHref = (index: number) =>
    collectionHref({ path: collectionPathInChain(collectionPath, index), slug: collectionPath[index]!.slug });
  const childHref = (child: ListingCollection) =>
    child.path?.length
      ? collectionHref(child)
      : `${listing.basePath.startsWith('/collections/') ? listing.basePath : '/collections'}/${child.slug}`;

  // ── URL builders (preserve the other active filters and the locale) ──
  const buildFilterUrl = (overrides: { category?: string | null; creator_category?: string | null }) => {
    const p = new URLSearchParams();
    if (search) p.set('search', search);
    const nextCategory =
      overrides.category === null ? undefined : overrides.category !== undefined ? overrides.category : category;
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
    return `${base}${qs ? `?${qs}` : ''}`;
  };
  const buildSortUrl = (s: string) => {
    const p = new URLSearchParams();
    if (search) p.set('search', search);
    if (!isCollection) {
      if (category) p.set('category', category);
      if (creator_category) p.set('creator_category', creator_category);
    }
    if (lang) p.set('lang', lang);
    if (s) p.set('sort', s);
    const qs = p.toString();
    return `${base}${qs ? `?${qs}` : ''}`;
  };
  // Smart search suggestion: the same listing with the suggested search text.
  const suggestionUrl = (q: string) => {
    const p = new URLSearchParams();
    p.set('search', q);
    if (!isCollection) {
      if (category) p.set('category', category);
      if (creator_category) p.set('creator_category', creator_category);
    }
    if (lang) p.set('lang', lang);
    if (sort) p.set('sort', sort);
    return `${base}?${p.toString()}`;
  };
  const sortOptions = SORT_KEYS.map((o) => ({ value: o.value, label: t(o.key) }));
  const activePill = { backgroundColor: 'var(--store-primary, #2563eb)', borderColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' };

  const countLine = (
    <>
      {productCount} {productCount === 1 ? t('store.productSingular') : t('store.productsCount')}
    </>
  );

  const sortPills = (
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
          style={(sort || '') === opt.value ? activePill : {}}
        >
          {opt.label}
        </Link>
      ))}
    </div>
  );

  const searchForm = (
    <form method="GET" className="flex-1 max-w-md">
      {!isCollection && category && <input type="hidden" name="category" value={category} />}
      {!isCollection && creator_category && <input type="hidden" name="creator_category" value={creator_category} />}
      {lang && <input type="hidden" name="lang" value={lang} />}
      {isCollection && sort && <input type="hidden" name="sort" value={sort} />}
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

  const wave = (
    <div className="absolute bottom-0 inset-x-0 h-6 overflow-hidden">
      <svg viewBox="0 0 1440 24" preserveAspectRatio="none" className="w-full h-6">
        <path d="M0,12 C480,24 960,0 1440,12 L1440,24 L0,24 Z" fill="white" />
      </svg>
    </div>
  );

  const emptyState = (
    <div className="text-center py-24">
      <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
        <Search className="w-7 h-7 text-gray-300" />
      </div>
      <p className="text-gray-500 font-medium">{t('common.noProducts')}</p>
      {isCollection ? (
        <Link
          href={`${lp}/products`}
          className="inline-block mt-4 text-sm font-semibold hover:underline"
          style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
        >
          {t('common.viewAll')}
        </Link>
      ) : (
        isFiltered && (
          <Link
            href={`${lp}/products`}
            className="inline-block mt-4 text-sm font-semibold hover:underline"
            style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
          >
            {t('product.clearFilters')}
          </Link>
        )
      )}
    </div>
  );

  // Smart search: index of the first related product (-1 = none, the grid as before).
  const relatedAt = relatedDividerAt(pages.searchMeta, products.map((p) => p.id));
  const grid = (
    <div ref={gridRef} className={`grid gap-4 md:gap-6 ${scopeClass}`} {...stagger(motion ? 'scroll' : undefined)}>
      {products.map((product, index) => {
        const translation =
          product.translations.find((tr) => tr.locale === locale) ||
          product.translations.find((tr) => tr.locale === 'en') ||
          product.translations[0];
        const linkSlug = productLinkSlug(product.translations, locale, linkFallbackLocale) || product.id;
        const cardNode = (
          <StoreProductCard
            key={product.id}
            card={product.card}
            productId={product.id}
            productSlug={linkSlug}
            href={`${lp}/products/${linkSlug}`}
            title={translation?.title || 'Untitled'}
            price={Number(product.base_price)}
            taxRateBp={product.tax_rate_bp}
            comparePrice={product.compare_at_price ? Number(product.compare_at_price) : undefined}
            imageUrl={product.images[0]?.url ? resolveMediaUrl(product.images[0].url) : undefined}
            currency={currency}
            promotionLabel={promotionLabelFor(product)}
            vendorName={product.vendor?.company_name}
            aspectClass={aspectClass}
            sizes={cardSizes}
            priority={!heroImageShown && index < Math.min(2, columnsMobile)}
            eager={index < columns}
            motion={motion}
            // Cards appended by "load more" rise once as they mount, one wave per desktop row.
            arriving={motion && pagination && index >= firstPageCount ? (index - firstPageCount) % columns : undefined}
          />
        );
        if (index !== relatedAt) return cardNode;
        return (
          <Fragment key={`related-${product.id}`}>
            <RelatedDivider labels={relatedLabels(t)} first={index === 0} />
            {cardNode}
          </Fragment>
        );
      })}
    </div>
  );

  // Map the theme tokens onto the legacy --store-* variables the moved markup
  // reads (pills, links, banner gradient). The live storefront layout sets
  // them from the same tokens, but the builder preview has no such layout
  // and would otherwise fall back to the hardcoded blue.
  const scopeStyle = {
    ['--store-primary' as string]: 'var(--theme-colors-primary)',
    ['--store-primary-contrast' as string]: 'var(--theme-colors-primaryContrast, #fff)',
    ['--store-secondary' as string]: 'var(--theme-colors-secondary)',
  } as React.CSSProperties;

  return (
    <section style={scopeStyle}>
      {/* Per-breakpoint grid columns — inline styles can't carry media queries
          so we inject a scoped style block keyed off the section's useId. */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
.${scopeClass} { grid-template-columns: repeat(${columns}, minmax(0, 1fr)); }
@media (max-width: 1023px) {
  .${scopeClass} { grid-template-columns: repeat(${columnsTablet}, minmax(0, 1fr)); }
}
@media (max-width: 767px) {
  .${scopeClass} { grid-template-columns: repeat(${columnsMobile}, minmax(0, 1fr)); }
}
          `.trim(),
        }}
      />

      {/* Page header banner — toggled and styled from store settings */}
      {showHero && hero.enabled && !isCollection && (
        <div className={`relative overflow-hidden text-center ${hero.heightClass}`} style={heroStyle}>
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
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: `rgba(0,0,0,${hero.overlayAlpha})` }} />
          <div className="relative container mx-auto px-4">
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight" style={{ color: hero.textColor }}>
              <MotionText motion={motion} text={heading} />
            </h1>
            {subheading && (
              <p className="mt-2 max-w-2xl mx-auto text-sm md:text-base opacity-85" style={{ color: hero.textColor }}>
                {subheading}
              </p>
            )}
            {showHeroCount && !explorer && productCount > 0 && (
              <p className="text-sm mt-2 opacity-70" style={{ color: hero.textColor }}>
                {countLine}
              </p>
            )}
          </div>
          {wave}
        </div>
      )}

      {/* Collection hero — uses the collection thumbnail (or store hero image)
          when present. M6.2: with an image the banner keeps a 4:3 / 2:1 minimum height
          on mobile/tablet (the image is cropped from its centre like a
          competitor banner) while the text keeps its desktop size; on desktop
          the padding preset sets the height as before. */}
      {showHero && hero.enabled && isCollection && (
        <div
          className={`relative overflow-hidden ${
            heroImage ? 'flex flex-col justify-center min-h-[75vw] sm:min-h-[50vw] md:min-h-0' : ''
          }`}
          style={heroImage ? { color: hero.textColor } : heroGradientStyle}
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
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: `rgba(0,0,0,${hero.overlayAlpha})` }} />
          <div className={`relative container mx-auto px-4 ${hero.heightClass}`}>
            {/* Breadcrumb: Home › ancestors… › this (M6 §3) */}
            {showBackLink && (
              <nav
                className="flex items-center flex-wrap gap-1 text-xs font-semibold opacity-85 mb-4"
                aria-label="Breadcrumb"
                style={{ color: hero.textColor }}
              >
                <Link href={`${lp}/`} className="hover:opacity-100 hover:underline transition">
                  {t('common.home')}
                </Link>
                {collectionPath.map((a, i) => (
                  <span key={a.id} className="contents">
                    <Crumb className="w-3.5 h-3.5 opacity-60 shrink-0" />
                    <Link href={`${lp}${ancestorHref(i)}`} className="hover:opacity-100 hover:underline transition">
                      {pickCollectionTranslation(a.translations, locale)?.name || a.slug}
                    </Link>
                  </span>
                ))}
                <Crumb className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <span aria-current="page">{collectionName}</span>
              </nav>
            )}

            <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight drop-shadow-sm" style={{ color: hero.textColor }}>
              <MotionText motion={motion} text={collectionName} />
            </h1>

            {showDescription && collectionDescription &&
              (descriptionCollapsed ? (
                <CollapsibleHtml
                  html={collectionDescription}
                  lines={descriptionLines}
                  buttonColor={hero.textColor}
                  className="mt-3 max-w-2xl text-sm md:text-base opacity-85 leading-relaxed prose prose-invert [&_p]:my-1.5 [&_*]:!text-[color:inherit]"
                  style={{ color: hero.textColor }}
                />
              ) : (
                <div
                  className="mt-3 max-w-2xl text-sm md:text-base opacity-85 leading-relaxed prose prose-invert [&_p]:my-1.5 [&_*]:!text-[color:inherit]"
                  style={{ color: hero.textColor }}
                  dangerouslySetInnerHTML={{ __html: collectionDescription }}
                />
              ))}

            {showHeroCount && !explorer && productCount > 0 && (
              <p className="mt-4 text-xs font-semibold opacity-70" style={{ color: hero.textColor }}>
                {countLine}
              </p>
            )}
          </div>
          {wave}
        </div>
      )}

      {/* Banner hidden — keep the page heading (and, on a collection, its name,
          description and back link) so the page still has an h1 that matches
          its JSON-LD instead of losing its title with the banner. */}
      {!(showHero && hero.enabled) && (
        <div className="container mx-auto px-4 pt-8">
          {isCollection && showBackLink && (
            <nav
              className="flex items-center flex-wrap gap-1 text-xs font-semibold text-gray-500 mb-3"
              aria-label="Breadcrumb"
            >
              <Link href={`${lp}/`} className="hover:text-gray-800 transition">
                {t('common.home')}
              </Link>
              {collectionPath.map((a, i) => (
                <span key={a.id} className="contents">
                  <Crumb className="w-3.5 h-3.5 text-gray-300 shrink-0" />
                  <Link href={`${lp}${ancestorHref(i)}`} className="hover:text-gray-800 transition">
                    {pickCollectionTranslation(a.translations, locale)?.name || a.slug}
                  </Link>
                </span>
              ))}
              <Crumb className="w-3.5 h-3.5 text-gray-300 shrink-0" />
              <span aria-current="page" className="text-gray-700">{collectionName}</span>
            </nav>
          )}
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-gray-900">
            <MotionText motion={motion} text={isCollection ? collectionName : heading} />
          </h1>
          {!isCollection && subheading && (
            <p className="mt-2 max-w-2xl text-sm md:text-base text-gray-500" {...rise(motion, { i: 2 })}>{subheading}</p>
          )}
          {isCollection && showDescription && collectionDescription &&
            (descriptionCollapsed ? (
              <CollapsibleHtml
                html={collectionDescription}
                lines={descriptionLines}
                className="mt-3 max-w-2xl text-sm md:text-base text-gray-600 leading-relaxed prose [&_p]:my-1.5"
              />
            ) : (
              <div
                className="mt-3 max-w-2xl text-sm md:text-base text-gray-600 leading-relaxed prose [&_p]:my-1.5"
                dangerouslySetInnerHTML={{ __html: collectionDescription }}
              />
            ))}
        </div>
      )}

      {explorer ? (
        // Filtered listing (store setting): the explorer replaces search,
        // pills, sort, grid and paging; the long description stays.
        <div className="container mx-auto px-4 py-6 md:py-8">
          {collectionLongDescription &&
            longDescriptionAbove &&
            renderLongDescription(collectionLongDescription, 'mb-10 pb-8 border-b border-gray-100')}
          <ListingExplorer init={explorer} motion={motion ? 'scroll' : undefined} aspectClass={aspectClass} />
          {collectionLongDescription &&
            !longDescriptionAbove &&
            renderLongDescription(collectionLongDescription, 'mt-12 pt-10 border-t border-gray-100')}
        </div>
      ) : (
      <div className="container mx-auto px-4 py-8">
        {!isCollection ? (
          <>
            {/* Search + filter bar */}
            {(showSearch || (showCollections && flatCollections.length > 0)) && (
              <div className="flex flex-col md:flex-row gap-4 mb-8">
                {showSearch && searchForm}

                {/* Store Collections — the creator's own categories. Admin/provider
                    taxonomy is intentionally hidden on the storefront. */}
                {showCollections && flatCollections.length > 0 && (
                  <div className="flex flex-col gap-3 md:flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-gray-500 shrink-0 me-1">
                        {t('store.store_collections')}
                      </span>
                      <Link
                        href={buildFilterUrl({ creator_category: null })}
                        className={`px-4 py-2 rounded-full text-xs font-semibold transition-all border ${
                          !creator_category
                            ? 'shadow-sm border-transparent'
                            : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:shadow-sm'
                        }`}
                        style={!creator_category ? activePill : {}}
                      >
                        {t('product.all')}
                      </Link>
                      {flatCollections.map((cc) => {
                        const ccTranslation = pickCollectionTranslation(cc.translations, locale);
                        const isActive = creator_category === cc.slug;
                        return (
                          <Link
                            key={cc.id}
                            href={buildFilterUrl({ creator_category: cc.slug })}
                            className={`px-4 py-2 rounded-full text-xs font-semibold transition-all border ${
                              isActive
                                ? 'shadow-sm border-transparent'
                                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:shadow-sm'
                            } ${cc.depth === 1 ? 'ms-4' : cc.depth >= 2 ? 'ms-8' : ''}`}
                            style={isActive ? activePill : {}}
                          >
                            {cc.depth > 0 ? '— ' : ''}
                            {ccTranslation?.name || 'Unnamed'}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Sort + count bar. Stacks on mobile: the four sort pills don't fit
                beside the count on narrow screens, and an unwrapped row would
                overflow the page. */}
            {products.length > 0 && (showSort || showCount) && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
                {showCount && <p className="text-sm text-gray-500 shrink-0">{countLine}</p>}
                {showSort && (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ArrowUpDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                    {sortPills}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Search form scoped to this collection + sort */}
            {(showSearch || (showSort && products.length > 0)) && (
              <div className="flex flex-col md:flex-row gap-4 mb-8 items-start md:items-center justify-between">
                {showSearch && searchForm}

                {/* Sort */}
                {showSort && products.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    {sortPills}
                  </div>
                )}
              </div>
            )}

            {/* Sub-collections strip — if this collection has children, render them as quick links */}
            {showCollections && subCollections.length > 0 && (
              <div className="mb-8 flex flex-wrap gap-2">
                {subCollections.map((child) => {
                  const tr = pickCollectionTranslation(child.translations, locale);
                  return (
                    <Link
                      key={child.id}
                      href={`${lp}${childHref(child)}`}
                      className="px-4 py-2 rounded-full text-xs font-semibold bg-white text-gray-600 border border-gray-200 hover:border-gray-300 hover:shadow-sm transition-all"
                    >
                      {tr?.name || child.slug}
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* M6.2: long SEO description above the products when the section says so. */}
        {collectionLongDescription &&
          longDescriptionAbove &&
          renderLongDescription(collectionLongDescription, 'mb-12 pb-10 border-b border-gray-100')}

        {/* Smart search: "showing results for" / "did you mean" (nothing without the app). */}
        <SearchMetaLine
          meta={listing.searchMeta}
          labels={() => ({ ...searchMetaLabels(t, 'listing.'), nearOnly: relatedLabels(t).nearOnly })}
          empty={products.length === 0}
          term={query.search}
          hrefFor={suggestionUrl}
          className={products.length === 0 ? 'text-sm text-gray-500 text-center' : undefined}
        />

        {/* M166 A: link back to the previous page on `?page=N`. */}
        {pagination && products.length > 0 && <ListingPageLinks pager={pager} position="top" />}

        {/* Products grid */}
        {products.length === 0 ? emptyState : grid}

        {/* Server mode: count of loaded products and the "load more" button. */}
        {pagination && products.length > 0 && (
          <>
            <ListingLoadMore
              shown={products.length}
              total={pages.total}
              hasMore={pages.hasMore}
              loading={pages.loading}
              error={pages.error}
              onLoadMore={pages.loadMore}
              gridRef={gridRef}
              motion={motion}
              nextHref={pager?.nextHref}
              offset={(pages.firstPage - 1) * pagination.pageSize}
            />
            <ListingPageLinks pager={pager} />
          </>
        )}

        {/* M6.2: long SEO description below the products (default position).
            HTML is sanitised on write by the API; `dir` is inherited from the
            page wrapper, so RTL stays correct. */}
        {collectionLongDescription &&
          !longDescriptionAbove &&
          renderLongDescription(collectionLongDescription, 'mt-12 pt-10 border-t border-gray-100')}
      </div>
      )}
    </section>
  );
}
