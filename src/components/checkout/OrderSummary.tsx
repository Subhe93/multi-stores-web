'use client';

import { useState } from 'react';
import { useLocale } from 'next-intl';
import { Loader2, ShoppingBag, Tag, X, Minus, Plus, Trash2 } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { formatPrice } from '@/lib/format';
import type { B2bNetTotals, TaxExemptReason, TaxLine, TaxPricingMode } from '@/lib/tax';
import { summaryUnitAmounts, type ExemptLinePrice } from '@/lib/taxExemption';
import { netFromGross } from '@/lib/b2bPrice';
import { TaxLineRows } from '@/components/cart/TaxLineRows';
import { TaxIncludedSummary } from '@/components/cart/TaxIncludedSummary';
import { UnavailableInMarketNotice } from '@/components/cart/UnavailableInMarket';
import { CartFieldValue } from '@/components/cart/CartItem';
import { PersonalizationSummary, type SummaryDisplayLine } from '@/components/cart/PersonalizationSummary';
import { hasPersonalizationGroups } from '@multi-stores/core/personalization';
import { useBuyerType } from '@/hooks/useBuyerType';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { CouponChipLabel } from '@/components/cart/CouponTexts';
import type { CouponTranslation } from '@/lib/couponTexts';

// ── Order summary (checkout side panel) ──────────────────────────────────────
// Shared by the classic checkout (read-only line items) and the Kustom-first
// checkout, which passes `onUpdateQuantity` / `onRemoveItem` so the customer
// can edit the cart next to the payment iframe without leaving the page.

export interface OrderSummaryItem {
  id: string;
  title?: string;
  name?: string;
  price: number;
  quantity: number;
  imageUrl?: string;
  image?: string;
  variant?: string;
  currency?: string;
  /** Personalization of the line (raw values; display lines preferred). */
  customFields?: Record<string, unknown>;
  customFieldDisplay?: SummaryDisplayLine[];
  bundleOfferId?: string | null;
  bundleOriginalUnitPrice?: number | null;
  bundleTitle?: string | null;
  bundleLabel?: string | null;
  bundleStickerText?: string | null;
  /** b2b stores: estimated rate of the line (`items[].tax_rate_bp`). */
  taxRateBp?: number | null;
  /** Markets app: hidden in the request market — no price, remove only. */
  unavailableInMarket?: boolean;
}

export interface OrderSummaryProps {
  items: OrderSummaryItem[];
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  coupon: { code: string; type: string; discount: number; freeShipping?: boolean; translations?: CouponTranslation[] } | null;
  couponCode: string;
  setCouponCode: (v: string) => void;
  couponLoading: boolean;
  couponError: string;
  onApplyCoupon: () => void;
  onRemoveCoupon: () => void;
  shippingCost: number | null;
  shippingEstimate: { min: number; max: number } | null;
  shippingLoading: boolean;
  shippingError: string;
  /** Kept for callers; the shipping colour follows `shippingCost` / the coupon. */
  effectiveShipping: number;
  /** When set, every line gets quantity +/- and a remove button. */
  onUpdateQuantity?: (itemId: string, quantity: number) => Promise<void> | void;
  onRemoveItem?: (itemId: string) => Promise<void> | void;
  /** Remove handler for lines unavailable in the market when the summary is
   *  otherwise read-only (classic checkout); `onRemoveItem` wins when set. */
  onRemoveUnavailable?: (itemId: string) => Promise<void> | void;
  /** Optional copy under the shipping row (e.g. "calculated in the Kustom checkout"). */
  shippingNote?: string;
  /** Name of the chosen shipping method, shown as "Shipping (Standard shipping)".
   *  Kustom mode passes nothing: the options live inside its iframe. */
  shippingMethodName?: string;
  /** False when no line of the cart needs shipping (services / digital
   *  products): no shipping row, note, estimate or error. Defaults to true. */
  requiresShipping?: boolean;
  /** Itemized tax lines (from POST /orders/quote, the Kustom session or GET /cart). */
  taxLines?: TaxLine[];
  /** Sum of `taxLines`; kept for callers that only have the total. */
  taxTotal?: number;
  /** INCLUSIVE: `total` contains the tax (muted rows under it); EXCLUSIVE: the
   *  rows add up before `total`, which must then already include them. */
  pricingMode?: TaxPricingMode;
  /** The lines are a registration-country estimate (no address yet). */
  taxEstimated?: boolean;
  /** EXCLUSIVE only: no quote yet (country unknown / request in flight). */
  taxPending?: boolean;
  /** b2b app, company view: the `b2b` net block of the quote / session /
   *  cart (null when absent). */
  b2bNet?: B2bNetTotals | null;
  /** b2b app, company view: net item subtotal fallback when `b2bNet` is
   *  absent (client estimate); null falls back to the gross `subtotal`. */
  netItems?: number | null;
  /** b2b app M2.5: the quote / session is tax exempt (reverse charge or a
   *  customer exemption); null = taxed as usual. */
  exemptReason?: TaxExemptReason | null;
  /** Exempt quote line prices per cart line id, shown as-is (never re-netted). */
  exemptPrices?: Record<string, ExemptLinePrice> | null;
  /** Number format locale; defaults to the storefront locale so the summary
   *  reads "275,00 kr" like the cart, never "SEK 275.00". */
  locale?: string;
  t: (key: string) => string;
}

/**
 * Colour of the shipping value: green only for a real "free" (the cost is
 * 0 or the coupon gives free shipping); an unknown cost ("calculated at
 * checkout") or one still loading is neutral grey, never green.
 */
export function shippingValueClass(s: {
  shippingLoading: boolean;
  couponFreeShipping: boolean;
  shippingCost: number | null;
}): string {
  if (s.shippingLoading) return 'text-gray-500';
  if (s.couponFreeShipping || s.shippingCost === 0) return 'font-medium text-green-600';
  if (s.shippingCost === null) return 'text-gray-500';
  return 'font-medium text-gray-900';
}

interface LineControlsProps {
  itemId: string;
  quantity: number;
  onUpdateQuantity: (itemId: string, quantity: number) => Promise<void> | void;
  onRemoveItem: (itemId: string) => Promise<void> | void;
  t: (key: string) => string;
}

// Compact quantity stepper + remove, same look as the cart page's CartItem.
function LineControls({ itemId, quantity, onUpdateQuantity, onRemoveItem, t }: LineControlsProps) {
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void> | void) {
    setBusy(true);
    try { await action(); } finally { setBusy(false); }
  }

  return (
    <div className={`flex items-center justify-between mt-1.5 transition-opacity ${busy ? 'opacity-50' : ''}`}>
      <div className="flex items-center border border-gray-200 rounded-md overflow-hidden bg-white">
        <button
          type="button"
          onClick={() => run(() => onUpdateQuantity(itemId, quantity - 1))}
          disabled={busy || quantity <= 1}
          className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          aria-label={t('common.decreaseQuantity')}
        >
          <Minus className="w-3 h-3" />
        </button>
        <span className="w-7 h-6 flex items-center justify-center text-xs font-medium text-gray-900 border-x border-gray-200 tabular-nums">
          {quantity}
        </span>
        <button
          type="button"
          onClick={() => run(() => onUpdateQuantity(itemId, quantity + 1))}
          disabled={busy}
          className="w-6 h-6 flex items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          aria-label={t('common.increaseQuantity')}
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
      <button
        type="button"
        onClick={() => run(() => onRemoveItem(itemId))}
        disabled={busy}
        className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-30 transition-colors"
        aria-label={t('cart.remove')}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function OrderSummary({
  items, subtotal, discount, total, currency,
  coupon, couponCode, setCouponCode, couponLoading, couponError,
  onApplyCoupon, onRemoveCoupon,
  shippingCost, shippingEstimate, shippingLoading, shippingError,
  onUpdateQuantity, onRemoveItem, onRemoveUnavailable, shippingNote, shippingMethodName,
  requiresShipping = true,
  taxLines = [], pricingMode = 'INCLUSIVE', taxEstimated = false, taxPending = false,
  b2bNet = null, netItems = null,
  exemptReason = null, exemptPrices = null,
  locale: localeProp,
  t,
}: OrderSummaryProps) {
  const intlLocale = useLocale();
  const locale = localeProp ?? intlLocale;
  const fmt = (amount: number) => formatPrice(amount, currency, locale);
  const editable = Boolean(onUpdateQuantity && onRemoveItem);
  const { isCompany, settings: b2bSettings } = useBuyerType();
  const display = useDisplayPrice();
  const exclusive = pricingMode === 'EXCLUSIVE';
  // Company view on an INCLUSIVE store (M2-DESIGN §4.3 / L4): net subtotal and
  // shipping, VAT as regular rows before a "Total incl. VAT" that equals the
  // unchanged gross total. Persons take exactly the previous branches.
  const companyNet = isCompany && !exclusive;
  const shownSubtotal = companyNet ? (b2bNet ? b2bNet.net_items : netItems ?? subtotal) : subtotal;
  // Exempt (M2.5, any buyer): the net block is what is paid (tax 0).
  const shownShipping = (amount: number) => ((companyNet || exemptReason) && b2bNet ? b2bNet.net_shipping : amount);

  return (
    <div className="space-y-4">
      {/* Item list */}
      <div className="space-y-3">
        {items.map((item) => {
          const img = resolveMediaUrl(item.imageUrl || item.image);
          const title = item.title || item.name || t('cart.productFallback');
          // Exempt quotes carry final line prices; only taxed ones are
          // derived for the company view (M2.5 §10 item 9).
          const { unit, original: originalUnit } = summaryUnitAmounts({
            itemId: item.id,
            price: item.price,
            originalPrice: typeof item.bundleOriginalUnitPrice === 'number' ? item.bundleOriginalUnitPrice : null,
            exemptReason,
            exemptPrices,
            pricing: b2bSettings.reverse_charge_pricing,
            display: (amount) => display(amount, item.taxRateBp, currency).amount,
            net: (amount) => (exclusive ? amount : netFromGross(amount, item.taxRateBp, currency)),
          });
          const lineTotal = unit * item.quantity;
          const originalLineTotal =
            originalUnit !== null ? originalUnit * item.quantity : null;
          const unavailable = item.unavailableInMarket === true;
          const removeUnavailable = onRemoveItem ?? onRemoveUnavailable;
          return (
            <div key={item.id} className={`flex gap-3 ${editable ? 'items-start' : 'items-center'}`}>
              <div className="relative w-14 h-14 shrink-0">
                <div className={`w-full h-full rounded-lg overflow-hidden border border-gray-200 bg-white ${unavailable ? 'opacity-50 grayscale' : ''}`}>
                  {img ? (
                    <StoreImage src={img} alt={title} width={56} height={56} sizes="56px" unoptimized={isSvgSrc(img)} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-gray-100 flex items-center justify-center">
                      <ShoppingBag className="w-5 h-5 text-gray-300" />
                    </div>
                  )}
                </div>
                <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-gray-600 text-white text-[10px] font-bold flex items-center justify-center z-10">
                  {item.quantity}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-sm leading-snug line-clamp-2 ${unavailable ? 'text-gray-400' : 'text-gray-800'}`}>{title}</p>
                {unavailable && <UnavailableInMarketNotice className="mt-0.5" />}
                {item.variant && <p className="text-xs text-gray-500">{item.variant}</p>}
                {hasPersonalizationGroups(item.customFieldDisplay) ? (
                  <PersonalizationSummary display={item.customFieldDisplay!} textClassName="text-gray-500" />
                ) : item.customFieldDisplay && item.customFieldDisplay.length > 0 ? (
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                    {item.customFieldDisplay.map((f) => (
                      <span key={f.id} className="text-xs text-gray-500">
                        {f.label}: <CartFieldValue value={f.value} display={f.display} />
                      </span>
                    ))}
                  </div>
                ) : item.customFields && Object.keys(item.customFields).length > 0 ? (
                  // Legacy lines without resolved labels: values only, never raw ids.
                  <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                    {Object.entries(item.customFields).map(([k, v]) => (
                      <span key={k} className="text-xs text-gray-500"><CartFieldValue value={v} /></span>
                    ))}
                  </div>
                ) : null}
                {item.bundleOfferId && (
                  <div className="flex flex-wrap items-center gap-1 mt-0.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                      <Tag className="w-2.5 h-2.5" />
                      {item.bundleTitle || t('cart.bundleFallback')}
                      {item.bundleLabel ? ` · ${item.bundleLabel}` : ''}
                    </span>
                    {item.bundleStickerText && (
                      <span className="inline-flex items-center rounded bg-blue-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {item.bundleStickerText}
                      </span>
                    )}
                  </div>
                )}
                {unavailable ? (
                  removeUnavailable && (
                    <button
                      type="button"
                      onClick={() => removeUnavailable(item.id)}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-gray-700 hover:text-red-600 underline underline-offset-2 transition-colors"
                    >
                      {t('cart.remove')}
                    </button>
                  )
                ) : editable && onUpdateQuantity && onRemoveItem && (
                  <LineControls
                    itemId={item.id}
                    quantity={item.quantity}
                    onUpdateQuantity={onUpdateQuantity}
                    onRemoveItem={onRemoveItem}
                    t={t}
                  />
                )}
              </div>
              {/* No valid price for a line unavailable in this market. */}
              {!unavailable && (
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold text-gray-900">
                  {fmt(lineTotal)}
                </p>
                {originalLineTotal !== null && originalLineTotal > lineTotal && (
                  <p className="text-[10px] text-gray-400 line-through tabular-nums">
                    {fmt(originalLineTotal)}
                  </p>
                )}
              </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="border-t border-gray-200 pt-4 space-y-1">
        {/* Coupon input */}
        {coupon?.code ? (
          <div className="flex items-center justify-between gap-2 bg-green-50 border border-green-200 rounded-md px-3 py-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Tag className="w-3.5 h-3.5 text-green-600 shrink-0" />
              <CouponChipLabel code={coupon.code} translations={coupon.translations} />
            </div>
            <button
              type="button"
              onClick={onRemoveCoupon}
              className="shrink-0 text-gray-400 hover:text-red-500 transition-colors"
              aria-label={t('cart.removeCoupon')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex gap-2 mb-3">
            <div className="relative flex-1">
              <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
              <input
                type="text"
                value={couponCode}
                onChange={(e) => { setCouponCode(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onApplyCoupon(); } }}
                placeholder={t('cart.couponPlaceholder')}
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
              />
            </div>
            <button
              type="button"
              onClick={onApplyCoupon}
              disabled={couponLoading || !couponCode.trim()}
              className={`px-3 py-2 text-sm font-medium rounded-md transition flex items-center gap-1 shrink-0 border ${
                couponCode.trim() ? 'border-transparent hover:opacity-90' : 'border-gray-300 bg-white text-gray-500 cursor-not-allowed'
              }`}
              // Filled in the store colour once a code is typed; before that a
              // neutral outline (the old grey-at-40% looked broken).
              style={couponCode.trim() ? { backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' } : undefined}
            >
              {couponLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t('cart.applyCoupon')}
            </button>
          </div>
        )}
        {couponError && <p className="text-xs text-red-500 mb-2">{couponError}</p>}

        {/* Price rows */}
        <div className="flex justify-between text-sm py-1">
          <span className="text-gray-600">{companyNet ? t('b2b.subtotalExclVat') : t('cart.subtotal')}</span>
          <span className="text-gray-900 font-medium">{fmt(shownSubtotal)}</span>
        </div>
        {requiresShipping && (<>
        <div className="flex justify-between text-sm py-1">
          <span className="text-gray-600">
            {t('cart.shipping')}
            {shippingMethodName ? ` (${shippingMethodName})` : ''}
          </span>
          <span className={shippingValueClass({ shippingLoading, couponFreeShipping: Boolean(coupon?.freeShipping), shippingCost })} data-testid="summary-shipping">
            {shippingLoading ? '...'
              : coupon?.freeShipping ? t('checkout.freeShippingLabel')
              : shippingCost === null ? t('cart.calculatedAtCheckout')
              : shippingCost === 0 ? t('checkout.freeShippingLabel')
              : fmt(shownShipping(shippingCost))}
          </span>
        </div>
        {shippingNote && (
          <p className="text-xs text-gray-500 text-right -mt-1">{shippingNote}</p>
        )}
        {shippingEstimate && !coupon?.freeShipping && shippingCost !== null && shippingCost > 0 && (
          <p className="text-xs text-gray-500 text-right -mt-1">{shippingEstimate.min}–{shippingEstimate.max} {t('checkout.businessDays')}</p>
        )}
        {shippingError && (
          <p className="text-xs text-red-500 mt-1">{shippingError}</p>
        )}
        </>)}
        {discount > 0 && (
          companyNet ? (
            // Net subtotal is already post-discount (L4): informational only.
            <p className="text-xs text-gray-500 py-1">
              {(t as unknown as (key: string, values: Record<string, string>) => string)('b2b.includesDiscount', { amount: fmt(discount) })}
            </p>
          ) : (
          <div className="flex justify-between text-sm py-1">
            <span className="text-green-600">{t('cart.discount')}</span>
            <span className="text-green-600 font-medium">-{fmt(discount)}</span>
          </div>
          )
        )}

        {/* EXCLUSIVE: tax is added on top, so the rows come before the total. */}
        {exclusive && (
          taxLines.length > 0 ? (
            <TaxLineRows lines={taxLines} currency={currency} locale={locale} variant="row" />
          ) : (
            <div className="flex justify-between text-sm py-1">
              <span className="text-gray-600">{t('cart.tax')}</span>
              <span className="text-gray-500">{taxPending ? '...' : t('cart.calculatedAtCheckout')}</span>
            </div>
          )
        )}

        {companyNet ? (
          <>
            {/* Company view, INCLUSIVE store: net total, VAT rows, total incl. VAT.
                Exempt (M2.5): the net total equals the total, so it is skipped. */}
            {b2bNet && !exemptReason && (
              <div className="flex justify-between text-sm py-1 border-t border-gray-100 mt-1">
                <span className="text-gray-900 font-medium">{t('b2b.netTotal')}</span>
                <span className="text-gray-900 font-medium">{fmt(b2bNet.net_total)}</span>
              </div>
            )}
            {taxLines.length > 0 ? (
              <TaxLineRows lines={taxLines} currency={currency} locale={locale} variant="row" />
            ) : (
              <div className="flex justify-between text-sm py-1">
                <span className="text-gray-600">{t('cart.tax')}</span>
                <span className="text-gray-500">{taxPending ? '...' : t('cart.calculatedAtCheckout')}</span>
              </div>
            )}
            <div className="flex justify-between pt-3 border-t border-gray-200 mt-1">
              <span className="text-base font-semibold text-gray-900">{exemptReason ? t('cart.total') : t('b2b.totalInclVat')}</span>
              <span className="text-base font-bold text-gray-900">{fmt(total)}</span>
            </div>
          </>
        ) : (
          <div className="flex justify-between pt-3 border-t border-gray-200 mt-1">
            <span className="text-base font-semibold text-gray-900">{t('cart.total')}</span>
            <span className="text-base font-bold text-gray-900">{fmt(total)}</span>
          </div>
        )}
        {/* INCLUSIVE: informational, prices already contain the tax. */}
        {!exclusive && !companyNet && taxLines.length > 0 && (
          <TaxIncludedSummary lines={taxLines} currency={currency} locale={locale} className="pt-1" />
        )}
        {taxLines.length > 0 && taxEstimated && (
          <p className="text-xs text-gray-500 pt-1">{t('cart.taxEstimatedNote')}</p>
        )}
        {exemptReason === 'REVERSE_CHARGE' && (
          <p className="text-xs text-gray-500 pt-1">{t('b2b.reverseChargeNote')}</p>
        )}
      </div>
    </div>
  );
}
