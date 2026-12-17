'use client';

// Parts shared by the two looks of the focused product page: the booking step
// (FocusedProductLayout) and the goods page (FocusedGoodsLayout). Price,
// stock, bundles, field checks and add to cart keep one source: both looks
// render the same form card over the same product state. The booking markup is
// frozen by a DOM snapshot, so every option here defaults to it.

import type { CSSProperties, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Phone } from 'lucide-react';
import { RichHtml } from '@/components/common/RichHtml';
import { useProductPageState, type ProductPageState } from '@/components/product/state/ProductPageState';
import { CustomFieldsForm } from '@/components/product/CustomFieldsForm';
import { CustomerUpload } from '@/components/product/CustomerUpload';
import { QuantitySelector } from '@/components/product/QuantitySelector';
import { PersonalizationForm } from '@/components/product/personalization/PersonalizationForm';
import { visibleFieldsAt } from '@/components/product/personalization/model';
import { collectionDisplayName, resolvePrimaryCollectionPath } from '@/lib/collectionPath';
import { BundleChip, StateVariantSelector, hasMainVariantOptions } from '@/themes/minimal/sections/product/blocks/b1Shared';
import { StateAddToCartButton } from '@/themes/minimal/sections/product/blocks/ProductBuyBlock.client';
import { ProductBundlesBlock } from '@/themes/minimal/sections/product/blocks/ProductBundlesBlock.client';
import { ProductPromotionsBlock } from '@/themes/minimal/sections/product/blocks/ProductPromotionsBlock.client';
import { AttributeValue } from '@/themes/minimal/sections/product/blocks/ProductTabsBlock.client';
import type { ProductContext, SectionRenderProps } from '@/themes/types';
import type { MotionProp } from '@/themes/creative/recipes';
import { StateEarlyShippingLine } from '@/components/product/EarlyShippingLine';
import { ProductRatingLine, hasRatingLine } from '@/components/product/reviews/ProductRatingLine';

export interface FocusedProductLayoutProps {
  storeSlug: string;
  /** Phone of the seller of record, shown next to the purchase when known. */
  sellerPhone?: string | null;
  /** Store motion style (the store switch, from the product route). Absent = today's page. */
  motion?: MotionProp;
}

export const CARD_STYLE: CSSProperties = {
  backgroundColor: 'var(--theme-colors-surface, #fff)',
  border: '1px solid var(--theme-colors-border, #e5e7eb)',
  borderRadius: 'var(--theme-radius-md, 1rem)',
};
export const TEXT = 'var(--theme-colors-text, #111827)';
export const MUTED = 'var(--theme-colors-muted, #6b7280)';
const BRAND = 'var(--theme-colors-link, var(--store-primary, #2563eb))';
const PROSE =
  'prose prose-gray prose-sm max-w-none leading-relaxed wrap-break-word [&_img]:h-auto [&_img]:max-w-full [&_table]:block [&_table]:overflow-x-auto [&_iframe]:max-w-full [&_pre]:overflow-x-auto';

/** Small uppercase label with a leading rule (the site's eyebrow). */
export function Eyebrow({ children, rule = false }: { children: ReactNode; rule?: boolean }) {
  return (
    <span className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.18em]" style={{ color: BRAND }}>
      {rule && <span className="h-px w-7 shrink-0" style={{ backgroundColor: 'currentColor' }} aria-hidden="true" />}
      <span className="min-w-0 wrap-break-word">{children}</span>
    </span>
  );
}

/**
 * Props for the section blocks a focused page reuses: they read the shared
 * state and only need to know a product is in context.
 */
export function focusedBlockProps(state: ProductPageState, storeSlug: string): SectionRenderProps {
  return {
    settings: {},
    content: {},
    locale: state.locale,
    primaryLocale: state.primaryLocale,
    storeSlug,
    product: state.product as unknown as ProductContext,
    builderPreview: false,
  };
}

/** Collection name, title, rating, vendor and short description. */
export function FocusedIntro({
  titleClassName = 'text-[2rem] font-semibold leading-[1.1] tracking-tight wrap-break-word md:text-[2.75rem]',
}: {
  titleClassName?: string;
}) {
  const t = useTranslations();
  const { product, locale, translation } = useProductPageState();
  const collectionPath = resolvePrimaryCollectionPath(product);
  const collection = collectionPath[collectionPath.length - 1];
  const collectionName = collection ? collectionDisplayName(collection, locale) : '';

  return (
    <>
      {collectionName && <Eyebrow rule>{collectionName}</Eyebrow>}
      <h1
        className={titleClassName}
        style={{ fontFamily: 'var(--theme-font-heading)', color: TEXT }}
      >
        {translation?.title}
      </h1>
      {/* M171: stars + count, only with approved reviews. */}
      {hasRatingLine(product.reviews) && <ProductRatingLine reviews={product.reviews} className="-mt-1" />}
      {product.vendor?.company_name && (
        <p className="-mt-1 text-sm" style={{ color: MUTED }}>
          {t('product.soldBy', { name: product.vendor.company_name })}
        </p>
      )}
      {/* Short description: HTML sanitized by the API on every write. */}
      {translation?.short_description && (
        <div
          className={`${PROSE} max-w-2xl text-base md:text-[17px]`}
          style={{ color: TEXT }}
          dangerouslySetInnerHTML={{ __html: translation.short_description }}
        />
      )}
    </>
  );
}

/** "Questions? Call us" line with the seller's phone. */
export function SellerPhoneLine({ phone, className }: { phone: string; className: string }) {
  const t = useTranslations();
  return (
    <p className={className} style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)', color: MUTED }} data-focused-phone="">
      <Phone className="size-4 shrink-0" style={{ color: BRAND }} aria-hidden="true" />
      <span>{t('focused.questionsCall')}</span>
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="font-semibold underline-offset-4 hover:underline" style={{ color: TEXT }} dir="ltr">
        {phone}
      </a>
    </p>
  );
}

/**
 * The card with everything the buyer fills in and the primary button:
 * offers, personalization / custom fields, variant options, upload, quantity.
 */
export function FocusedFormCard({
  storeSlug,
  headingKey = 'focused.stepDetails',
  offersFirst = false,
  className = 'flex flex-col gap-6 p-5 sm:p-7 lg:p-8',
}: {
  storeSlug: string;
  /** Heading of the card, shown when the product has fields. */
  headingKey?: 'focused.stepDetails' | 'focused.personalise';
  /** Promotions and pack offers above the heading instead of under it. */
  offersFirst?: boolean;
  className?: string;
}) {
  const t = useTranslations();
  const state = useProductPageState();
  const {
    product,
    locale,
    primaryLocale,
    advanced,
    appSettings,
    personalization,
    quantity,
    quantityMin,
    quantityStep,
    maxQuantity,
    handleQuantityChange,
    quantityLimitMessage,
    customFieldError,
    variantAttemptMessage,
    customerFileUploading,
    customerFileError,
    handleFileSelect,
    handleFileRemove,
  } = state;
  const blockProps = focusedBlockProps(state, storeSlug);

  // What the buyer fills in.
  const legacyFields = !advanced ? personalization.fields : [];
  const advancedBefore = advanced ? visibleFieldsAt(advanced.defs, advanced.result.visibleIds, 'before_variants').length > 0 : false;
  const advancedAfter = advanced ? visibleFieldsAt(advanced.defs, advanced.result.visibleIds, 'after_variants').length > 0 : false;
  const hasFields = legacyFields.length > 0 || advancedBefore || advancedAfter || Boolean(product.allow_customer_upload);
  const hasVariants = hasMainVariantOptions(state);
  const pieceOne = state.pieceOptionKeys.length > 0 ? <StateVariantSelector state={state} pieceOne /> : undefined;
  // The picker only shows when more than one unit can be bought at all (a
  // product limited to one per order, or with one unit left, has nothing to pick).
  // A quantity already above the minimum keeps the picker visible, so the
  // buyer can always lower it (a variant with less stock picked afterwards).
  const showQuantity =
    state.quantity > quantityMin || typeof maxQuantity !== 'number' || maxQuantity >= quantityMin + quantityStep;

  const heading = hasFields && (
    <h2 id="focused-details-heading" className="text-xl font-semibold leading-tight md:text-2xl" style={{ fontFamily: 'var(--theme-font-heading)', color: TEXT }}>
      {t(headingKey)}
    </h2>
  );

  return (
    <section
      className={className}
      style={CARD_STYLE}
      aria-labelledby={hasFields ? 'focused-details-heading' : undefined}
      data-focused-form=""
    >
      {!offersFirst && heading}

      {(product.promotions?.length ?? 0) > 0 && <ProductPromotionsBlock {...blockProps} />}
      {(state.bundles?.length ?? 0) > 0 && <ProductBundlesBlock {...blockProps} />}
      {offersFirst && heading}

      {/* Personalization app: fields placed before the variants. */}
      {advanced && (
        <PersonalizationForm
          model={advanced}
          placement="before_variants"
          showAllErrors={personalization.showAllErrors}
          locale={locale}
          primaryLocale={primaryLocale}
          anchor
        />
      )}

      {hasVariants && (
        <div className="min-w-0">
          <StateVariantSelector state={state} />
        </div>
      )}

      {/* Personalization app form (piece one's option inside its box). */}
      {advanced && (
        <PersonalizationForm
          model={advanced}
          placement="after_variants"
          showAllErrors={personalization.showAllErrors}
          locale={locale}
          primaryLocale={primaryLocale}
          showSummary={appSettings.validation_summary}
          pieceOne={pieceOne}
        />
      )}

      {/* Custom fields: two columns from md up. */}
      {!advanced && legacyFields.length > 0 && (
        <CustomFieldsForm
          fields={legacyFields}
          values={personalization.values}
          onChange={personalization.onChange}
          errors={personalization.errors}
          showAllErrors={personalization.showAllErrors}
          fillable={personalization.fillable}
          onFill={personalization.onFill}
          layout="grid"
        />
      )}

      {product.allow_customer_upload && (
        <CustomerUpload
          onFileSelect={handleFileSelect}
          onRemove={handleFileRemove}
          accept="image/*"
          maxSizeMB={10}
          label={t('product.fileUploads')}
          uploading={customerFileUploading}
          error={customerFileError}
          required
        />
      )}

      <div className="flex flex-col gap-3" data-focused-buy="">
        <BundleChip state={state} />
        {showQuantity && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-semibold" style={{ color: TEXT }}>
              {t('product.quantity')}
            </span>
            <QuantitySelector value={quantity} onChange={handleQuantityChange} min={quantityMin} max={maxQuantity} step={quantityStep} />
          </div>
        )}
        <StateAddToCartButton state={state} buttonStyle="solid" className="min-h-13 w-full" />
        {/* Early shipping line (M177): nothing unless the store switch is on. */}
        <StateEarlyShippingLine state={state} />
        {quantityLimitMessage && (
          <p role="status" data-quantity-limit="" className="text-center text-xs" style={{ color: MUTED }}>
            {quantityLimitMessage}
          </p>
        )}
        {customFieldError && (
          <p role="alert" className="text-center text-sm font-medium text-red-600">
            {customFieldError}
          </p>
        )}
        {/* Only after a click with options missing (the button stays active). */}
        {variantAttemptMessage && (
          <p role="alert" data-variant-hint="" className="text-center text-sm font-medium text-red-600">
            {variantAttemptMessage}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * Long description, specifications and FAQ behind one disclosure; nothing
 * when the product has none of them. Closed unless `defaultOpen`.
 */
export function FocusedMoreInformation({ storeSlug, defaultOpen }: { storeSlug: string; defaultOpen?: boolean }) {
  const t = useTranslations();
  const { product, locale, translation, tabList } = useProductPageState();
  if (tabList.length === 0) return null;
  const attributes = product.attributes ?? [];
  const faqs = product.faqs ?? [];

  return (
    <details className="group" style={CARD_STYLE} data-focused-more="" open={defaultOpen}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-base font-semibold sm:px-7 [&::-webkit-details-marker]:hidden" style={{ color: TEXT }}>
        {t('focused.moreInformation')}
        <ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180" style={{ color: MUTED }} aria-hidden="true" />
      </summary>
      <div className="flex flex-col gap-8 border-t px-5 py-6 sm:px-7" style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)' }}>
        {translation?.description && (
          <RichHtml className={PROSE} style={{ color: TEXT }} html={translation.description} storeSlug={storeSlug} />
        )}

        {attributes.length > 0 && (
          <div>
            <h3 className="mb-3 text-sm font-semibold" style={{ color: TEXT }}>
              {t('product.specifications')}
            </h3>
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)' }}>
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {attributes.map((attr) => (
                    <tr key={attr.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)' }}>
                      <th scope="row" className="w-2/5 px-4 py-3 text-start font-medium" style={{ color: MUTED }}>
                        {attr.template?.translations?.find((at) => at.locale === locale)?.label ||
                          attr.template?.translations?.[0]?.label ||
                          attr.template?.name}
                      </th>
                      <td className="px-4 py-3 font-semibold wrap-break-word" style={{ color: TEXT }}>
                        <AttributeValue attr={attr} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {faqs.length > 0 && (
          <div>
            <h3 className="mb-3 text-sm font-semibold" style={{ color: TEXT }}>
              {t('product.faq')}
            </h3>
            <div className="divide-y overflow-hidden rounded-xl border" style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)' }}>
              {faqs.map((faq, i) => {
                const faqTrans = faq.translations.find((ft) => ft.locale === locale) || faq.translations[0];
                return (
                  <details key={faq.id || i} className="group/faq" style={{ borderColor: 'var(--theme-colors-border, #e5e7eb)' }}>
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden" style={{ color: TEXT }}>
                      {faqTrans?.question}
                      <ChevronDown className="size-4 shrink-0 transition-transform group-open/faq:rotate-180" style={{ color: MUTED }} aria-hidden="true" />
                    </summary>
                    <div className="prose prose-sm max-w-none px-4 pb-4 pt-1 text-sm" style={{ color: TEXT }} dangerouslySetInnerHTML={{ __html: faqTrans?.answer || '' }} />
                  </details>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
