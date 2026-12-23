'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { X, ShoppingCart } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useCart } from '@/hooks/useCart';
import { migrationDropMessageKey } from '@/lib/guestCart';
import { IfApp } from '@/components/IfApp';
import { BuyerTypeToggle } from '@/components/layout/BuyerTypeToggle';
import { CartItem } from './CartItem';
import { lineQuantityCap } from '@/lib/productQuantity';
import { CartCouponLine, CartSummary } from './CartSummary';
import { availableLines } from '@/lib/cartAvailability';
import { cartRequiresShipping } from '@/lib/requiresShipping';
import { RemoveUnavailableHint } from './UnavailableInMarket';
import { IncompleteLinesHint } from './IncompleteLinesHint';
import { useCodedApiError } from '@/lib/useApiError';

const subscribeNoop = () => () => {};

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * Store motion style (passed by the header only when the store switched it
   * on): the panel slides over 0.6 s, the backdrop fades, the lines rise in a
   * short cascade and the close takes 0.35 s. Attributes only; the rules live
   * in themes/creative/css/chrome.css.ts. Totals and the checkout button
   * never animate.
   */
  motion?: 'intro' | 'scroll';
}

export function CartDrawer({ isOpen, onClose, motion }: CartDrawerProps) {
  const t = useTranslations();
  // Money in the storefront locale, like the cart page ("275,00 kr").
  const locale = useLocale();
  const lp = useLocalePath();
  const {
    items, itemCount, subtotal, total, coupon, discount, currency,
    taxLines, taxPricingMode, taxEstimated, totalWithTax, b2bNet, netItems,
    updateQuantity, removeItem, pricesUpdated, handoffExternal, handoffDropped, migrationDropped, migrationDropError, dismissPricesNotice,
    hasUnavailableItems, hasIncompleteItems,
  } = useCart();
  // Reason of the first line that could not be moved (coded API error).
  const codedError = useCodedApiError();

  // Portal the drawer to <body> so its `position: fixed` is relative to the
  // viewport, not a transformed/filtered ancestor. The header uses
  // `backdrop-blur` which creates a containing block for fixed descendants —
  // without the portal the drawer would be trapped inside the header box.
  // False on the server and during hydration, true afterwards (no setState in an effect).
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);

  // Close on Escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Prevent body scroll when open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!mounted) return null;

  const openAttr = motion && isOpen ? { 'data-cx-open': '' } : null;

  return createPortal(
    <>
      {/* Backdrop overlay */}
      <div
        className={`fixed inset-0 z-50 bg-black/50 transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden="true"
        {...(motion ? { 'data-cx-backdrop': 'cart' } : null)}
        {...openAttr}
      />

      {/* Drawer panel.
          `store-overlay` marks this as store chrome that lives outside
          `.store-root` (the portal target is <body>), so the layout's
          typography rules reach it. The theme fonts/colours come from the
          `:root` custom properties the layout emits for the same reason. */}
      <div
        data-clarity-mask="True"
        {...(motion ? { 'data-cx-drawer': 'cart' } : null)}
        {...openAttr}
        className={`store-overlay fixed top-0 inset-e-0 z-50 h-full w-full max-w-md shadow-xl transform transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : 'translate-x-full rtl:-translate-x-full'
        }`}
        style={{
          fontFamily: 'var(--theme-font-body)',
          backgroundColor: 'var(--theme-colors-surface, #fff)',
          color: 'var(--theme-colors-text, inherit)',
        }}
      >
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b">
            <h2
              className="text-lg font-semibold"
              style={{ fontFamily: 'var(--theme-font-heading)' }}
            >
              {t('cart.title')} ({itemCount})
            </h2>
            <button
              onClick={onClose}
              className="size-11 -me-2 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors rounded-lg hover:bg-gray-50"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Cart content */}
          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
                style={{ backgroundColor: 'color-mix(in srgb, var(--store-primary, #2563eb) 10%, white)' }}
              >
                <ShoppingCart
                  className="w-7 h-7"
                  style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
                />
              </div>
              <p className="text-gray-500 text-sm mb-6">{t('cart.empty')}</p>
              <button
                onClick={onClose}
                className="px-6 py-2.5 text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
                style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
              >
                {t('cart.continueShopping')}
              </button>
            </div>
          ) : (
            <>
              {/* Cross-market hand-off: lines re-priced / dropped for this market */}
              {(pricesUpdated || handoffDropped > 0 || migrationDropped > 0) && (
                <div role="status" className="mx-6 mb-2 px-3 py-2 rounded-md bg-amber-50 text-amber-800 text-xs flex items-start gap-2">
                  <span className="flex-1">
                    {pricesUpdated && <span className="block">{handoffExternal ? t('cart.addedFromExternal') : t('cart.pricesUpdatedForMarket', { currency: currency || '' })}</span>}
                    {handoffDropped > 0 && <span className="block">{t('cart.linesDroppedForMarket', { count: handoffDropped })}</span>}
                    {migrationDropped > 0 && <span className="block">{[t(migrationDropMessageKey(migrationDropError), { count: migrationDropped }), codedError(migrationDropError)].filter(Boolean).join(' ')}</span>}
                  </span>
                  <button type="button" onClick={dismissPricesNotice} aria-label={t('market.suggest.dismiss')} className="p-0.5 hover:opacity-70">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {/* Items list */}
              <div className="flex-1 overflow-y-auto px-6" {...(motion ? { 'data-cx-rows': '' } : null)}>
                {items.map((item) => {
                  // Per-order limit and stock, whichever is lower.
                  const cap = lineQuantityCap(item, items);
                  return (
                  <CartItem
                    key={item.id}
                    item={{
                      id: item.id,
                      productId: item.productId,
                      title: item.title || item.name || t('cart.productFallback'),
                      price: item.price,
                      quantity: item.quantity,
                      imageUrl: item.imageUrl || item.image,
                      variant: item.variant,
                      customFields: item.customFields,
                      customFieldDisplay: item.customFieldDisplay,
                      currency,
                      taxRateBp: item.taxRateBp,
                      unavailableInMarket: item.unavailableInMarket,
                      personalizationInvalid: item.personalizationInvalid,
                      ...(item.personalizationIncomplete ? { personalizationIncomplete: true } : {}),
                      design: item.design,
                    }}
                    onUpdateQuantity={(id, qty) => updateQuantity(id, qty)}
                    onRemove={(id) => removeItem(id)}
                    locale={locale}
                    maxQuantity={cap.max}
                    maxPerOrder={item.maxPerOrder}
                    stockLeft={cap.stock}
                  />
                  );
                })}
              </div>

              {/* Footer with summary */}
              <div className="border-t px-6 py-4 space-y-4">
                {coupon && <CartCouponLine code={coupon.code} translations={coupon.translations} locale={locale} />}
                {/* Person | Company toggle — b2b app only */}
                <IfApp app="b2b">
                  <BuyerTypeToggle variant="full" />
                </IfApp>
                <CartSummary
                  subtotal={subtotal}
                  // Shared coupon formula (lib/couponDiscount via useCart).
                  discount={coupon ? discount : undefined}
                  total={total}
                  currency={currency}
                  locale={locale}
                  taxLines={taxLines}
                  taxPricingMode={taxPricingMode}
                  taxEstimated={taxEstimated}
                  totalWithTax={totalWithTax}
                  b2bNet={b2bNet}
                  netItems={netItems}
                  requiresShipping={cartRequiresShipping(availableLines(items))}
                  // A free-shipping coupon has no discount row: the shipping
                  // row is where the shopper sees what the code gives.
                  freeShipping={coupon?.freeShipping === true}
                />
                {hasUnavailableItems || hasIncompleteItems ? (
                  // Lines hidden in this market block checkout until removed;
                  // hand-off lines without required values until completed.
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled
                      className="block w-full py-3 text-sm font-semibold text-center rounded-lg opacity-50 cursor-not-allowed"
                      style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
                    >
                      {t('cart.checkout')}
                    </button>
                    {hasUnavailableItems && <RemoveUnavailableHint />}
                    {hasIncompleteItems && <IncompleteLinesHint items={items} cartLink onNavigate={onClose} />}
                  </div>
                ) : (
                <Link
                  href={lp('/checkout')}
                  onClick={onClose}
                  className="block w-full py-3 text-sm font-semibold text-center rounded-lg hover:opacity-90 transition-opacity"
                  style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
                >
                  {t('cart.checkout')}
                </Link>
                )}
                <button
                  onClick={onClose}
                  className="block w-full py-2.5 text-sm font-medium text-gray-500 text-center hover:text-gray-900 transition-colors"
                >
                  {t('cart.continueShopping')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
