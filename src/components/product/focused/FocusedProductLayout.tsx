'use client';

// Product page of a focused storefront (src/lib/focusedStorefront.ts): the
// page is step 1 of a purchase that started on the store's external site, so
// it reads as a booking step instead of a catalogue page:
//   - intro (collection name, title, short description);
//   - a summary card (image, price with the tax note, seller phone): sticky
//     in the side column on desktop, compact above the form on phones;
//   - one card with everything the buyer fills in (personalization / custom
//     fields in a grid, variant options, upload, quantity) and the primary
//     button;
//   - the long description, specifications and FAQ behind a closed "More
//     information" disclosure.
//
// Presentation only. Every value and action comes from the page's one
// product state (`ProductPageStateProvider`): variants, bundles, the
// personalization evaluator and its server errors, max_per_order, sold-out,
// `?qty`, draft preview, add to cart and its destination are exactly those of
// the regular product page, and the fields are the same components. Products
// this layout does not present (`focusedProductLayoutSupports`) keep the
// regular rendering. The intro, the form card and the disclosure are shared
// with the goods look (FocusedGoodsLayout) through FocusedProductParts.

import { useStorePathPrefixValue } from '@/hooks/useStorePathPrefix';
import { useTranslations } from 'next-intl';
import { useProductPageState } from '@/components/product/state/ProductPageState';
import { responsiveImgProps } from '@/lib/storeMedia';
import { B1_SCOPE_STYLE, ProductToasts, b1LangPrefix } from '@/themes/minimal/sections/product/blocks/b1Shared';
import { ProductPriceBlock } from '@/themes/minimal/sections/product/blocks/ProductPriceBlock.client';
import { surface } from '@/themes/creative/recipes';
import { ProductMotionScope } from '@/components/product/productMotion';
import { ProductReviews } from '@/components/product/reviews/ProductReviews';
import {
  CARD_STYLE,
  Eyebrow,
  FocusedFormCard,
  FocusedIntro,
  FocusedMoreInformation,
  SellerPhoneLine,
  TEXT,
  focusedBlockProps,
  type FocusedProductLayoutProps,
} from './FocusedProductParts';

/**
 * The focused product page. With the store motion style on, the page is one
 * fast surface of the motion engine and its shared product parts (variant
 * chips, quantity, buy button) get their press and feedback motion.
 */
export function FocusedProductLayout(props: FocusedProductLayoutProps) {
  return (
    <ProductMotionScope motion={props.motion}>
      <FocusedProductBody {...props} />
    </ProductMotionScope>
  );
}

function FocusedProductBody({ storeSlug, sellerPhone, motion }: FocusedProductLayoutProps) {
  const t = useTranslations();
  const pathPrefix = useStorePathPrefixValue();
  const state = useProductPageState();
  const { product, locale, primaryLocale, galleryImages } = state;

  const image = galleryImages[0];
  const phone = sellerPhone?.trim();

  return (
    <div className="py-8 md:py-10 lg:py-14" style={{ ...B1_SCOPE_STYLE, color: TEXT }} data-focused-product="" {...surface(motion, 'product', true)}>
      <div className="grid grid-cols-1 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-x-14 lg:gap-y-8 xl:gap-x-20">
        {/* ─── Intro ─── */}
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1" data-focused-intro="">
          <FocusedIntro />
        </div>

        {/* ─── Summary card: side column on desktop, compact on phones ─── */}
        <aside className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" data-focused-summary="">
          <div className="flex overflow-hidden lg:block" style={CARD_STYLE}>
            {image && (
              <div className="relative w-28 shrink-0 sm:w-40 lg:aspect-[16/10] lg:w-full" data-focused-image="">
                {/* eslint-disable-next-line @next/next/no-img-element -- CSS-sized cover image; optimized srcset */}
                <img
                  {...responsiveImgProps(image.url, '(min-width: 1024px) 400px, 160px')}
                  alt={image.alt}
                  fetchPriority="high"
                  decoding="async"
                  className="absolute inset-0 size-full object-cover"
                />
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-4 sm:p-5 lg:gap-3 lg:p-7">
              <Eyebrow>{t('common.price')}</Eyebrow>
              {/* Price chain of the shared state: unit x quantity, compare-at,
                  savings, tax note, coupon banner. */}
              <ProductPriceBlock {...focusedBlockProps(state, storeSlug)} settings={{ show_sku: false }} />
              {phone && (
                <SellerPhoneLine phone={phone} className="mt-1 hidden flex-wrap items-center gap-x-2 gap-y-1 border-t pt-4 text-sm lg:flex" />
              )}
            </div>
          </div>
        </aside>

        {/* ─── Form card + more information ─── */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-2">
          <FocusedFormCard storeSlug={storeSlug} />

          {/* Long description, specifications and FAQ: available, not in the way. */}
          <FocusedMoreInformation storeSlug={storeSlug} />
        </div>
      </div>

      {/* M171: reviews block (store app `reviews`; absent otherwise). */}
      {product.reviews && product.reviews.slot === 'inline' && (
        <ProductReviews reviews={product.reviews} locale={locale} />
      )}

      <ProductToasts state={state} langPrefix={b1LangPrefix(locale, primaryLocale, pathPrefix)} />
    </div>
  );
}
