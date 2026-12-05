'use client';

// product-buy block: quantity (max stock, bundle minimum and step), the
// add-to-cart button, the active bundle chip, the field / select-options
// hints, the floating added / error toasts and an optional sticky mobile
// CTA, with ProductDetailClient's markup. The add action is the shared
// state's `handleAddToCart`, so it validates and prices exactly like the
// monolith.
//
// Designer products: the inline designer form (with its own quantity and
// CTA) is the product-personalization block's slot; this block then shows
// only the bundle chip and the hints.

import { useStorePathPrefixValue } from '@/hooks/useStorePathPrefix';
import type { CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Loader2, ShoppingCart } from 'lucide-react';
import { QuantitySelector } from '@/components/product/QuantitySelector';
import { useDesignerSession } from '@/components/designer/DesignerSession';
import { useHydrated } from '@/hooks/useHydrated';
import type { ProductPageState } from '@/components/product/state/ProductPageState';
import { StateEarlyShippingLine } from '@/components/product/EarlyShippingLine';
import type { SectionRenderProps } from '../../../../types';
import { AddedLabel, press, useProductMotion } from '@/components/product/productMotion';
import {
  B1Placeholder,
  B1Scope,
  B1_SCOPE_STYLE,
  BundleChip,
  ProductToasts,
  b1LangPrefix,
  isBlockPreview,
  useBlockState,
} from './b1Shared';

type ButtonStyle = 'solid' | 'outline';

/** The monolith's add-to-cart button (pill, store primary colour). */
export function StateAddToCartButton({
  state,
  buttonStyle,
  label,
  className = 'flex-1 min-w-48',
}: {
  state: ProductPageState;
  buttonStyle: ButtonStyle;
  label?: string;
  className?: string;
}) {
  const t = useTranslations();
  const { addedToCart, isAddBlocked, addingToCart, handleAddToCart, simpleSoldOut, isDraftPreview } = state;
  // Until this boundary hydrates (its lazy chunk may still be loading) the
  // server-rendered button has no click handler. React does not replay a
  // tap on a boundary whose chunk has not arrived (verified on prod, M106),
  // so the button is natively disabled while busy, in its normal colours
  // with a spinner: the shopper sees it is not ready yet instead of losing
  // the tap silently, and taps again once it turns active.
  const busy = !useHydrated();
  // Store motion style: press response and the "added" feedback (inert without it).
  const m = useProductMotion();
  const style: CSSProperties | undefined =
    addedToCart || isAddBlocked
      ? undefined
      : buttonStyle === 'outline'
        ? {
            backgroundColor: 'transparent',
            color: 'var(--store-primary, #2563eb)',
            border: '2px solid var(--store-primary, #2563eb)',
          }
        : { backgroundColor: 'var(--store-primary, #2563eb)' };
  return (
    <button
      type="button"
      onClick={handleAddToCart}
      disabled={busy || isAddBlocked || addingToCart}
      aria-busy={busy || addingToCart || undefined}
      data-hydrating={busy ? '' : undefined}
      className={`${className} flex items-center justify-center gap-2.5 py-3.5 rounded-full font-semibold text-sm transition-all duration-300 ${
        addedToCart
          ? 'bg-green-600 text-white scale-[1.02]'
          : isAddBlocked
            ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
            : addingToCart
              ? 'opacity-80'
              : busy
                ? 'opacity-80 cursor-progress'
                : 'hover:opacity-90 hover:shadow-lg active:scale-[0.98]'
      }`}
      style={style}
      data-on-primary={addedToCart || isAddBlocked || buttonStyle === 'outline' ? undefined : ''}
      {...press(m, 'buy')}
    >
      {busy && !isAddBlocked && !addedToCart && !addingToCart ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          {label || t('common.addToCart')}
        </>
      ) : addingToCart ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          {t('product.addingToCart')}
        </>
      ) : addedToCart ? (
        <AddedLabel>
          <Check className="w-4 h-4" />
          {t('cart.itemAdded')}
        </AddedLabel>
      ) : simpleSoldOut && !isDraftPreview ? (
        t('product.outOfStock')
      ) : (
        <>
          <ShoppingCart className="w-4 h-4" />
          {label || t('common.addToCart')}
        </>
      )}
    </button>
  );
}

export function ProductBuyBlock(props: SectionRenderProps) {
  const { settings, content, locale, primaryLocale } = props;
  const pathPrefix = useStorePathPrefixValue();
  const state = useBlockState(props);
  const designer = useDesignerSession();
  if (!state) {
    return <B1Placeholder preview={isBlockPreview(props)} locale={locale} label={{ en: 'Quantity + add to cart', ar: 'الكمية + إضافة للسلة' }} />;
  }
  const buttonStyle: ButtonStyle = settings.button_style === 'outline' ? 'outline' : 'solid';
  const showQuantity = settings.show_quantity !== false;
  const sticky = settings.sticky_on_mobile === true;
  const label = typeof content.button_label === 'string' ? content.button_label : undefined;
  const langPrefix = b1LangPrefix(locale, primaryLocale, pathPrefix);
  const { customFieldError } = state;

  return (
    <>
      <B1Scope className="space-y-4">
        <BundleChip state={state} />
        {!designer && (
          <div className="flex items-center gap-3 flex-wrap">
            {showQuantity && (
              <QuantitySelector
                value={state.quantity}
                onChange={state.handleQuantityChange}
                min={state.quantityMin}
                max={state.maxQuantity}
                step={state.quantityStep}
              />
            )}
            <StateAddToCartButton state={state} buttonStyle={buttonStyle} label={label} />
          </div>
        )}

        {/* Early shipping line (M177): nothing unless the store switch is on. */}
        <StateEarlyShippingLine state={state} />

        {!designer && showQuantity && state.quantityLimitMessage && (
          <p role="status" data-quantity-limit="" className="text-xs text-gray-500">
            {state.quantityLimitMessage}
          </p>
        )}
        {customFieldError && (
          <p className="text-sm text-red-600 font-medium">{customFieldError}</p>
        )}

        {/* Only after a click with options missing (the button stays active). */}
        {state.variantAttemptMessage && (
          <p role="alert" data-variant-hint="" className="text-sm text-red-600 font-medium text-center">
            {state.variantAttemptMessage}
          </p>
        )}
      </B1Scope>

      {/* Sticky mobile CTA (the inline designer's CTA ends its own form). */}
      {sticky && !designer && (
        <div
          className="fixed inset-x-0 z-30 p-3 md:hidden flex"
          data-sticky-cta=""
          style={{
            // Above the cookie banner while it is open (consent-v2 CONTRACT §4.2).
            bottom: 'var(--ms-consent-inset, 0px)',
            backgroundColor: 'var(--theme-colors-background, #fff)',
            borderTop: '1px solid var(--theme-colors-border, #e5e7eb)',
            boxShadow: 'var(--theme-shadow-lg)',
            ...B1_SCOPE_STYLE,
          }}
        >
          <StateAddToCartButton state={state} buttonStyle={buttonStyle} label={label} className="flex-1" />
        </div>
      )}

      <div style={B1_SCOPE_STYLE}>
        <ProductToasts state={state} langPrefix={langPrefix} />
      </div>
    </>
  );
}
