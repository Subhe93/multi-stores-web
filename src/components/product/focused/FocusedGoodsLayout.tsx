'use client';

// Goods look of the focused product page
// (`checkout_settings.focus_product_layout: 'goods'`): the same purchase step
// as FocusedProductLayout, presented for something the buyer wants to look at
// and have delivered:
//   - the full product gallery (thumbnails, swipe, zoom, video) instead of one
//     image, driven by the shared state, so a picked variant changes it;
//   - title, price and the form card together, beside the gallery on desktop;
//   - delivery (countries, days, cost) for a product that ships;
//   - the description open from the start.
// DOM order is the phone order: gallery, purchase, delivery, information. On
// desktop the gallery and the information share the wide column.
//
// Presentation only, like the booking look: every value and action comes from
// the page's one product state, through the parts both looks share.

import { useTranslations } from 'next-intl';
import { useStorePathPrefixValue } from '@/hooks/useStorePathPrefix';
import { ProductGallery } from '@/components/product/ProductGallery';
import { ProductMotionScope } from '@/components/product/productMotion';
import { ProductReviews } from '@/components/product/reviews/ProductReviews';
import { useProductPageState } from '@/components/product/state/ProductPageState';
import { productRequiresShipping } from '@/lib/requiresShipping';
import { surface } from '@/themes/creative/recipes';
import { B1_SCOPE_STYLE, ProductToasts, b1LangPrefix } from '@/themes/minimal/sections/product/blocks/b1Shared';
import { ProductPriceBlock } from '@/themes/minimal/sections/product/blocks/ProductPriceBlock.client';
import { ProductShippingBlock } from '@/themes/minimal/sections/product/blocks/ProductShippingBlock.client';
import {
  FocusedFormCard,
  FocusedIntro,
  FocusedMoreInformation,
  SellerPhoneLine,
  TEXT,
  focusedBlockProps,
  type FocusedProductLayoutProps,
} from './FocusedProductParts';

// The gallery works left to right (arrows, swipe, counter, arrow keys), so
// its strip must too: `dir="ltr"` on the wrapper keeps the thumbnails in the
// direction the arrows point. In a right-to-left page a short strip sits at
// the reading edge. On desktop the picture is capped by the window height,
// so it and its thumbnails fit the first screen of a laptop.
const GALLERY_CLASS =
  'min-w-0 rtl:[&>div>div:nth-child(2)]:self-end lg:[&>div>div:first-child]:max-h-[max(20rem,calc(100svh-17rem))]';

// The field components are shared with every store, so what this page needs
// from them is set here, on their wrapper.
const FORM_CLASS = [
  'flex flex-col gap-6 p-5 sm:p-7',
  // The empty jump target of the personalization form takes no gap of its own.
  '[&>#personalize:empty]:-mb-6',
  // The purchase column is narrower than the viewport suggests: one field per
  // row on desktop (two between md and lg, where the form is full width).
  'lg:[&_[data-clarity-mask]]:grid-cols-1 lg:[&_[data-clarity-mask]>*]:col-span-1',
  // Controls stand out from the tinted card: page background, a firmer edge.
  // An error keeps its own red edge (it has no gray border class).
  '[&_[data-clarity-mask]_:is(input,select,textarea).w-full]:bg-(--theme-colors-background,#fff)',
  '[&_[data-clarity-mask]_.w-full.border-gray-200]:border-[color-mix(in_srgb,var(--theme-colors-muted,#6b7280)_50%,transparent)]',
  // 16px text on phones: iOS zooms the page into a smaller field.
  'max-md:[&_[data-clarity-mask]_:is(input,select,textarea).w-full]:text-base',
  // Right-to-left: the arrow of a select sits at the end of the line.
  'rtl:[&_select]:pl-10 rtl:[&_select]:pr-4 rtl:[&_select+svg]:left-3 rtl:[&_select+svg]:right-auto',
].join(' ');

// Specification values such as "85.6 x 54 mm" keep their own reading order
// inside a right-to-left page.
const INFO_CLASS = 'rtl:[&_[data-focused-more]_td]:text-right rtl:[&_[data-focused-more]_td]:[unicode-bidi:plaintext]';

/** The goods look of the focused product page; motion as in the booking look. */
export function FocusedGoodsLayout(props: FocusedProductLayoutProps) {
  return (
    <ProductMotionScope motion={props.motion}>
      <FocusedGoodsBody {...props} />
    </ProductMotionScope>
  );
}

function FocusedGoodsBody({ storeSlug, sellerPhone, motion }: FocusedProductLayoutProps) {
  const t = useTranslations();
  const pathPrefix = useStorePathPrefixValue();
  const state = useProductPageState();
  const { product, locale, primaryLocale, galleryImages, galleryMedia, hasVideos, activeGalleryIndex, setActiveGalleryIndex } = state;
  const blockProps = focusedBlockProps(state, storeSlug);

  const hasMedia = galleryMedia.length > 0;
  const hasDelivery = productRequiresShipping(product) && (product.shipping_profile?.zones?.length ?? 0) > 0;
  const phone = sellerPhone?.trim();

  return (
    <div
      // Letter spacing pulls joined scripts apart: none in right-to-left text.
      className="py-5 md:py-8 lg:py-10 rtl:[&_*]:tracking-normal"
      style={{ ...B1_SCOPE_STYLE, color: TEXT }}
      data-focused-product="goods"
      {...surface(motion, 'product', true)}
    >
      {/* The second row takes the spare height, so a long form never opens a
          gap between the gallery and the information under it. */}
      <div className="grid grid-cols-1 gap-y-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:gap-y-10 xl:gap-x-14">
        {hasMedia && (
          <div className={`${GALLERY_CLASS} lg:col-start-1 lg:row-start-1`} dir="ltr" data-focused-gallery="">
            <ProductGallery
              images={galleryImages}
              {...(hasVideos ? { items: galleryMedia, storeSlug } : {})}
              activeIndex={activeGalleryIndex}
              onIndexChange={setActiveGalleryIndex}
              aspect="landscape"
            />
          </div>
        )}

        {/* ─── Purchase: title, price, form ─── */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1" data-focused-purchase="">
          <div className="flex min-w-0 flex-col gap-3" data-focused-intro="">
            <FocusedIntro titleClassName="text-[1.75rem] font-semibold leading-[1.15] tracking-tight wrap-break-word rtl:leading-snug sm:text-[2rem] lg:text-[2.125rem]" />
          </div>
          {/* Price chain of the shared state: unit x quantity, compare-at,
              savings, tax note, coupon banner. */}
          {/* The discount badge keeps its minus sign in front ("-17%"). */}
          <div className="rtl:[&_span.rounded-full]:[direction:ltr]" data-focused-price="">
            <ProductPriceBlock {...blockProps} settings={{ show_sku: false }} />
          </div>
          <FocusedFormCard storeSlug={storeSlug} headingKey="focused.personalise" offersFirst className={FORM_CLASS} />
          {phone && <SellerPhoneLine phone={phone} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" />}
        </div>

        {/* ─── Delivery + information ─── */}
        <div className={`${INFO_CLASS} flex min-w-0 flex-col gap-8 lg:col-start-1 ${hasMedia ? 'lg:row-start-2' : 'lg:row-span-2 lg:row-start-1'}`}>
          {hasDelivery && (
            <section aria-labelledby="focused-delivery-heading" data-focused-delivery="">
              <h2 id="focused-delivery-heading" className="mb-4 text-xl font-semibold leading-tight" style={{ fontFamily: 'var(--theme-font-heading)', color: TEXT }}>
                {t('product.shippingAndDelivery')}
              </h2>
              <ProductShippingBlock {...blockProps} settings={{ show_heading: false, country_names: true }} />
            </section>
          )}
          <FocusedMoreInformation storeSlug={storeSlug} defaultOpen />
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
