'use client';

// Product grid of the built-in /products and collection routes in server
// mode (catalogue above LISTING_SERVER_THRESHOLD): the server-rendered first
// page plus the pages appended by "load more". Each card gets the same
// card props as the route's legacy grid (the dispatcher renders the classic
// ProductCard unless the store has card settings).

import { Fragment, useRef } from 'react';
import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { ListingLoadMore } from '@/components/listing/ListingLoadMore';
import { ListingPageLinks } from '@/components/listing/ListingPageLinks';
import { useListingPages } from '@/hooks/useListingPages';
import { resolveMediaUrl } from '@/lib/api';
import { serverModePager, type ListingPagination } from '@/lib/listingPaging';
import { productLinkSlug } from '@/lib/productPaths';
import { RelatedDivider } from '@/components/search/RelatedDivider';
import { relatedDividerAt, type RelatedLabels, type SearchMeta } from '@/lib/searchMeta';
import type { ListingProduct } from '@/themes/types';
import { stagger, type MotionProp } from '@/themes/creative/recipes';

// Promotion badge text, same expression as the routes' legacy cards. The
// card projection already holds only the first applicable promotion.
function promotionLabelFor(product: ListingProduct): string | undefined {
  const promo = (
    product.promotions as Array<{ type?: string; value?: unknown; translations?: Array<{ title?: string }> }> | undefined
  )?.[0];
  if (!promo) return undefined;
  if (promo.type === 'PERCENTAGE' || promo.type === 'FLASH_SALE') return `${promo.value}% off`;
  if (promo.type === 'FREE_SHIPPING') return 'Free Shipping';
  return promo.translations?.[0]?.title || 'Offer';
}

export function ListingPagedGrid({
  storeSlug,
  initial,
  pagination,
  locale,
  fallbackLocale,
  lp,
  currency,
  gridClassName,
  variant,
  priorityFirst = false,
  motion,
  searchMeta,
  relatedLabels,
}: {
  storeSlug: string;
  /** First page, as card projections (`toListingCard`). */
  initial: ListingProduct[];
  pagination: ListingPagination;
  locale: string;
  /** Locale a product link falls back to without its own slug
   *  (`productLinkFallbackLocale`: market default, else primary; M163). */
  fallbackLocale: string;
  /** Secondary-locale path prefix ('' for the primary locale). */
  lp: string;
  currency?: string;
  gridClassName: string;
  variant: 'catalog' | 'collection';
  /** Collection variant: the first cards are the LCP (no banner image). */
  priorityFirst?: boolean;
  /** Store motion style, from the route (`storeMotionOf`). Unset = today's markup. */
  motion?: MotionProp;
  /** Smart search: `search_meta` of the first page (absent = the grid as before). */
  searchMeta?: SearchMeta;
  /** Texts of the "related products" divider; only read with related products. */
  relatedLabels?: RelatedLabels;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const pages = useListingPages({ storeSlug, initial, pagination, locale, searchMeta });
  // Smart search: index of the first related product (-1 = none, the grid as before).
  const relatedAt = relatedLabels ? relatedDividerAt(pages.searchMeta, pages.products.map((p) => p.id)) : -1;
  // M166 A: crawlable links to the other pages (`?page=N`).
  const pager = serverModePager(pagination, pages.firstPage, pages.lastPage);

  return (
    <>
      <ListingPageLinks pager={pager} position="top" />
      <div ref={gridRef} className={gridClassName} {...stagger(motion ? 'scroll' : undefined)}>
        {pages.products.map((product, index) => {
          const translation =
            product.translations.find((tr) => tr.locale === locale) ||
            product.translations.find((tr) => tr.locale === 'en') ||
            product.translations[0];
          const linkSlug = productLinkSlug(product.translations, locale, fallbackLocale) || product.id;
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
              motion={motion}
              // Cards appended by "load more" rise once as they mount, four to a wave.
              arriving={motion && index >= initial.length ? (index - initial.length) % 4 : undefined}
              {...(variant === 'collection'
                ? {
                    sizes: '(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw',
                    priority: priorityFirst && index < 2,
                    eager: index < 4,
                  }
                : {})}
            />
          );
          if (index !== relatedAt || !relatedLabels) return cardNode;
          return (
            <Fragment key={`related-${product.id}`}>
              <RelatedDivider labels={relatedLabels} first={index === 0} />
              {cardNode}
            </Fragment>
          );
        })}
      </div>
      <ListingLoadMore
        shown={pages.products.length}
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
  );
}
