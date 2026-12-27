'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { ShoppingCart, Lock, ChevronLeft, Tag, X, Loader2, Minus, Plus } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useContinueShoppingLink } from '@/hooks/useFocusedStorefront';
import { useCart, type CartLineDesign } from '@/hooks/useCart';
import { useCartDesign } from '@/components/designer/useCartDesign';
import { DesignLineExtras } from '@/components/cart/DesignLineExtras';
import { collapseLine, enter, flowMotionLive, useFlowMotion } from '@/components/cart/FlowMotion';
import { hover, surface } from '@/themes/creative/recipes';
import { formatPrice } from '@/lib/format';
import { TaxLineRows } from '@/components/cart/TaxLineRows';
import { TaxIncludedSummary } from '@/components/cart/TaxIncludedSummary';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { CartFieldValue } from '@/components/cart/CartItem';
import { PersonalizationSummary, type SummaryDisplayLine } from '@/components/cart/PersonalizationSummary';
import { hasPersonalizationGroups } from '@multi-stores/core/personalization/display';
import { RemoveUnavailableHint, UnavailableInMarketNotice } from '@/components/cart/UnavailableInMarket';
import { IfApp } from '@/components/IfApp';
import { BuyerTypeToggle } from '@/components/layout/BuyerTypeToggle';
import { useBuyerType } from '@/hooks/useBuyerType';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { ReverseChargeCartHint } from '@/components/cart/ReverseChargeCartHint';
import { useCodedApiError } from '@/lib/useApiError';
import { CouponAutoApplyNotice } from '@/components/checkout/CouponAutoApplyNotice';
import { couponDiscount } from '@/lib/couponDiscount';
import { CouponChipLabel } from '@/components/cart/CouponTexts';
import { insufficientStockAvailable, lineQuantityCap } from '@/lib/productQuantity';
import { useCartQuote } from '@/hooks/useCartQuote';
import { migrationDropMessageKey } from '@/lib/guestCart';
import { quoteTotalBeforeTax } from '@/lib/cartQuote';
import { cartRequiresShipping } from '@/lib/requiresShipping';
import { availableLines } from '@/lib/cartAvailability';
import { countryName } from '@/lib/marketSwitch';
import { UnavailableRemovedNotice, useCartAvailabilityCheck } from '@/components/cart/UnavailableRemovedNotice';
import { PricesRefreshedNotice } from '@/components/cart/PricesRefreshedNotice';
import { CompleteLineFields } from '@/components/cart/CompleteLineFields';
import { IncompleteLinesHint } from '@/components/cart/IncompleteLinesHint';
import { useCartLineFields } from '@/hooks/useCartLineFields';
import { useCartLineLabels } from '@/hooks/useCartLineLabels';
import { useStorePrimaryLocale } from '@/hooks/useStorePrimaryLocale';
import { useParams } from 'next/navigation';

// ── Skeleton ──────────────────────────────────────────────────────────────────
function CartSkeleton() {
  return (
    <div className="min-h-screen store-page">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <div className="h-7 w-32 bg-gray-200 rounded animate-pulse mb-8" />
        <div className="lg:grid lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-7 space-y-6">
            {[1, 2].map((i) => (
              <div key={i} className="flex gap-4 py-5 border-b border-gray-200">
                <div className="w-20 h-20 bg-gray-100 rounded-lg animate-pulse shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 bg-gray-100 rounded animate-pulse" />
                  <div className="h-3 w-1/4 bg-gray-100 rounded animate-pulse" />
                  <div className="h-8 w-24 bg-gray-100 rounded animate-pulse mt-3" />
                </div>
                <div className="h-4 w-14 bg-gray-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-5 mt-10 lg:mt-0">
            <div className="store-surface store-bd border rounded-xl p-6 space-y-4">
              <div className="h-5 w-36 bg-gray-200 rounded animate-pulse" />
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-4 w-full bg-gray-100 rounded animate-pulse" />
                ))}
              </div>
              <div className="h-12 w-full bg-gray-200 rounded-lg animate-pulse mt-4" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Empty State ───────────────────────────────────────────────────────────────
function CartEmpty() {
  const t = useTranslations();
  const lp = useLocalePath();
  // Continue shopping leads to the external site when the store has one (P3);
  // in a focused storefront to the site page the buyer came from.
  const shoppingLink = useContinueShoppingLink(lp('/products'));
  const motion = useFlowMotion();

  return (
    <div className="min-h-screen store-page flex flex-col items-center justify-center px-4 py-24" {...surface(motion, 'cart', true)}>
      {/* The last lines were dropped because their product is gone. */}
      <UnavailableRemovedNotice className="mb-6 w-full max-w-md" />
      <div
        className="w-20 h-20 rounded-full flex items-center justify-center mb-6"
        style={{ backgroundColor: 'color-mix(in srgb, var(--store-primary, #2563eb) 10%, white)' }}
      >
        <ShoppingCart className="w-9 h-9" style={{ color: 'var(--store-primary, #2563eb)' }} />
      </div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-2" {...enter(motion)}>{t('cart.empty')}</h1>
      <p className="text-gray-500 mb-8 text-center max-w-xs text-sm" {...enter(motion, 1)}>{t('cart.emptyDescription')}</p>
      <Link
        {...shoppingLink}
        {...hover(motion, 'press')}
        className="px-8 py-3 text-sm font-medium rounded-md hover:opacity-90 transition-opacity"
        style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
      >
        {t('cart.continueShopping')}
      </Link>
    </div>
  );
}

// ── Shopify-style Cart Item ───────────────────────────────────────────────────
interface CartItemRowProps {
  item: {
    id: string;
    title?: string;
    name?: string;
    price: number;
    quantity: number;
    imageUrl?: string;
    image?: string;
    variant?: string;
    currency?: string;
    customFields?: Record<string, unknown>;
    customFieldDisplay?: SummaryDisplayLine[];
    personalizationInvalid?: boolean;
    bundleOfferId?: string | null;
    bundleOriginalUnitPrice?: number | null;
    bundleTitle?: string | null;
    bundleLabel?: string | null;
    bundleStickerText?: string | null;
    /** b2b stores: estimated rate of the line (company net view). */
    taxRateBp?: number | null;
    /** Markets app: hidden in the request market — no price, remove only. */
    unavailableInMarket?: boolean;
    /** Designer app (M4.2): the line's design. */
    design?: CartLineDesign;
  };
  onUpdateQuantity: (id: string, qty: number) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onClearBundle: (id: string) => Promise<void>;
  /** Highest quantity this line may take (per-order limit, `lineMaxQty`); null = no limit. */
  maxQuantity?: number | null;
  /** The product's per-order limit, for the "max per order" hint. */
  maxPerOrder?: number;
  /** Set when stock is what bounds the line (`lineQuantityCap`): the hint
   *  then reads "Only N left". */
  stockLeft?: number | null;
  /** QShot hand-off: the "complete your item" form, shown under the row. */
  completion?: ReactNode;
}

function CartItemRow({ item, onUpdateQuantity, onRemove, onClearBundle, maxQuantity = null, maxPerOrder, stockLeft = null, completion = null }: CartItemRowProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { currency } = useCart();
  const display = useDisplayPrice();
  const [updating, setUpdating] = useState(false);
  const motion = useFlowMotion();
  const rowRef = useRef<HTMLDivElement>(null);
  // Set by the first quantity change while motion runs: the new number then fades in.
  const [swap, setSwap] = useState(false);
  // Units the API said are left when it refused a raise.
  const [refusedLeft, setRefusedLeft] = useState<number | null>(null);
  const title = item.title || item.name || t('cart.productFallback');
  // Designer lines: the proof replaces the product image once it exists.
  const designInfo = useCartDesign(item.design, item.id.startsWith('local_'));
  const [proofFailed, setProofFailed] = useState(false);
  const proofImg = item.design && designInfo.proofUrl && !proofFailed ? resolveMediaUrl(designInfo.proofUrl) : '';
  const img = proofImg || resolveMediaUrl(item.imageUrl || item.image);
  // Company view (b2b app) prices the line net; persons see the gross.
  const unitShown = display(item.price, item.taxRateBp, currency).amount;
  const lineTotal = unitShown * item.quantity;
  const hasBundle = Boolean(item.bundleOfferId);
  const originalUnit =
    typeof item.bundleOriginalUnitPrice === 'number'
      ? display(item.bundleOriginalUnitPrice, item.taxRateBp, currency).amount
      : null;
  const originalLineTotal = originalUnit !== null ? originalUnit * item.quantity : null;
  const unavailable = item.unavailableInMarket === true;
  // Per-order limit (B2): the + step stops at the line's share of it.
  const atLimit = typeof maxQuantity === 'number' && item.quantity + 1 > maxQuantity;

  async function changeQty(qty: number) {
    if (qty < 1) return;
    if (flowMotionLive(rowRef.current)) setSwap(true);
    setUpdating(true);
    setRefusedLeft(null);
    try {
      await onUpdateQuantity(item.id, qty);
    } catch (err) {
      // Stock moved since the cart was loaded: say how many are left.
      const left = insufficientStockAvailable(err);
      if (left === null) throw err;
      setRefusedLeft(left);
    } finally {
      setUpdating(false);
    }
  }
  const onlyLeft = refusedLeft ?? (atLimit ? stockLeft : null);

  // With the store motion style the line closes first (0.25 s), then leaves.
  async function remove() {
    const leave = collapseLine(rowRef.current);
    if (!leave) return onRemove(item.id);
    await leave.done;
    // A failed removal opens the line again (it is still in the cart).
    try { await onRemove(item.id); } catch { leave.restore(); }
  }

  return (
    // data-clarity-mask: cart lines can carry personalization (names).
    <div ref={rowRef} data-clarity-mask="True" className={`${completion ? '' : 'flex gap-4 '}py-5 border-b border-gray-200 last:border-b-0 transition-opacity ${updating ? 'opacity-50' : ''}`}>
      {/* A line to complete (QShot hand-off) stacks its form under the row. */}
      <RowContent wrap={Boolean(completion)}>
      {/* Thumbnail */}
      <div className="relative w-20 h-20 shrink-0">
        <div className={`w-full h-full rounded-lg overflow-hidden border border-gray-200 bg-gray-50 ${unavailable ? 'opacity-50 grayscale' : ''}`}>
          {img ? (
            proofImg ? (
              // Design proofs stay a raw <img>: the file may not exist yet and
              // the onError fallback swaps back to the catalog image.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={img}
                alt={title}
                width={80}
                height={80}
                decoding="async"
                className="w-full h-full object-contain bg-white"
                onError={() => setProofFailed(true)}
              />
            ) : (
              <StoreImage
                src={img}
                alt={title}
                width={80}
                height={80}
                sizes="80px"
                unoptimized={isSvgSrc(img)}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full flex items-center justify-center text-gray-300">
              <ShoppingCart className="w-6 h-6" />
            </div>
          )}
        </div>
        {/* Quantity badge */}
        <span className="absolute -top-2 -inset-e-2 w-5 h-5 rounded-full bg-gray-600 text-white text-[10px] font-semibold flex items-center justify-center z-10">
          {item.quantity}
        </span>
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <p className={`text-sm font-medium leading-snug line-clamp-2 ${unavailable ? 'text-gray-400' : 'text-gray-900'}`}>{title}</p>
        {unavailable && <UnavailableInMarketNotice />}
        {item.variant && (
          <p className="text-xs text-gray-500">{item.variant}</p>
        )}
        {hasBundle && (
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
              <Tag className="w-3 h-3" />
              {item.bundleTitle || t('cart.bundleFallback')}
              {item.bundleLabel ? ` · ${item.bundleLabel}` : ''}
            </span>
            {item.bundleStickerText && (
              <span className="inline-flex items-center rounded bg-blue-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {item.bundleStickerText}
              </span>
            )}
            <button
              onClick={() => onClearBundle(item.id)}
              className="text-[10px] text-gray-400 hover:text-red-500 transition-colors underline underline-offset-2"
            >
              {t('cart.removeBundle')}
            </button>
          </div>
        )}
        {hasPersonalizationGroups(item.customFieldDisplay) ? (
          <PersonalizationSummary display={item.customFieldDisplay!} className="flex flex-col gap-0.5 mt-0.5" />
        ) : item.customFieldDisplay && item.customFieldDisplay.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
            {item.customFieldDisplay.map((f) => (
              <span key={f.id} className="text-xs text-gray-400">
                {f.label}: <CartFieldValue value={f.value} display={f.display} />
              </span>
            ))}
          </div>
        ) : item.customFields && Object.keys(item.customFields).length > 0 ? (
          // Legacy items without resolved labels: values only, never raw ids.
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
            {Object.entries(item.customFields).map(([k, v]) => (
              <span key={k} className="text-xs text-gray-400">
                <CartFieldValue value={v} />
              </span>
            ))}
          </div>
        ) : null}

        <DesignLineExtras design={item.design} info={designInfo} unavailable={unavailable} />

        {item.personalizationInvalid && item.design?.invalid !== true && (
          <p className="text-xs text-red-600 mt-0.5">{t('personalization.invalidLine')}</p>
        )}

        {/* Quantity stepper (an unavailable line can only be removed); 44px touch targets (M5 D18) */}
        <div className="flex items-center gap-3 mt-auto pt-2">
          {!unavailable && (
          <div className="flex items-center border border-gray-300 rounded-md overflow-hidden h-11">
            <button
              onClick={() => changeQty(item.quantity - 1)}
              disabled={updating || item.quantity <= 1 || hasBundle}
              {...hover(motion, 'press')}
              className="size-11 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label={t('common.decreaseQuantity')}
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="min-w-9 h-11 px-1 flex items-center justify-center text-sm font-medium text-gray-900 border-x border-gray-300">
              {swap ? <span key={item.quantity} data-cx-swap="">{item.quantity}</span> : item.quantity}
            </span>
            <button
              onClick={() => changeQty(item.quantity + 1)}
              disabled={updating || hasBundle || atLimit}
              {...hover(motion, 'press')}
              className="size-11 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label={t('common.increaseQuantity')}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          )}

          <button
            onClick={remove}
            className={unavailable
              ? 'min-h-11 px-2 text-xs font-medium text-gray-700 hover:text-red-600 transition-colors underline underline-offset-2'
              : 'min-h-11 px-2 text-xs text-gray-400 hover:text-red-500 transition-colors underline underline-offset-2'}
          >
            {t('cart.remove')}
          </button>
        </div>
        {!unavailable && typeof onlyLeft === 'number' ? (
          <p role="status" className="mt-1 text-xs text-gray-500">{t('cart.onlyLeft', { count: onlyLeft })}</p>
        ) : !unavailable && atLimit && typeof maxPerOrder === 'number' && (
          <p className="mt-1 text-xs text-gray-500">{t('cart.maxPerOrder', { max: maxPerOrder })}</p>
        )}
      </div>

      {/* Line price (hidden for a line unavailable in this market) */}
      {!unavailable && (
      <div className="shrink-0 text-end">
        <p className="text-sm font-semibold text-gray-900">{formatPrice(lineTotal, currency, locale)}</p>
        {originalLineTotal !== null && originalLineTotal > lineTotal && (
          <p className="text-xs text-gray-400 line-through tabular-nums">
            {formatPrice(originalLineTotal, currency, locale)}
          </p>
        )}
        {item.quantity > 1 && (
          <p className="text-xs text-gray-400 mt-0.5">{formatPrice(unitShown, currency, locale)} {t('cart.each')}</p>
        )}
      </div>
      )}
      </RowContent>
      {completion}
    </div>
  );
}

/** The row's own content: a flex row of its own when a form follows below. */
function RowContent({ wrap, children }: { wrap: boolean; children: ReactNode }) {
  return wrap ? <div className="flex gap-4">{children}</div> : <>{children}</>;
}

// ── Main Cart Page ─────────────────────────────────────────────────────────────
export default function StoreCartPage() {
  const t = useTranslations();
  const locale = useLocale();
  const lp = useLocalePath();
  const shoppingLink = useContinueShoppingLink(lp('/products'));
  const motion = useFlowMotion();
  const {
    items, loading, subtotal, total, coupon, currency, pricesUpdated, handoffExternal, handoffDropped, migrationDropped, migrationDropError, dismissPricesNotice,
    taxLines, taxPricingMode, taxEstimated, totalWithTax, b2bNet, netItems,
    itemCount, updateQuantity, removeItem, clearBundle, clearCart, applyCoupon, removeCoupon,
    hasUnavailableItems, hasIncompleteItems,
  } = useCart();
  // Reason of the first line that could not be moved (coded API error).
  const codedError = useCodedApiError();
  const display = useDisplayPrice();
  // QShot hand-off: field definitions of lines that still lack values (no
  // request for carts without such a line).
  const storeSlug = (useParams<{ storeSlug?: string }>()?.storeSlug as string | undefined) || undefined;
  const lineFields = useCartLineFields(items, storeSlug, locale);
  // Hand-off lines carry values without labels: resolve them for display.
  const primaryLocale = useStorePrimaryLocale() ?? locale;
  const labelledItems = useCartLineLabels(items, storeSlug, locale, primaryLocale);
  const { isCompany } = useBuyerType();
  const taxExclusive = taxPricingMode === 'EXCLUSIVE';
  // Company view on an INCLUSIVE store (b2b app, M2-DESIGN §4.3 / L4): net
  // subtotal, VAT as regular rows, "Total incl. VAT" = the gross total.
  const companyNet = isCompany && !taxExclusive;

  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  // Lines of deleted / unpublished products are dropped on load.
  useCartAvailabilityCheck();

  // Shared coupon formula (same as drawer / checkout / useCart total).
  const discount = couponDiscount(coupon, items);

  // Real shipping + totals for the market's default destination (POST
  // /orders/quote, the path checkout and Kustom price with). Once known the
  // summary shows the server's figures so the cart equals checkout; until
  // then (or when it fails) the client figures stay and shipping is "at checkout".
  const quoteState = useCartQuote();
  const quote = quoteState.quote;
  const quoteLoading = quoteState.status === 'loading';
  // The applied coupon cannot be used on these items (marketplace
  // provider-cost floor): no discount row, the figures come from a quote
  // without the coupon, and the shopper is offered to remove the code.
  const couponRejected = Boolean(coupon?.code && quoteState.couponRejected);
  const couponFreeShipping = Boolean(coupon?.freeShipping) && !couponRejected;
  // Services / digital products only: no shipping row and no "shipping is
  // added at checkout" note. The quote decides once it is known (a guest
  // line can carry a stale flag); the cart lines until then.
  const needsShipping = cartRequiresShipping(
    availableLines(items),
    quote ? { requires_shipping: quote.requiresShipping } : null,
  );
  const shippingUnknown = needsShipping && quoteState.status === 'unknown' && !couponFreeShipping;
  // Every row of the box comes from one source: the quote once it is known.
  const shownSubtotal = quote ? quote.subtotal : subtotal;
  const shownDiscount = couponRejected ? 0 : quote ? quote.discount : discount;
  const shownTotal = quote ? quote.total : couponRejected ? subtotal : total;
  // The quote is for the default destination, without a postcode: shipping
  // and total are estimates until checkout has the address (gap 11).
  const quotedCountry = quote ? quoteState.countryCode : null;
  const shownTaxLines = quote ? quote.taxLines : taxLines;
  const shownTaxEstimated = quote ? false : taxEstimated;
  // Company view: the quote's net block once there is one, else the cart's.
  const shownB2bNet = quote ? quote.b2b : b2bNet;
  const shownNetItems = quote?.b2b ? quote.b2b.net_items : netItems;
  const quoteShipping = quote
    ? (companyNet && quote.b2b ? quote.b2b.net_shipping : quote.shippingCost)
    : null;

  if (loading) return <CartSkeleton />;
  if (items.length === 0) return <CartEmpty />;

  async function handleApplyCoupon() {
    const code = couponCode.trim();
    if (!code) return;
    setCouponError('');
    setCouponLoading(true);
    try {
      await applyCoupon(code);
      setCouponCode('');
    } catch {
      setCouponError(t('cart.couponInvalid'));
    } finally {
      setCouponLoading(false);
    }
  }

  return (
    <div className="min-h-screen store-page" {...surface(motion, 'cart', true)}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">

        {/* Page title */}
        <h1 className="text-2xl font-semibold text-gray-900 mb-8" {...enter(motion)}>
          {t('cart.title')}
        </h1>

        {/* Coupon captured from a campaign link (M5.1) */}
        <CouponAutoApplyNotice className="mb-6" />
        <UnavailableRemovedNotice className="mb-6" />
        {/* Guest line prices refreshed from the server (owner changed a price). */}
        <PricesRefreshedNotice className="mb-6" />

        {/* Cross-market hand-off: lines re-priced / dropped for this market */}
        {(pricesUpdated || handoffDropped > 0 || migrationDropped > 0) && (
          <div role="status" className="mb-6 px-4 py-3 rounded-lg bg-amber-50 text-amber-800 text-sm flex items-start gap-3">
            <span className="flex-1">
              {pricesUpdated && <span className="block">{handoffExternal ? t('cart.addedFromExternal') : t('cart.pricesUpdatedForMarket', { currency: currency || '' })}</span>}
              {handoffDropped > 0 && <span className="block">{t('cart.linesDroppedForMarket', { count: handoffDropped })}</span>}
              {migrationDropped > 0 && <span className="block">{[t(migrationDropMessageKey(migrationDropError), { count: migrationDropped }), codedError(migrationDropError)].filter(Boolean).join(' ')}</span>}
            </span>
            <button type="button" onClick={dismissPricesNotice} aria-label={t('market.suggest.dismiss')} className="text-xs underline hover:opacity-70">
              {t('market.suggest.dismiss')}
            </button>
          </div>
        )}

        <div className="lg:grid lg:grid-cols-12 lg:gap-12">

          {/* ── Left: Items ─────────────────────────────────── */}
          <div className="lg:col-span-7">
            <div className="divide-y divide-gray-200">
              {labelledItems.map((item) => (
                <CartItemRow
                  key={item.id}
                  item={item}
                  onUpdateQuantity={updateQuantity}
                  onRemove={removeItem}
                  onClearBundle={clearBundle}
                  maxQuantity={lineQuantityCap(item, items).max}
                  maxPerOrder={item.maxPerOrder}
                  stockLeft={lineQuantityCap(item, items).stock}
                  completion={item.personalizationIncomplete ? (
                    <CompleteLineFields
                      item={item}
                      state={lineFields.byLine[item.id]}
                      onRetry={lineFields.retry}
                      storeSlug={storeSlug}
                    />
                  ) : null}
                />
              ))}
            </div>

            {/* Continue shopping */}
            <div className="mt-6 pt-4 flex items-center justify-between">
              <Link
                {...shoppingLink}
                className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 transition-colors"
              >
                {/* Points back along the reading direction (mirrored in RTL). */}
                <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                {t('cart.continueShopping')}
              </Link>

              {/* Clear cart */}
              <button
                onClick={() => clearCart()}
                className="text-xs text-gray-400 hover:text-red-500 transition-colors"
              >
                {t('cart.clearCart')}
              </button>
            </div>
          </div>

          {/* ── Right: Order Summary ─────────────────────────── */}
          <div className="lg:col-span-5 mt-10 lg:mt-0">
            <div className="store-surface store-bd rounded-xl border p-6 lg:sticky lg:top-6">

              <h2 className="text-base font-semibold text-gray-900 mb-4">
                {t('checkout.orderSummary')}
                <span className="ms-2 font-normal text-gray-500 text-sm">
                  ({t('cart.itemCount', { count: itemCount })})
                </span>
              </h2>

              {/* Mini item list (masked in Clarity recordings) */}
              <div className="space-y-3 mb-4" data-clarity-mask="True">
                {labelledItems.map((item) => {
                  const img = resolveMediaUrl(item.imageUrl || item.image);
                  const title = item.title || item.name || t('cart.productFallback');
                  return (
                    <div key={item.id} className="flex items-center gap-3">
                      <div className="relative w-10 h-10 shrink-0">
                        <div className="w-full h-full rounded overflow-hidden border border-gray-200 bg-white">
                          {img ? (
                            <StoreImage src={img} alt={title} width={40} height={40} sizes="40px" unoptimized={isSvgSrc(img)} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full bg-gray-100" />
                          )}
                        </div>
                        <span className="absolute -top-1.5 -inset-e-1.5 w-4 h-4 rounded-full bg-gray-600 text-white text-[9px] font-bold flex items-center justify-center z-10">
                          {item.quantity}
                        </span>
                      </div>
                      <p className={`flex-1 text-xs leading-snug line-clamp-1 ${item.unavailableInMarket ? 'text-gray-400 line-through' : 'text-gray-700'}`}>{title}</p>
                      {!item.unavailableInMarket && (
                      <p className="text-xs font-semibold text-gray-900 shrink-0">
                        {formatPrice(display(item.price, item.taxRateBp, currency).amount * item.quantity, currency, locale)}
                      </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-gray-200 pt-4 space-y-1">

                {/* Coupon input */}
                {coupon?.code && couponRejected ? (
                  <div role="status" data-testid="cart-coupon-rejected" className="bg-gray-50 border border-gray-200 rounded-md px-3 py-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Tag className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span className="text-sm font-medium text-gray-500 line-through">{coupon.code}</span>
                    </div>
                    <p className="text-xs text-gray-600 mt-1">{t('cart.couponNotApplicableToItems', { code: coupon.code })}</p>
                    <button
                      type="button"
                      onClick={() => removeCoupon()}
                      className="min-h-11 -mb-2 text-xs font-medium text-gray-700 hover:text-red-600 underline underline-offset-2 transition-colors"
                    >
                      {t('cart.removeCoupon')}
                    </button>
                  </div>
                ) : coupon?.code ? (
                  <div className="flex items-center justify-between gap-2 bg-green-50 border border-green-200 rounded-md px-3 py-2 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Tag className="w-3.5 h-3.5 text-green-600 shrink-0" />
                      <CouponChipLabel code={coupon.code} translations={coupon.translations} />
                    </div>
                    <button
                      onClick={() => removeCoupon()}
                      className="size-11 -me-3 shrink-0 flex items-center justify-center text-gray-400 hover:text-red-500 transition-colors"
                      aria-label={t('cart.removeCoupon')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2 mb-3">
                    <div className="relative flex-1">
                      <Tag className="absolute inset-s-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                      <input
                        type="text"
                        value={couponCode}
                        onChange={(e) => { setCouponCode(e.target.value); setCouponError(''); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleApplyCoupon(); } }}
                        placeholder={t('cart.couponPlaceholder')}
                        className="w-full ps-9 pe-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
                      />
                    </div>
                    <button
                      onClick={handleApplyCoupon}
                      disabled={couponLoading || !couponCode.trim()}
                      {...hover(motion, 'press')}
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
                {couponError && (
                  <p className="text-xs text-red-500 mb-2">{couponError}</p>
                )}

                {/* Person | Company toggle — b2b app only */}
                <IfApp app="b2b">
                  <div className="mb-3">
                    <BuyerTypeToggle variant="full" />
                  </div>
                </IfApp>

                {/* Totals */}
                <div className="flex justify-between text-sm text-gray-600 py-1">
                  <span>{companyNet ? t('b2b.subtotalExclVat') : t('cart.subtotal')}</span>
                  <span className="font-medium text-gray-900" data-testid="cart-subtotal">{formatPrice(companyNet ? shownNetItems ?? shownSubtotal : shownSubtotal, currency, locale)}</span>
                </div>

                {needsShipping && (
                <div className="flex justify-between text-sm py-1">
                  <span className="text-gray-600">{t('cart.shipping')}</span>
                  {/* Quoted for the default destination; "free" from the quote
                      (threshold or coupon) or, without a quote, from the coupon. */}
                  {quoteLoading ? (
                    <span className="text-gray-500" aria-busy="true" data-testid="cart-shipping">…</span>
                  ) : quoteShipping !== null ? (
                    quoteShipping === 0 ? (
                      <span className="text-green-600 font-medium" data-testid="cart-shipping">{t('checkout.freeShippingLabel')}</span>
                    ) : (
                      <span className="font-medium text-gray-900" data-testid="cart-shipping">{formatPrice(quoteShipping, currency, locale)}</span>
                    )
                  ) : couponFreeShipping ? (
                    <span className="text-green-600 font-medium" data-testid="cart-shipping">{t('checkout.freeShippingLabel')}</span>
                  ) : (
                    <span className="text-gray-500" data-testid="cart-shipping">{t('cart.calculatedAtCheckout')}</span>
                  )}
                </div>
                )}
                {needsShipping && quoteShipping !== null && quotedCountry && (
                  <p className="text-xs text-gray-500 text-end -mt-1 pb-1" data-testid="cart-shipping-estimated">
                    {t('cart.shippingEstimatedFor', { country: countryName(quotedCountry, locale) })}
                  </p>
                )}

                {shownDiscount > 0 && (
                  companyNet ? (
                    // Net subtotal is already post-discount (L4): informational only.
                    <p className="text-xs text-gray-500 py-1">{t('b2b.includesDiscount', { amount: formatPrice(shownDiscount, currency, locale) })}</p>
                  ) : (
                  <div className="flex justify-between text-sm py-1">
                    <span className="text-green-600">{t('cart.discount')}</span>
                    <span className="text-green-600 font-medium" data-testid="cart-discount">-{formatPrice(shownDiscount, currency, locale)}</span>
                  </div>
                  )
                )}

                {companyNet ? (
                  <div className="pt-2 border-t border-gray-200 mt-1 pb-2 space-y-1">
                    {shownB2bNet && (
                      <div className="flex justify-between text-sm py-1">
                        <span className="font-medium text-gray-900">{t('b2b.netTotal')}</span>
                        <span className="font-medium text-gray-900">{formatPrice(shownB2bNet.net_total, currency, locale)}</span>
                      </div>
                    )}
                    {shownTaxLines.length > 0 ? (
                      <TaxLineRows lines={shownTaxLines} currency={currency} variant="row" />
                    ) : (
                      <p className="text-xs text-gray-500">{t('cart.taxAtCheckout')}</p>
                    )}
                    <div className="flex justify-between py-2 border-t border-gray-200">
                      <span className="text-base font-semibold text-gray-900">{t('b2b.totalInclVat')}</span>
                      <span className="text-base font-bold text-gray-900" data-testid="cart-total">{formatPrice(shownTotal, currency, locale)}</span>
                    </div>
                    {quote && (
                      <p className="text-xs text-gray-500" data-testid="cart-total-estimated">{t(needsShipping ? 'cart.finalTotalAtCheckout' : 'cart.finalTotalAtCheckoutNoShipping')}</p>
                    )}
                    {shownTaxLines.length > 0 && shownTaxEstimated && (
                      <p className="text-xs text-gray-500">{t('cart.taxEstimatedNote')}</p>
                    )}
                    {shippingUnknown && (
                      <p className="text-xs text-gray-500">{t('cart.shippingAddedAtCheckout')}</p>
                    )}
                    <ReverseChargeCartHint />
                  </div>
                ) : (
                <>
                <div className="flex justify-between py-3 border-t border-gray-200 mt-1">
                  <span className="text-base font-semibold text-gray-900" data-testid="cart-total-label">{quote ? t('cart.estimatedTotal') : t('cart.total')}</span>
                  {/* EXCLUSIVE quote: before tax here, the grand total (quote.total) below. */}
                  <span className="text-base font-bold text-gray-900" data-testid="cart-total">
                    {formatPrice(quote && taxExclusive ? quoteTotalBeforeTax(quote) : shownTotal, currency, locale)}
                  </span>
                </div>
                {shippingUnknown && (
                  <p className="text-xs text-gray-500 -mt-2 pb-2">{t('cart.shippingAddedAtCheckout')}</p>
                )}
                {quote && (
                  <p className="text-xs text-gray-500 -mt-2 pb-2" data-testid="cart-total-estimated">{t(needsShipping ? 'cart.finalTotalAtCheckout' : 'cart.finalTotalAtCheckoutNoShipping')}</p>
                )}
                {taxExclusive && quote ? (
                  // Quoted: the server's tax lines and grand total, as at checkout.
                  quote.taxLines.length > 0 ? (
                    <div className="-mt-1 pb-2 space-y-1">
                      <TaxLineRows lines={quote.taxLines} currency={currency} variant="row" />
                      <div className="flex justify-between py-2 border-t border-gray-200">
                        <span className="text-sm font-semibold text-gray-900">{t('cart.totalInclTax')}</span>
                        <span className="text-sm font-bold text-gray-900" data-testid="cart-total-incl-tax">{formatPrice(quote.total, currency, locale)}</span>
                      </div>
                    </div>
                  ) : null
                ) : taxExclusive ? (
                  taxLines.length > 0 && totalWithTax !== null ? (
                    // Tax is added on top of the total: itemized lines + grand total.
                    <div className="-mt-1 pb-2 space-y-1">
                      <TaxLineRows lines={taxLines} currency={currency} variant="row" />
                      <div className="flex justify-between py-2 border-t border-gray-200">
                        <span className="text-sm font-semibold text-gray-900">{t('cart.totalInclTax')}</span>
                        <span className="text-sm font-bold text-gray-900">{formatPrice(totalWithTax, currency, locale)}</span>
                      </div>
                      {taxEstimated && (
                        <p className="text-xs text-gray-500">{t('cart.taxEstimatedNote')}</p>
                      )}
                    </div>
                  ) : (
                    // Guest cart: the server estimates tax once an address is known.
                    <p className="text-xs text-gray-500 -mt-2 pb-2">{t('cart.taxAtCheckout')}</p>
                  )
                ) : (
                  // Prices are tax inclusive: informational rows, the total is unchanged.
                  <TaxIncludedSummary lines={shownTaxLines} currency={currency} className="-mt-2 pb-2" />
                )}
                </>
                )}
              </div>

              {/* Checkout button (blocked while lines unavailable in this market
                  remain, or hand-off lines still lack required values) */}
              {hasUnavailableItems || hasIncompleteItems ? (
                <div className="mt-1 space-y-1.5">
                  <button
                    type="button"
                    disabled
                    className="flex items-center justify-center gap-2 w-full py-3.5 text-sm font-semibold rounded-lg opacity-50 cursor-not-allowed"
                    style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
                  >
                    <Lock className="w-4 h-4" />
                    {t('cart.checkout')}
                  </button>
                  {hasUnavailableItems && <RemoveUnavailableHint />}
                  {hasIncompleteItems && <IncompleteLinesHint items={items} />}
                </div>
              ) : (
              <Link
                href={lp('/checkout')}
                {...hover(motion, 'press')}
                className="flex items-center justify-center gap-2 w-full py-3.5 text-sm font-semibold rounded-lg hover:opacity-90 transition-opacity mt-1"
                style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
              >
                <Lock className="w-4 h-4" />
                {t('cart.checkout')}
              </Link>
              )}

              <p className="mt-3 text-xs text-gray-400 text-center flex items-center justify-center gap-1">
                <Lock className="w-3 h-3" />
                {t('cart.secureCheckout')}
              </p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
