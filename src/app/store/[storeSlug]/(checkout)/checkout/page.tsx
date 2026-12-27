'use client';

import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Elements, useStripe, useElements, PaymentElement } from '@stripe/react-stripe-js';
import type { Stripe, StripeElements, StripeElementsOptions, StripeError } from '@stripe/stripe-js';
import { Lock, Loader2, ShoppingBag, ChevronDown, ChevronUp, ChevronRight, Plus, Check, AlertTriangle } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useAuth, isNotCustomerAccountError, isStoreMismatchError, readStoredAccessToken } from '@/hooks/useAuth';
import { createCheckoutAccount } from '@/lib/checkoutAccount';
import {
  buildGuestOrderBody, canReusePending, checkoutIdentity, paymentPaths, readGuestOrderResponse,
  registerFailureOutcome, rememberGuestAccountExists, rememberGuestOrderToken,
} from '@/lib/guestOrder';
import { useCart } from '@/hooks/useCart';
import { migrationDropMessageKey } from '@/lib/guestCart';
import { useMarket, useMarkets, useMarketPreview, usePreferredCountry } from '@/hooks/useMarket';
import { api, storefront, type ApiError } from '@/lib/api';
import { marketBody, marketQuery } from '@/lib/market';
import { nameStatesDeliveryTime } from '@/lib/shippingDeliveryTime';
import { MarketPreviewCheckoutNotice } from '@/components/layout/MarketPreviewBanner';
import { useApiError, useCodedApiError } from '@/lib/useApiError';
import { getStripe } from '@/lib/stripe';
import { checkoutViewerToken, storefrontViewerHeaders } from '@/lib/storePreview';
import { readEditHintToken } from '@/components/edit-hint/editHintStorage';
import {
  buildStripeBillingDetails,
  confirmErrorOutcome,
  intentStatusOutcome,
  STRIPE_BILLING_FIELDS,
  STRIPE_READY_TIMEOUT_MS,
  pendingAfterRouteChange,
  readCreateIntent,
  readStripeThemeFromDom,
  settleUncertainPayment,
  toStripeLocale,
  toStripeMinorAmount,
  type CreateIntentResponse,
  type ReconcileResponse,
} from '@/lib/stripeElements';
import { formatPrice } from '@/lib/format';
import { normalizeB2bNetTotals, normalizeTaxExemptReason, normalizeTaxLines, normalizeTaxPricingMode, sumTaxLines, type TaxLine } from '@/lib/tax';
import { exemptLinePrices, normalizeQuoteTaxExemption } from '@/lib/taxExemption';
import { clientCouponFigures, couponBelowCostCode, quotedSummaryFigures, shownMethodCost } from '@/lib/cartQuote';
import { navigateRespectingClarity } from '@/components/tracking/clarity';
import { precheckVat, rememberReverseChargeHint, vatComparable, type VatCheckResult } from '@/lib/vatCheck';
import { toKustomCartLines } from '@/hooks/useKustomCheckout';
import { cartRequiresShipping, checkoutShippingVerdict, orderRequiresShipping, shippingQuoteLines } from '@/lib/requiresShipping';
// Typing a postcode or switching methods re-quotes; coalesce bursts of changes.
import { QUOTE_DEBOUNCE_MS } from '@/lib/cartQuote';
import { isLineErrorCode } from '@/lib/checkoutLineErrors';
import { validateEmail, validatePhone } from '@/lib/validators';
import { useBuyerType } from '@/hooks/useBuyerType';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useHandlingDays } from '@/hooks/useHandlingDays';
import { totalDeliveryDays } from '@/lib/deliveryDays';
import { resolvePayButtonLabel } from '@/lib/checkoutSettings';
import { useContinueShoppingLink } from '@/hooks/useFocusedStorefront';
import { CouponAutoApplyNotice } from '@/components/checkout/CouponAutoApplyNotice';
import {
  normalizeOrgNumber,
  normalizeVatNumber,
  orgNumberFormatHint,
  validateCompanyName,
  validateOrgNumber,
  validateVatNumber,
} from '@/lib/b2bValidators';
import { CheckoutLegalLine } from '@/components/checkout/CheckoutLegalLine';
import { TermsCheckbox } from '@/components/checkout/TermsCheckbox';
import { OrderSummary } from '@/components/checkout/OrderSummary';
import { KustomCheckout } from '@/components/checkout/KustomCheckout';
import { useFlowMotion } from '@/components/cart/FlowMotion';
import { hover } from '@/themes/creative/recipes';
import { VatNumberField } from '@/components/checkout/VatNumberField';
import { RemoveUnavailableHint } from '@/components/cart/UnavailableInMarket';
import { UnavailableRemovedNotice, useCartAvailabilityCheck } from '@/components/cart/UnavailableRemovedNotice';
import { PricesRefreshedNotice } from '@/components/cart/PricesRefreshedNotice';
import { readUnavailableError } from '@/lib/cartUnavailable';
import { InvalidPersonalizationHint, hasInvalidPersonalization } from '@/components/cart/InvalidPersonalizationHint';
import { availableLines } from '@/lib/cartAvailability';
import { trackInitiateCheckout, trackingBody } from '@/lib/trackEvents';
import { abCheckoutBody, abTrackCheckoutStarted } from '@/lib/abTesting/exposure';
import {
  checkoutCountryOptions, checkoutPrefillCountry, isMarketScoped, normalizeShippableCountries, restrictToShippable,
  type ShippableCountries,
} from '@/lib/checkoutCountries';
import { useDefaultQuoteCountry } from '@/hooks/useCartQuote';
import { CUSTOMER_CAPTCHA_ON, CustomerCaptcha } from '@/components/auth/CustomerCaptcha';
import {
  buildAvailability, checkoutMode, classicPossible as classicPossibleFor, defaultStorePaymentFlags,
  KUSTOM_REASON_PAYMENT_METHOD_UNAVAILABLE, MARKET_PAYMENT_METHOD_NOT_ALLOWED, storeFlagsAfterRefusal,
  storePaymentFlags,
  type PaymentAvailability, type PaymentConfig, type RefusedClassicMethod, type StorePaymentFlags,
  type StorePaymentPayload,
} from '@/lib/checkoutPayment';

// ── Types ─────────────────────────────────────────────────────────────────────
interface AddressResponse { id: string }
interface OrderResponse { id: string; order_number?: string }
// The unpaid Stripe order of the last attempt, reused when the shopper retries
// without changing anything (no second order for the same cart).
interface PendingStripeOrder {
  signature: string;
  /** Session token of a signed-in order; the order's guest token otherwise. */
  token: string;
  /** Placed through `POST /orders/guest` (no session): paid with the guest routes. */
  guest?: boolean;
  orderId: string;
  /** Null until create-intent succeeded for this order. */
  clientSecret: string | null;
  /** Consecutive payment-route changes seen for this order (loop guard). */
  routeChanges?: number;
}
// Own-key errors from the API that mean "card payments are down for this
// store right now" rather than a problem with the order itself.
const STRIPE_UNAVAILABLE_CODES = new Set(['OWN_KEY_NOT_ACTIVE', 'OWN_KEY_INVALID_OR_REVOKED']);
// Live Stripe.js + Elements of the mounted Payment Element.
interface StripeHandles { stripe: Stripe; elements: StripeElements }

// Lives inside the Elements provider: hands Stripe.js + Elements up to the
// form (which sits outside the provider so a remount after a payment-route
// change keeps everything the shopper typed) and renders the element.
// One list of payment methods with radio buttons and the method logos at the
// end of each row (card, Klarna, PayPal, ... as enabled in the Stripe account),
// on desktop and mobile alike. visibleAccordionItemsCount 0 = never collapse
// methods behind a "More" row.
const STRIPE_LAYOUT = {
  type: 'accordion',
  radios: 'always',
  spacedAccordionItems: false,
  defaultCollapsed: false,
  visibleAccordionItemsCount: 0,
  paymentMethodLogoPosition: 'end',
} as const;

function StripePaymentBridge({
  onBind, onReady, onLoadError,
}: {
  onBind: (handles: StripeHandles | null) => void;
  onReady: () => void;
  onLoadError: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  useEffect(() => {
    onBind(stripe && elements ? { stripe, elements } : null);
    return () => onBind(null);
  }, [stripe, elements, onBind]);
  // Name, email, phone and address come from the checkout form and go with
  // confirmPayment, so the element never asks for them again.
  return (
    <PaymentElement
      options={{ layout: STRIPE_LAYOUT, fields: STRIPE_BILLING_FIELDS }}
      onReady={onReady}
      onLoadError={onLoadError}
    />
  );
}
// One row of the shipping-method radio list, as quoted by POST /shipping/estimate.
interface ShippingMethod {
  id: string;
  name: string;
  type: 'DELIVERY' | 'PICKUP';
  cost: number;
  estimated_days: { min: number; max: number } | null;
  free_shipping: boolean;
  /** Synthesised from a legacy `{ cost, estimated_days }` response that carries
   *  no `methods`; it has no server id, so it is never sent with the order. */
  legacy?: boolean;
}
interface ShippingEstimateResponse {
  available: boolean;
  message?: string;
  methods?: ShippingMethod[];
  /** Present (false) only when none of the products needs shipping. */
  requires_shipping?: boolean;
  cost?: number;
  estimated_days?: { min: number; max: number } | null;
  free_shipping?: boolean;
}
// POST /orders/quote (API-CONTRACT-TAX §3): the order the server would create
// from the cart for this destination — totals + itemized tax. Only the fields
// the summary renders are typed.
interface OrderQuoteResponse {
  subtotal: number;
  shipping_cost: number;
  discount_amount: number;
  /** Grand total; in EXCLUSIVE mode already includes the tax lines. */
  total: number;
  currency?: string;
  tax_lines?: unknown;
  tax_total?: number;
  tax_pricing_mode?: string;
  tax_basis_country?: string | null;
  shipping_method_id?: string | null;
  /** Present (false) only when no line needs shipping (services / digital
   *  products); read through `lib/requiresShipping`. */
  requires_shipping?: boolean;
  /** b2b app, company quote: net figures (M2-DESIGN D3); absent otherwise. */
  b2b?: unknown;
  /** Quoted lines; with an exemption their `unit_price` is what is paid. */
  items?: unknown;
  /** b2b app M2.5: why the quote carries no VAT (null = taxed); absent without the app. */
  tax_exempt_reason?: string | null;
  tax_exemption?: unknown;
}

interface SavedAddress {
  id: string;
  full_name?: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country_code?: string;
  phone?: string;
  is_default?: boolean;
  /** b2b app: company fields saved with the address (M2-DESIGN D8). */
  company_name?: string | null;
  org_number?: string | null;
  buyer_reference?: string | null;
}

const COUNTRIES = [
  { code: 'DE', name: 'Germany' }, { code: 'US', name: 'United States' },
  { code: 'GB', name: 'United Kingdom' }, { code: 'FR', name: 'France' },
  { code: 'TR', name: 'Turkey' }, { code: 'SA', name: 'Saudi Arabia' },
  { code: 'AE', name: 'United Arab Emirates' }, { code: 'SE', name: 'Sweden' },
  { code: 'NL', name: 'Netherlands' }, { code: 'AT', name: 'Austria' },
  { code: 'CH', name: 'Switzerland' }, { code: 'IT', name: 'Italy' },
  { code: 'ES', name: 'Spain' }, { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' }, { code: 'EG', name: 'Egypt' },
  { code: 'JO', name: 'Jordan' }, { code: 'KW', name: 'Kuwait' },
  { code: 'QA', name: 'Qatar' }, { code: 'BH', name: 'Bahrain' },
  { code: 'OM', name: 'Oman' }, { code: 'IQ', name: 'Iraq' },
  { code: 'LB', name: 'Lebanon' },
];

// ── Store slug resolution ─────────────────────────────────────────────────────
// The proxy rewrites every store URL — platform subdomain AND custom CNAME —
// to /store/[storeSlug]/..., so the route param always carries the slug the
// API resolved. Guessing from the hostname (the previous approach) broke
// custom domains: "shop.merchant.com" yielded "shop", getStore 404'd, and on
// an independent store the connected Stripe account was never resolved.

// Build the payment-config endpoint, scoped to the current store when known so
// the API can return the store's connected-account details (independent stores)
// and, for market stores, to the request market (`?market=`, `&preview=1` on a
// market-preview host) so `kustomEnabled` reflects the market currency.
function paymentConfigPath(storeSlug: string, market: ReturnType<typeof useMarket>): string {
  return storeSlug
    ? `/payments/config?store=${encodeURIComponent(storeSlug)}${marketQuery(market, true)}`
    : '/payments/config';
}

// The config read carries the owner preview / edit-hint token (or the
// shopper session) so an owner previewing with a Stripe TEST key gets it
// back with `test_mode`; never cached (the answer depends on the viewer).
function paymentConfigFetchOptions(storeSlug: string): { token?: string; cache: 'no-store' } {
  const token = checkoutViewerToken(storeSlug, {
    editHintToken: readEditHintToken(),
    sessionToken: readStoredAccessToken(),
  });
  return token ? { token, cache: 'no-store' } : { cache: 'no-store' };
}

// The same viewer token as a header on create-intent / confirm, so the API
// picks owner test mode exactly as it did for /payments/config. Read at call
// time (an account created mid-submit is the session from then on).
function paymentViewerHeaders(storeSlug: string): Record<string, string> {
  return storefrontViewerHeaders(checkoutViewerToken(storeSlug, {
    editHintToken: readEditHintToken(),
    sessionToken: readStoredAccessToken(),
  }));
}

// ── Input style helper ────────────────────────────────────────────────────────
const inputCls = (err?: boolean) =>
  `w-full border rounded-md px-3 py-2.5 text-sm text-gray-900 bg-white placeholder-gray-400 transition focus:outline-none focus:ring-2 ${
    err
      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-400'
      : 'border-gray-300 focus:ring-blue-500/20 focus:border-blue-500'
  }`;

// ── Field label ───────────────────────────────────────────────────────────────
function Label({ htmlFor, children, required }: { htmlFor: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-medium text-gray-700 mb-1">
      {children}{required && <span className="text-red-500 ms-0.5">*</span>}
    </label>
  );
}

// ── Section heading ───────────────────────────────────────────────────────────
function SectionHeading({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return (
    <h2 className={`text-base font-semibold text-gray-900 pb-3 border-b border-gray-200 mb-4 ${first ? 'pt-0' : 'pt-6'}`}>
      {children}
    </h2>
  );
}

// ── Checkout Form ─────────────────────────────────────────────────────────────
function CheckoutForm({
  availability, reloadPaymentConfig,
}: {
  availability: PaymentAvailability;
  /**
   * Re-reads /payments/config (route / key changed); resolves when applied.
   * With `refused`, also re-reads the store flags and keeps that method off.
   */
  reloadPaymentConfig: (opts?: { refused?: RefusedClassicMethod }) => Promise<void>;
}) {
  const router = useRouter();
  const t = useTranslations();
  const apiError = useApiError();
  const codedError = useCodedApiError();
  const locale = useLocale();
  const lp = useLocalePath();
  const formSearchParams = useSearchParams();
  const methodUnavailableNotice =
    formSearchParams.get('error') === 'kustom_validation' &&
    formSearchParams.get('reason') === KUSTOM_REASON_PAYMENT_METHOD_UNAVAILABLE;
  // Store motion style: pressed-state feedback of the pay button only (no entrance).
  const motion = useFlowMotion();
  // Stripe.js + Elements of the mounted Payment Element (null until ready).
  const [stripeHandles, setStripeHandles] = useState<StripeHandles | null>(null);
  // Bumped to remount Elements with a fresh Stripe.js after a route change.
  const [stripeEpoch, setStripeEpoch] = useState(0);
  const { token, user, login, register, registerGuest } = useAuth();
  const {
    items, subtotal, total, coupon, discount, currency,
    taxLines: cartTaxLines, taxPricingMode, taxEstimated: cartTaxEstimated,
    b2bNet: cartB2bNet, netItems,
    clearCart, applyCoupon, removeCoupon, syncGuestCartToServer,
    removeItem, hasUnavailableItems, removeUnavailableLines,
  } = useCart();
  // Lines of deleted / unpublished products are dropped on checkout load.
  useCartAvailabilityCheck();
  // Personalization app: a line whose personalization no longer passes the
  // rules blocks checkout like an unavailable line, until it is fixed in the cart.
  const personalizationBlocked = hasInvalidPersonalization(items);

  // M4.0: prefix a personalization message with the product of its line.
  const withProduct = (title: string | undefined, message: string) =>
    title ? t('checkout.lineError', { product: title, message }) : message;
  // The line comes from `line_id` (server cart row) or, for a quote of the
  // local guest lines, from `line_index` (the lines are sent 1:1 from `items`).
  const lineErrorMessage = (err: ApiError, guestLines: boolean) => {
    const line = err.line_id
      ? items.find((i) => i.id === err.line_id)
      : guestLines && typeof err.line_index === 'number'
        ? items[err.line_index]
        : undefined;
    return withProduct(line?.title, apiError(err));
  };
  // b2b app (M2-DESIGN §4.4): company view adds the company section, sends
  // `buyer_type` + `company` with the quote / order and saves the company
  // defaults best-effort. `isCompany` is always false without the app, so
  // every request body below stays identical for other stores.
  const { isCompany, settings: b2bSettings } = useBuyerType();
  // Store checkout settings (M5.1): phone requirement + pay button label.
  // Defaults (today's behaviour) for stores that never set the card.
  const checkoutSettings = useCheckoutSettings();
  // M178: the store's handling days; shown added to each method's days.
  const handlingDays = useHandlingDays();
  // Empty-cart link: the external site (focused storefront: the page the buyer came from).
  const shoppingLink = useContinueShoppingLink(lp('/products'));
  // M2.5: the VAT field validates live and the quote / order carry the
  // number only on stores with reverse charge on (off = M2 bodies).
  const rcEnabled = isCompany && b2bSettings.reverse_charge_enabled;
  const storeSlug = (useParams<{ storeSlug: string }>()?.storeSlug as string) || '';
  // Markets app: the request market (null otherwise). Quote and order bodies
  // then carry `market_key` + the hostname/locale the order was placed on
  // (M1-DESIGN D1); non-market stores send exactly the previous bodies.
  const market = useMarket();
  // Market preview host: every read below carries `preview: true`; the pay
  // button is disabled and the API would refuse the order anyway
  // (MARKET_NOT_LIVE — order creation is LIVE-only and never previews).
  const previewMode = useMarketPreview();
  // Evaluated at submit time: `window` is unavailable during SSR. Deliberately
  // NOT `marketBody()` of lib/market: the order body never carries `preview`.
  const orderMarketBody = () =>
    market ? { market_key: market.key, hostname: window.location.hostname, locale } : {};

  // ── State ──────────────────────────────────────────────────────────────────
  const [form, setForm] = useState({
    email: '', first_name: '', last_name: '',
    line1: '', line2: '', city: '', state: '',
    postal_code: '', country_code: '', phone: '',
    // b2b app: company section (only read when `isCompany`).
    company_name: '', org_number: '', vat_number: '', buyer_reference: '',
  });
  // Markets app: the market's countries (the default market also serves
  // every country no other market claims); the legacy list otherwise.
  const markets = useMarkets();
  // Server order quote (totals + tax lines) for the current destination /
  // method / coupon; null until a country is known or when the request failed,
  // in which case the summary falls back to the client-side figures.
  const [quote, setQuote] = useState<OrderQuoteResponse | null>(null);
  // Services / digital products only (Shopify "Physical product" off): the
  // checkout has no shipping step. No shipping call is made, no method is
  // sent and the form below collects the billing details only. The quote
  // decides once there is one (a guest line can carry a stale flag); the
  // cart lines until then. Every cart that ships behaves exactly as before.
  const purchasableLines = availableLines(items);
  // The quote was asked and failed: the line flags alone are not trusted (a
  // stored guest line can be stale, and the order is still created with
  // shipping), so the shipping step stays and the shipping estimate, which
  // filters by product on the server, settles it for this cart.
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [noShippingEstimateKey, setNoShippingEstimateKey] = useState<string | null>(null);
  const allLinesKey = JSON.stringify(
    purchasableLines.map((i) => [i.customProductId || i.productId || '', i.quantity]),
  );
  const shippingVerdict = checkoutShippingVerdict(quote, {
    quoteFailed,
    estimateSaysNoShipping: noShippingEstimateKey === allLinesKey,
  });
  const needsShipping = cartRequiresShipping(purchasableLines, shippingVerdict);
  // Lines shipping is quoted for: a mixed cart leaves its services out.
  const shippingLines = shippingQuoteLines(purchasableLines, shippingVerdict);
  const shippingLinesKey = JSON.stringify(
    shippingLines.map((i) => [i.customProductId || i.productId || '', i.quantity]),
  );
  // Countries the cart's products can ship to (POST /shipping/countries).
  // `settled` once answered or failed; a failure (or an API without the
  // route) keeps the full list and the shipping quote explains per country.
  // A cart without shipping is settled at once with no restriction.
  const shippableProductsKey = JSON.stringify(
    [...new Set(shippingLines.map((i) => i.customProductId || i.productId).filter(Boolean))].sort(),
  );
  const [shippable, setShippable] = useState<{ key: string; value: ShippableCountries | null } | null>(null);
  useEffect(() => {
    if (!needsShipping) return;
    const productIds = JSON.parse(shippableProductsKey) as string[];
    if (productIds.length === 0) return;
    let cancelled = false;
    api<unknown>('/shipping/countries', {
      method: 'POST',
      body: JSON.stringify({ product_ids: productIds }),
    })
      .then((res) => { if (!cancelled) setShippable({ key: shippableProductsKey, value: normalizeShippableCountries(res) }); })
      .catch(() => { if (!cancelled) setShippable({ key: shippableProductsKey, value: null }); });
    return () => { cancelled = true; };
  }, [shippableProductsKey, needsShipping]);
  const shippableNow = needsShipping && shippable?.key === shippableProductsKey ? shippable.value : null;
  const shippableSettled = !needsShipping || shippable?.key === shippableProductsKey;
  const countryOptions = useMemo(
    () => restrictToShippable(
      checkoutCountryOptions(COUNTRIES, market, markets, locale, form.country_code),
      shippableNow,
      { current: form.country_code, locale, marketScoped: isMarketScoped(market, markets) },
    ),
    [market, markets, locale, form.country_code, shippableNow],
  );
  // Pre-select the country the cart quoted for (store default, or the
  // marketplace shopper's saved address country), so shipping and the total
  // match the cart at once; the shopper can still change it. Waits for the
  // shippable list so a country the cart cannot ship to is not picked.
  const defaultCountry = useDefaultQuoteCountry();
  const countryPrefilledRef = useRef(false);
  // Region picker country (M155): tried first when it is offered (shippable).
  const preferredCountry = usePreferredCountry();
  useEffect(() => {
    if (!defaultCountry.done || !shippableSettled) return;
    const code = checkoutPrefillCountry({
      preferredCountry,
      defaultCountry: defaultCountry.country,
      formCountry: form.country_code,
      alreadyPrefilled: countryPrefilledRef.current,
      options: countryOptions,
    });
    countryPrefilledRef.current = true;
    if (code) setForm((p) => (p.country_code ? p : { ...p, country_code: code }));
  }, [preferredCountry, defaultCountry.done, defaultCountry.country, shippableSettled, form.country_code, countryOptions]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'stripe'>('cod');
  // Availability is resolved by CheckoutRouter before either mode mounts.
  // Kustom is its own mode; here it only drives the "pay with Kustom" link.
  const { cod: codAvailable, stripe: stripeAvailable, kustom: kustomAvailable, storeId } = availability;
  const [stripeReady, setStripeReady] = useState(false);
  const [stripeLoadFailed, setStripeLoadFailed] = useState(false);
  // The element has not reported ready within STRIPE_READY_TIMEOUT_MS.
  const [stripeSlow, setStripeSlow] = useState(false);
  const pendingStripeRef = useRef<PendingStripeOrder | null>(null);
  // The desktop and mobile layouts each have their own payment panel, but Stripe
  // allows only one Payment Element per Elements provider — so we mount it in
  // whichever layout is active for the current viewport.
  const [isDesktop, setIsDesktop] = useState(true);
  const [orderNotes, setOrderNotes] = useState('');
  const [wantAccount, setWantAccount] = useState(false);
  const [accountPassword, setAccountPassword] = useState('');
  // Turnstile for the guest account created at checkout (when switched on).
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // The error concerns a cart line (personalization): the box links to the cart.
  const [errorCartLink, setErrorCartLink] = useState(false);
  // The email already has an account the buyer could not sign in to: the box
  // links to "choose a password" (every store).
  const [errorPasswordLink, setErrorPasswordLink] = useState(false);
  // Email whose "create an account" attempt found an existing account while
  // the captcha token was spent: the next submit goes through as a guest
  // order without trying to register again.
  const guestFallbackEmailRef = useRef<string | null>(null);
  // `loading` only disables the button on the next render, so a fast double
  // click (or Enter + click) can enter handleSubmit twice and place two orders
  // — two charges on the same card. This ref rejects re-entry synchronously.
  const submittingRef = useRef(false);
  // Login panel
  const [showLogin, setShowLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  // Saved addresses (logged-in users)
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  // Mobile summary toggle
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Shipping: the quote lists every method the store offers for the address
  // country; the customer picks one and its cost becomes the shipping line.
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const [selectedShippingMethodId, setSelectedShippingMethodId] = useState<string | null>(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState('');
  // Bumped to force a fresh shipping quote (e.g. after the API rejected the
  // selected method); the quote effect below lists it as a dependency.
  const [requoteTick, setRequoteTick] = useState(0);
  const [quoteLoading, setQuoteLoading] = useState(false);
  // M4.0: a personalization rejection of the quote (`CUSTOM_FIELD_*` /
  // `CUSTOMER_UPLOAD_*`) is shown instead of silently dropping the quote.
  // `guest` = the quote priced the local lines, so `line_index` maps to them.
  const [quoteLineError, setQuoteLineError] = useState<{ err: ApiError; guest: boolean } | null>(null);
  // Marketplace provider-cost floor: the quote refused the applied coupon
  // (ORDER_DISCOUNT_BELOW_PROVIDER_COST); its translated message is shown.
  const [quoteCouponError, setQuoteCouponError] = useState<ApiError | null>(null);
  // Buyer type the current quote was made for: an exemption of the previous
  // buyer type is ignored at once after a toggle (M2.5 L5).
  const [quoteCompany, setQuoteCompany] = useState<boolean | null>(null);
  // b2b app M2.5 (reverse charge): last settled VAT check of the company
  // section, and whether the API refused an expected reverse charge (409),
  // which turns the error box amber and shows the re-quoted total.
  const [vatCheck, setVatCheck] = useState<VatCheckResult | null>(null);
  const [rcNotConfirmed, setRcNotConfirmed] = useState(false);

  const isLoggedIn = Boolean(token);
  // `discount` (useCart) is the shared coupon formula (lib/couponDiscount):
  // targeted lines only for a targeted coupon, fixed amounts capped.
  // Fall back to the first method so a stale selection can never leave the
  // order without a shipping cost.
  // A cart without shipping has no method (a stale list is ignored at once).
  const selectedShippingMethod = needsShipping
    ? shippingMethods.find((m) => m.id === selectedShippingMethodId) ?? shippingMethods[0] ?? null
    : null;
  // Shipping can only block the pay button of a cart that ships.
  const shippingBlocksPay = needsShipping && (Boolean(shippingError) || shippingLoading);
  const shippingCost = selectedShippingMethod ? selectedShippingMethod.cost : null;
  // Pickup has no transit time, so the summary shows no day range for it;
  // neither does a method whose name already states a delivery time.
  const shippingEstimate =
    selectedShippingMethod &&
    selectedShippingMethod.type !== 'PICKUP' &&
    !nameStatesDeliveryTime(selectedShippingMethod.name)
      // The customer's total: the method's days plus the store's handling
      // days when set (M178); the method's own days otherwise.
      ? totalDeliveryDays(selectedShippingMethod.estimated_days, handlingDays)
      : null;
  // The quote refused the applied coupon (provider-cost floor): the order
  // would not grant it, so the summary drops its discount and free shipping
  // and shows the un-discounted total, like the cart page.
  const couponRefused = Boolean(coupon?.code && quoteCouponError);
  const clientCoupon = clientCouponFigures({
    subtotal, total, discount, couponFreeShipping: Boolean(coupon?.freeShipping), refused: couponRefused,
  });
  const clientDiscount = clientCoupon.discount;
  const effectiveShipping = clientCoupon.freeShipping ? 0 : (shippingCost ?? 0);
  const finalTotal = clientCoupon.total + effectiveShipping;
  // The summary's coupon: a refused one keeps its code row (with Remove) but
  // never labels shipping as free.
  const summaryCoupon = couponRefused && coupon ? { ...coupon, freeShipping: false } : coupon;

  // Destination the quotes are made for: the selected saved address, else the form.
  const activeSavedAddress =
    savedAddresses.length > 0 && selectedAddressId && !showNewAddressForm
      ? savedAddresses.find((a) => a.id === selectedAddressId) ?? null
      : null;
  const shippingCountryCode = activeSavedAddress ? activeSavedAddress.country_code || '' : form.country_code;
  const shippingPostcode = (activeSavedAddress ? activeSavedAddress.postal_code : form.postal_code)?.trim() || '';
  // State / province: the order prices tax with the address state, so the
  // quote must see the same region to match it.
  const shippingRegion = (activeSavedAddress ? activeSavedAddress.state : form.state)?.trim() || '';

  // What the summary shows: the server quote once there is one (its `total`
  // already includes tax in EXCLUSIVE mode), else the client-side figures with
  // the cart's registration-country tax estimate (INCLUSIVE only — in
  // EXCLUSIVE mode nothing is added until the server has quoted).
  const displayTotal = quote ? Number(quote.total) : finalTotal;
  // The currency the API charges in (the order's, i.e. the quote's); the
  // cart's until the server has quoted.
  const paymentCurrency = (quote?.currency || currency || 'EUR').toUpperCase();
  // A fully discounted order has nothing to pay: Stripe is never mounted
  // or submitted for it (a PaymentIntent needs a positive amount).
  const nothingToPay = Number.isFinite(displayTotal) && displayTotal <= 0;

  // The publishable key is served by the API (/payments/config): the store
  // owner's own key (OWN_KEY), the platform key + `stripeAccount` for a
  // legacy Connect direct charge, or the platform key alone (marketplace).
  // `stripeEpoch` is a dependency so "Try again" after a failed script load
  // asks for a fresh Stripe.js (a rejected load is not cached).
  const stripePromise = useMemo(
    () => (availability.publishableKey ? getStripe(availability.publishableKey, availability.stripeAccount) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the epoch forces a new promise on retry
    [availability.publishableKey, availability.stripeAccount, stripeEpoch],
  );
  // Theme + locale of the element, read once: `fonts` cannot change after mount.
  const [stripeBaseOptions] = useState<Pick<StripeElementsOptions, 'appearance' | 'fonts' | 'locale'>>(() => {
    const theme = readStripeThemeFromDom();
    return {
      locale: toStripeLocale(locale),
      appearance: theme.appearance,
      ...(theme.fonts.length ? { fonts: theme.fonts } : {}),
    };
  });
  // Deferred-intent Elements (mode + amount, no clientSecret): the element
  // mounts before any order exists and the PaymentIntent is created at
  // submit. Amount / currency follow the quote (the provider applies option
  // changes through elements.update), so Klarna limits and the wallet sheet
  // total match what the API will charge.
  const stripeMinorAmount = toStripeMinorAmount(displayTotal, paymentCurrency);
  const stripeOptions = useMemo<StripeElementsOptions>(() => ({
    mode: 'payment',
    amount: stripeMinorAmount,
    currency: paymentCurrency.toLowerCase(),
    ...stripeBaseOptions,
  }), [stripeMinorAmount, paymentCurrency, stripeBaseOptions]);
  const stripeElementsKey = `${availability.publishableKey ?? ''}|${availability.stripeAccount ?? ''}|${stripeEpoch}`;
  const pricingMode = (quote && normalizeTaxPricingMode(quote.tax_pricing_mode)) || taxPricingMode;
  const taxLines: TaxLine[] = quote
    ? normalizeTaxLines(quote.tax_lines)
    : pricingMode === 'INCLUSIVE' ? cartTaxLines : [];
  const taxEstimated = quote ? false : cartTaxEstimated;
  const taxPending = !quote && quoteLoading;
  // Company view: net block of the quote once there is one, else the cart's.
  const b2bNet = quote ? normalizeB2bNetTotals(quote.b2b) : cartB2bNet;
  // M2.5: exempt quote → its line prices are shown as-is (never re-netted).
  const quoteForBuyer = quote !== null && quoteCompany === isCompany;
  const exemptReason = quote && quoteForBuyer ? normalizeTaxExemptReason(quote.tax_exempt_reason) : null;
  const quoteExemption = quote && quoteForBuyer ? normalizeQuoteTaxExemption(quote.tax_exemption) : null;
  // Once quoted, the subtotal and discount rows come from the same quote as
  // `displayTotal` (exempt or not), so the rows always add up to the total
  // that is charged; the client figures are the fallback until then.
  const { subtotal: summarySubtotal, discount: summaryDiscount } = quotedSummaryFigures(quote, { subtotal, discount: clientDiscount });
  const quoteItems = quote?.items;
  const exemptPrices = useMemo(
    () => (exemptReason ? exemptLinePrices(quoteItems, items) : null),
    [exemptReason, quoteItems, items],
  );
  // Keep the cart's "reverse charge applies at checkout" hint in step.
  // A quote without a destination decides nothing (`why: NO_DESTINATION`).
  const quoteHasExemption = quoteExemption !== null && quoteExemption.why !== 'NO_DESTINATION';
  useEffect(() => {
    if (!rcEnabled || !quoteHasExemption) return;
    rememberReverseChargeHint(storeSlug, exemptReason === 'REVERSE_CHARGE');
  }, [rcEnabled, quoteHasExemption, exemptReason, storeSlug]);

  // Pre-fill email from user profile
  useEffect(() => {
    if (user?.email && !form.email) setForm((p) => ({ ...p, email: user.email }));
  }, [user?.email, form.email]);

  // b2b app: prefill the company section from the selected saved address
  // (its own company fields) and the account defaults (/auth/me customer),
  // never overwriting what the shopper already typed.
  const prefillCompanyName = activeSavedAddress?.company_name || user?.customer?.company_name || '';
  const prefillOrgNumber = activeSavedAddress?.org_number || user?.customer?.org_number || '';
  const prefillVatNumber = user?.customer?.vat_number || '';
  const prefillReference = activeSavedAddress?.buyer_reference || '';
  useEffect(() => {
    if (!isCompany) return;
    setForm((p) => ({
      ...p,
      company_name: p.company_name || prefillCompanyName,
      org_number: p.org_number || prefillOrgNumber,
      vat_number: p.vat_number || prefillVatNumber,
      buyer_reference: p.buyer_reference || prefillReference,
    }));
  }, [isCompany, prefillCompanyName, prefillOrgNumber, prefillVatNumber, prefillReference]);

  // Fetch saved addresses for logged-in users
  useEffect(() => {
    if (!token) return;
    api<SavedAddress[]>('/customers/me/addresses', { token })
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setSavedAddresses(list);
        if (list.length > 0) {
          setSelectedAddressId(list[0]!.id);
          setShowNewAddressForm(false);
        } else {
          setShowNewAddressForm(true);
        }
      })
      .catch(() => { setShowNewAddressForm(true); });
  }, [token]);

  // Quote shipping methods whenever the country (or the cart) changes.
  useEffect(() => {
    const countryCode = shippingCountryCode;
    // No shipping needed: no request, no methods, no error, no spinner.
    if (!countryCode || items.length === 0 || !needsShipping) {
      setShippingMethods([]);
      setShippingError('');
      // An in-flight quote was cancelled by the cleanup; clear its spinner too.
      setShippingLoading(false);
      return;
    }
    // Lines unavailable in the market are not part of the order; neither are
    // lines that need no shipping (`shippingLines`, as [product id, quantity]).
    const purchasable = JSON.parse(shippingLinesKey) as [string, number][];
    const productIds = purchasable.map(([id]) => id).filter(Boolean);
    if (productIds.length === 0) return;

    // Ignore a slow response that lands after the country changed again.
    let cancelled = false;
    setShippingLoading(true);
    setShippingError('');
    api<ShippingEstimateResponse>('/shipping/estimate', {
      method: 'POST',
      body: JSON.stringify({
        product_ids: productIds,
        country_code: countryCode,
        item_count: purchasable.reduce((s, [, quantity]) => s + quantity, 0),
        subtotal,
        locale,
        // Markets app: costs and the free threshold in the market currency
        // (`preview: true` on a market-preview host).
        ...(storeId && market?.key ? { store_id: storeId, ...marketBody(market) } : {}),
      }),
    })
      .then((res) => {
        if (cancelled) return;
        // The API says none of the products ships (the cart lines did not
        // know yet): no methods, never the legacy "Standard shipping" row.
        if (!orderRequiresShipping(res)) {
          setShippingMethods([]);
          setShippingError('');
          // Asked for the whole cart: remembered, so a failed order quote
          // does not keep an empty shipping step on screen.
          if (shippingLinesKey === allLinesKey) setNoShippingEstimateKey(allLinesKey);
          return;
        }
        if (!res.available) {
          setShippingError(res.message || t('checkout.shippingNotAvailable'));
          setShippingMethods([]);
          return;
        }
        // A pre-phase-C API answers with a single cost and no `methods`;
        // present it as one "Standard shipping" row so checkout still works.
        const methods: ShippingMethod[] = Array.isArray(res.methods) && res.methods.length > 0
          ? res.methods.map((m) => ({ ...m, cost: Number(m.cost) }))
          : [{
              id: 'legacy-standard',
              name: t('checkout.standardShipping'),
              type: 'DELIVERY',
              cost: Number(res.cost ?? 0),
              estimated_days: res.estimated_days ?? null,
              free_shipping: Number(res.cost ?? 0) === 0,
              legacy: true,
            }];
        setShippingMethods(methods);
        // Keep the customer's choice across re-quotes while it is still offered;
        // otherwise default to the first (cheapest / preselected) method.
        setSelectedShippingMethodId((prev) =>
          prev && methods.some((m) => m.id === prev) ? prev : methods[0]!.id,
        );
        setShippingError('');
      })
      .catch(() => {
        if (cancelled) return;
        setShippingError(t('checkout.shippingNotAvailable'));
        setShippingMethods([]);
      })
      .finally(() => { if (!cancelled) setShippingLoading(false); });
    return () => { cancelled = true; };
  }, [shippingCountryCode, items.length, subtotal, locale, requoteTick, storeId, market?.key, needsShipping, shippingLinesKey, allLinesKey]);

  // Quote the order (totals + itemized tax) once the destination country is
  // known, and again whenever the postcode, shipping method, coupon, cart or
  // login state changes. Guests send their local lines; a logged-in shopper
  // omits them so the server prices its cart. Debounced, stale responses dropped.
  const isLoggedInForQuote = Boolean(token);
  const quoteLinesKey = JSON.stringify(toKustomCartLines(items));
  const quoteShippingMethodId =
    selectedShippingMethod && !selectedShippingMethod.legacy ? selectedShippingMethod.id : null;
  const quoteCouponCode = coupon?.code ?? null;
  const quoteMarketKey = market?.key;
  const quoteMarketPreview = Boolean(market?.preview);
  // M2.5: the (format-valid) VAT number goes with a company quote on reverse
  // charge stores; each settled VIES check re-quotes so the server's cached
  // verdict is picked up.
  const vatPre = precheckVat(form.vat_number);
  const quoteVatNumber = rcEnabled && vatPre.kind === 'ok' ? vatPre.vatNumber : null;
  const vatCheckSettledKey = rcEnabled && vatCheck ? `${vatCheck.vatNumber}|${vatCheck.countryCode ?? ''}|${vatCheck.state}` : null;
  useEffect(() => {
    if (!storeId || !shippingCountryCode || items.length === 0) {
      setQuote(null);
      setQuoteFailed(false);
      setQuoteLineError(null);
      setQuoteLoading(false);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const timer = setTimeout(() => {
      api<OrderQuoteResponse>('/orders/quote', {
        method: 'POST',
        token: token ?? undefined,
        // Owner viewer token: the API quotes a non-LIVE store for its owner.
        headers: paymentViewerHeaders(storeSlug),
        body: JSON.stringify({
          store_id: storeId,
          ...(quoteMarketKey ? { market_key: quoteMarketKey, ...(quoteMarketPreview ? { preview: true } : {}) } : {}),
          // Guest lines travel as the serialised key so the effect depends on
          // their content, not on the array identity.
          ...(isLoggedInForQuote ? {} : { lines: JSON.parse(quoteLinesKey) }),
          country_code: shippingCountryCode,
          ...(shippingPostcode ? { postcode: shippingPostcode } : {}),
          ...(shippingRegion ? { region: shippingRegion } : {}),
          ...(quoteShippingMethodId ? { shipping_method_id: quoteShippingMethodId } : {}),
          ...(quoteCouponCode ? { coupon_code: quoteCouponCode } : {}),
          locale,
          // b2b app: the company quote carries the `b2b` net block.
          ...(isCompany ? { buyer_type: 'COMPANY' } : {}),
          ...(isCompany && quoteVatNumber ? { vat_number: quoteVatNumber } : {}),
        }),
      })
        .then((res) => { if (!cancelled) { setQuote(res); setQuoteFailed(false); setQuoteCompany(isCompany); setQuoteLineError(null); setQuoteCouponError(null); } })
        .catch((err: unknown) => {
          if (cancelled) return;
          setQuote(null);
          setQuoteFailed(true);
          // A deleted / unpublished product: drop its lines (the cart change
          // re-quotes). Nothing matched locally: say so and link to the cart.
          const gone = readUnavailableError(err);
          if (gone) {
            setQuoteLineError(null);
            void removeUnavailableLines(gone).then((resolved) => {
              if (!resolved) {
                setError(t('checkout.itemsUnavailable'));
                setErrorCartLink(true);
              }
            });
            return;
          }
          // Personalization errors are shown; other failures keep the
          // client-side fallback figures as before.
          setQuoteLineError(isLineErrorCode((err as ApiError | null)?.code)
            ? { err: err as ApiError, guest: !isLoggedInForQuote }
            : null);
          setQuoteCouponError(couponBelowCostCode(err) ? (err as ApiError) : null);
        })
        .finally(() => { if (!cancelled) setQuoteLoading(false); });
    }, QUOTE_DEBOUNCE_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [
    storeId, token, isLoggedInForQuote, quoteLinesKey, items.length,
    shippingCountryCode, shippingPostcode, shippingRegion, quoteShippingMethodId, quoteCouponCode, locale, requoteTick,
    quoteMarketKey, quoteMarketPreview, isCompany, quoteVatNumber, vatCheckSettledKey,
  ]);

  // The Payment Element remounts when the method, the layout or the Stripe
  // account changes; the button waits for the new instance's `ready`.
  useEffect(() => {
    setStripeReady(false);
    setStripeLoadFailed(false);
    setStripeSlow(false);
  }, [paymentMethod, isDesktop, stripeEpoch, availability.publishableKey, availability.stripeAccount]);

  // A Payment Element that is still not ready after the timeout gets the
  // "taking longer than usual" block with a retry (the load can hang).
  const stripeShown = paymentMethod === 'stripe' && stripeAvailable && !nothingToPay;
  useEffect(() => {
    if (!stripeShown || stripeReady || stripeLoadFailed) return;
    const timer = setTimeout(() => setStripeSlow(true), STRIPE_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [stripeShown, stripeReady, stripeLoadFailed, stripeElementsKey, isDesktop]);

  // "Try again": remount Elements with a fresh Stripe.js (same form state).
  const retryStripe = useCallback(() => {
    setStripeHandles(null);
    setStripeEpoch((n) => n + 1);
  }, []);

  // A shown payment error is focused so screen readers and keyboard users
  // land on it (only the visible layout's box is focusable on screen).
  const [errorFocusTick, setErrorFocusTick] = useState(0);
  // Terms-acceptance checkbox (M190): one state for the two layouts' boxes.
  // Never pre-ticked. Off for every store without the setting, where nothing
  // below renders and no order body changes.
  const termsOn = checkoutSettings.terms_checkbox === true;
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsError, setTermsError] = useState(false);
  const [termsFocusTick, setTermsFocusTick] = useState(0);
  useEffect(() => {
    if (!termsFocusTick) return;
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('[data-terms-checkbox]'));
    const box = boxes.find((el) => el.offsetParent !== null) ?? boxes[0];
    if (!box) return;
    box.scrollIntoView?.({ block: 'center' });
    box.focus({ preventScroll: true });
  }, [termsFocusTick]);
  const onTermsChange = (checked: boolean) => {
    setTermsAccepted(checked);
    if (checked) setTermsError(false);
  };
  useEffect(() => {
    if (!errorFocusTick) return;
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('[data-checkout-error]'));
    boxes.find((el) => el.offsetParent !== null)?.focus();
  }, [errorFocusTick]);

  // Track viewport so only the active layout mounts the Payment Element.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Keep the selected method valid: COD is the initial default but may be
  // disabled for this store, in which case card is selected instead.
  useEffect(() => {
    const available = { cod: codAvailable, stripe: stripeAvailable } as const;
    if (available[paymentMethod]) return;
    const fallback = (['cod', 'stripe'] as const).find((m) => available[m]);
    if (fallback) setPaymentMethod(fallback);
  }, [codAvailable, stripeAvailable, paymentMethod]);

  // Kustom is handled by its own checkout mode, so the classic form only
  // counts COD and card.
  const noPaymentMethods = !codAvailable && !stripeAvailable;
  // Card is the only method of this form: show Stripe's own method list
  // directly, without the "Card, wallets and more" choice wrapped around it.
  const stripeOnly = stripeAvailable && !codAvailable;

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      const { name, value } = e.target;
      setForm((p) => ({ ...p, [name]: value }));
      if (fieldErrors[name]) setFieldErrors((p) => { const n = { ...p }; delete n[name]; return n; });
    },
    [fieldErrors],
  );

  const usingSavedAddress = isLoggedIn && selectedAddressId && !showNewAddressForm;

  function validate(): boolean {
    const errs: Record<string, string> = {};
    const emailErr = validateEmail(form.email);
    if (emailErr) errs.email = t(emailErr);

    if (!usingSavedAddress) {
      if (!form.first_name.trim()) errs.first_name = t('checkout.errors.nameRequired');
      if (!form.last_name.trim()) errs.last_name = t('checkout.errors.nameRequired');
      if (!form.line1.trim()) errs.line1 = t('checkout.errors.addressRequired');
      if (!form.city.trim()) errs.city = t('checkout.errors.cityRequired');
      if (!form.postal_code.trim()) errs.postal_code = t('checkout.errors.postalCodeRequired');
      if (!form.country_code) errs.country_code = t('checkout.errors.countryRequired');
      // Phone is optional unless the store requires it (M5.1 checkout settings).
      const phoneErr = validatePhone(form.phone);
      if (phoneErr) errs.phone = t(phoneErr);
      else if (checkoutSettings.phone_required && !form.phone.trim()) errs.phone = t('checkout.errors.phoneRequired');
    }

    if (isCompany) {
      // Mirror of the API's B2B_* rules (M2-DESIGN D7); the API stays authoritative.
      const nameErr = validateCompanyName(form.company_name);
      if (nameErr) errs.company_name = t(nameErr);
      const orgErr = validateOrgNumber(shippingCountryCode, form.org_number, b2bSettings.org_number_countries);
      if (orgErr) errs.org_number = orgErr.format ? t(orgErr.key, { format: orgErr.format }) : t(orgErr.key);
      const vatErr = validateVatNumber(form.vat_number, b2bSettings.require_vat_number);
      if (vatErr) errs.vat_number = t(vatErr);
    }

    if (wantAccount && !isLoggedIn && accountPassword.length < 8) {
      errs.password = t('checkout.errors.fieldRequired');
    }
    if (CUSTOMER_CAPTCHA_ON && !isLoggedIn && !captchaToken) {
      errs.captcha = t('auth.captchaRequired');
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  // b2b app: company payload for the order (source of truth for the order
  // snapshot, D8) and the pieces saved best-effort on the address / customer.
  function companyPayload() {
    const vat = normalizeVatNumber(form.vat_number);
    return {
      company_name: form.company_name.trim(),
      org_number: normalizeOrgNumber(shippingCountryCode, form.org_number, b2bSettings.org_number_countries),
      ...(vat ? { vat_number: vat } : {}),
      ...(form.buyer_reference.trim() ? { buyer_reference: form.buyer_reference.trim() } : {}),
    };
  }
  // M2.5 (D8): when the shown quote removed VAT by reverse charge for this
  // very number, ask the API to refuse (409) rather than silently charge VAT.
  const b2bBody = () => {
    if (!isCompany) return {};
    const company = companyPayload();
    const expectReverseCharge =
      rcEnabled &&
      exemptReason === 'REVERSE_CHARGE' &&
      Boolean(company.vat_number) &&
      vatComparable(quoteExemption?.vat_number) === vatComparable(company.vat_number);
    return {
      buyer_type: 'COMPANY',
      company,
      ...(expectReverseCharge ? { expect_reverse_charge: true } : {}),
    };
  };

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      await login(loginEmail, loginPassword);
      setShowLogin(false);
    } catch (err: unknown) {
      // Dashboard accounts and other stores' customers get a dedicated
      // message; wrong-password and other failures keep the API error path.
      // login() sends this store's context, so only this store's account matches.
      if (isNotCustomerAccountError(err)) {
        setLoginError(t('auth.dashboardAccountNotAllowed'));
      } else if (isStoreMismatchError(err)) {
        setLoginError(t('auth.wrongStoreAccount'));
      } else {
        setLoginError(apiError(err));
      }
    } finally {
      setLoginLoading(false);
    }
  }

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

  // Card and validation errors come localized from Stripe (Elements locale);
  // anything else gets the generic payment message.
  function stripeErrorMessage(err: StripeError): string {
    if ((err.type === 'card_error' || err.type === 'validation_error') && err.message) return err.message;
    return t('checkout.paymentFailed');
  }

  // The store's Stripe account changed since the page loaded (own key
  // activated / revoked): reload the config, remount Elements with the new
  // key / account and keep the same unpaid order for the retry (its intent
  // is re-requested on the new route). A second consecutive change for the
  // same order drops it, so the next submit creates a fresh order.
  async function handlePaymentRouteChanged() {
    pendingStripeRef.current = pendingAfterRouteChange(pendingStripeRef.current);
    try { await reloadPaymentConfig(); } catch { /* the remount retries with the current config */ }
    setStripeHandles(null);
    setStripeEpoch((n) => n + 1);
    setError(t('checkout.paymentSettingsChanged'));
    setErrorFocusTick((n) => n + 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    // Defense in depth — the server rejects COD for stores that disabled it.
    if (noPaymentMethods || (paymentMethod === 'cod' && !codAvailable)) return;
    // Lines unavailable in this market must be removed first (the button is
    // disabled too; this guards an Enter-key submit).
    if (hasUnavailableItems || personalizationBlocked) return;
    // The server ties the order to this store (commission model, payout
    // routing, catalogue check), so don't submit before it has resolved.
    if (!storeId) {
      setError(t('checkout.storeNotReady'));
      return;
    }
    // Stripe: the charged amount comes from the order, so never submit while
    // the quote (the total shown on the button) is being refreshed, and
    // never for an order with nothing to pay.
    if (paymentMethod === 'stripe' && (quoteLoading || nothingToPay)) return;
    // No payment without the terms (the API refuses the order as well). The
    // button stays enabled so the reason is shown next to the box; the form
    // errors are reported in the same pass.
    const termsMissing = termsOn && !termsAccepted;
    const formValid = validate();
    if (termsMissing) {
      setTermsError(true);
      if (formValid) setTermsFocusTick((n) => n + 1);
    }
    if (!formValid || termsMissing) return;
    setError('');
    setErrorCartLink(false);
    setErrorPasswordLink(false);
    setRcNotConfirmed(false);
    submittingRef.current = true;
    setLoading(true);

    let activeToken = token;
    // This submit goes through `POST /orders/guest` (no session, no account).
    let placeGuestOrder = false;
    // The typed email already has an account the shopper could not sign in to.
    let accountExists = false;
    // Set once a guest order call was made: its line errors carry `line_index`.
    let guestAttempt = false;
    const fullName = `${form.first_name} ${form.last_name}`.trim();
    // Billing details for the Payment Element: the selected saved address,
    // else what was typed. The billing address is the order address.
    const billingAddress = usingSavedAddress ? activeSavedAddress : null;
    const billingDetails = buildStripeBillingDetails(billingAddress
      ? {
          name: billingAddress.full_name || fullName, email: form.email, phone: billingAddress.phone || form.phone,
          line1: billingAddress.line1, line2: billingAddress.line2, city: billingAddress.city,
          state: billingAddress.state, postal_code: billingAddress.postal_code, country: billingAddress.country_code,
        }
      : {
          name: fullName, email: form.email, phone: form.phone,
          line1: form.line1, line2: form.line2, city: form.city,
          state: form.state, postal_code: form.postal_code, country: form.country_code,
        });
    // The server re-quotes for the address country and rejects an id it no
    // longer offers; a legacy single-cost quote has no id, so nothing is sent
    // and the server picks its default method.
    const shippingMethodBody =
      selectedShippingMethod && !selectedShippingMethod.legacy
        ? { shipping_method_id: selectedShippingMethod.id }
        : {};
    // Everything the Stripe order is made of: an unchanged retry reuses the
    // unpaid order of the previous attempt instead of creating another one.
    const stripeSignature = JSON.stringify({
      form, saved: usingSavedAddress ? selectedAddressId : null, lines: quoteLinesKey,
      shipping: shippingMethodBody, coupon: coupon?.code ?? null, notes: orderNotes,
      b2b: b2bBody(), market: market?.key ?? null, total: displayTotal, currency: paymentCurrency,
      // Not signed in: asking for an account is a different attempt.
      account: token ? null : wantAccount && accountPassword.length >= 8,
    });
    // Handles captured for this attempt (a remount mid-submit must not mix
    // two Stripe.js instances).
    const handles = stripeHandles;
    // A payment-stage error: shown and focused (role="alert" box).
    const failPayment = (message: string) => {
      setError(message);
      setErrorFocusTick((n) => n + 1);
    };
    const pendingCandidate = pendingStripeRef.current;
    // A session order is reused by the same session, a guest order while
    // nobody is signed in (`canReusePending`).
    const reusable =
      paymentMethod === 'stripe' && pendingCandidate && canReusePending(pendingCandidate, stripeSignature, token)
        ? pendingCandidate
        : null;

    try {
      // Stripe: validate the Payment Element first, inside the click, so
      // wallet sheets (Apple Pay / Google Pay) open from the user gesture and
      // nothing is created server-side for incomplete payment details.
      if (paymentMethod === 'stripe') {
        if (!handles) {
          setError(t('checkout.stripeNotLoaded'));
          return;
        }
        const { error: submitError } = await handles.elements.submit();
        if (submitError) {
          failPayment(stripeErrorMessage(submitError));
          return;
        }
      }

      // Not signed in. An account is created only when the shopper asked
      // for one ("create an account" + a password); everybody else places a
      // guest order: `POST /orders/guest` finds or creates the customer
      // record itself, signs nobody in and mails no credentials.
      if (reusable?.guest) {
        // Retrying the same unpaid guest order: nothing to create.
      } else if (!activeToken) {
        const typedEmail = form.email.trim().toLowerCase();
        let identity = checkoutIdentity({ loggedIn: false, wantAccount, password: accountPassword });
        if (identity === 'register' && guestFallbackEmailRef.current === typedEmail) {
          // The previous submit found an account for this email (see below).
          identity = 'guest';
          accountExists = true;
        }
        if (identity === 'register') {
          try {
            const created = await createCheckoutAccount(
              {
                wantAccount, password: accountPassword,
                email: form.email, first_name: form.first_name, last_name: form.last_name,
                phone: form.phone || undefined,
                storeSlug, hostname: window.location.hostname, locale,
                turnstileToken: captchaToken,
              },
              { register, registerGuest },
            );
            activeToken = created.token;
          } catch (regErr: unknown) {
            // The captcha token was spent by this attempt.
            if (CUSTOMER_CAPTCHA_ON) setCaptchaReset((n) => n + 1);
            const regCode = (regErr as { code?: string } | null)?.code;
            try {
              // Same store context as the register call (useAuth adds it).
              await login(form.email, accountPassword);
              activeToken = readStoredAccessToken();
            } catch {
              // Accounts are per store: "email exists" means it exists in
              // this store. The typed password is not its password, so the
              // order continues as a guest order: a returning buyer is never
              // blocked, and nobody is signed in to the existing account.
              const outcome = registerFailureOutcome(regCode, CUSTOMER_CAPTCHA_ON);
              if (outcome === 'error') {
                setError(apiError(regErr));
                return;
              }
              if (outcome === 'guest_after_captcha') {
                // The guest order needs a fresh captcha token: ask for one
                // more submit, which then skips the register call.
                guestFallbackEmailRef.current = typedEmail;
                setError(t('checkout.accountExistsRetryAsGuest'));
                setErrorPasswordLink(true);
                return;
              }
              identity = 'guest';
              accountExists = true;
            }
          }
        }
        if (identity === 'guest') {
          placeGuestOrder = true;
        } else {
          if (!activeToken) {
            setError(t('checkout.authFailed'));
            return;
          }
          // Lines the server refuses (personalization or stock) stay in the
          // guest cart: stop before any payment and send the buyer to the cart.
          const dropped = await syncGuestCartToServer(activeToken);
          if (dropped.length > 0) {
            const first = dropped[0]!;
            const reason = codedError(first.error);
            setError([
              t(migrationDropMessageKey(first.error), { count: dropped.length }),
              reason ? withProduct(first.item.title, reason) : '',
            ].filter(Boolean).join(' '));
            setErrorCartLink(true);
            return;
          }
        }
      }

      // A guest order carries its lines and address in one call: no cart
      // sync, no address row, no profile update, no session.
      const isGuestOrder = placeGuestOrder || Boolean(reusable?.guest);
      let sessionToken = '';
      if (!isGuestOrder) {
        if (!activeToken) {
          setError(t('checkout.authFailed'));
          return;
        }
        sessionToken = activeToken;
      }
      const pay = paymentPaths(isGuestOrder);
      // Fields every order call shares (session and guest).
      const orderFields = {
        ...orderMarketBody(),
        ...b2bBody(),
        ...shippingMethodBody,
        ...(coupon?.code ? { coupon_code: coupon.code } : {}),
        ...(orderNotes ? { notes: orderNotes } : {}),
        // Terms acceptance (M190): only the fact; the server takes the links
        // and the version from the store settings. Absent for other stores.
        // The UI locale travels with it (a market order already carries one),
        // so the sentence the server stores is the one this shopper was shown.
        ...(termsOn && termsAccepted ? { terms_accepted: true, ...(market ? {} : { locale }) } : {}),
        ...trackingBody(),
        // A/B experiments (M181): present only for a browser that was shown
        // an experiment of this store; otherwise the body is unchanged.
        ...abCheckoutBody(storeSlug),
      };
      const placeGuest = async (method: 'STRIPE' | 'COD') => {
        guestAttempt = true;
        const company = isCompany ? companyPayload() : null;
        let raw: unknown;
        try {
          raw = await api<unknown>('/orders/guest', {
            method: 'POST', headers: paymentViewerHeaders(storeSlug),
            body: JSON.stringify(buildGuestOrderBody({
              form,
              storeId: storeId!,
              storeSlug,
              hostname: window.location.hostname,
              locale,
              paymentMethod: method,
              lines: JSON.parse(quoteLinesKey) as unknown[],
              turnstileToken: captchaToken,
              addressCompany: company
                ? { company_name: company.company_name, org_number: company.org_number, buyer_reference: company.buyer_reference }
                : null,
              orderFields,
            })),
          });
        } finally {
          // The captcha token was spent by this call, whatever it answered.
          if (CUSTOMER_CAPTCHA_ON) setCaptchaReset((n) => n + 1);
        }
        const placed = readGuestOrderResponse(raw);
        if (!placed) throw new Error(t('common.error'));
        // The guest token only opens this order: kept for the confirmation
        // page, never stored as the session.
        rememberGuestOrderToken(placed.orderId, placed.guestToken);
        if (accountExists) rememberGuestAccountExists(placed.orderId, form.email.trim());
        guestFallbackEmailRef.current = null;
        return placed;
      };

      // 1. Resolve shipping address
      let addressId = '';
      if (reusable || isGuestOrder) {
        // Retrying the same unpaid order: its address already exists. A guest
        // order sends the typed address with the order itself.
      } else if (usingSavedAddress) {
        addressId = selectedAddressId!;
      } else {
        const company = isCompany ? companyPayload() : null;
        const address = await api<AddressResponse>('/customers/me/addresses', {
          method: 'POST', token: sessionToken,
          body: JSON.stringify({
            full_name: fullName, line1: form.line1,
            line2: form.line2 || undefined, city: form.city,
            state: form.state || undefined, postal_code: form.postal_code,
            country_code: form.country_code, phone: form.phone || undefined,
            // b2b app: company fields travel with the (billing) address.
            ...(company
              ? { company_name: company.company_name, org_number: company.org_number, buyer_reference: company.buyer_reference }
              : {}),
          }),
        });
        addressId = address.id;
      }

      // 1b. b2b app: remember the company defaults on the customer (prefill
      // for the next checkout). Best-effort — the order carries the snapshot.
      if (isCompany && !reusable && !isGuestOrder) {
        try {
          const company = companyPayload();
          await api('/customers/me', {
            method: 'PUT', token: sessionToken,
            body: JSON.stringify({
              customer_type: 'COMPANY',
              company_name: company.company_name,
              org_number: company.org_number,
              vat_number: company.vat_number ?? null,
            }),
          });
        } catch { /* prefill only */ }
      }

      // 2. Payment
      if (paymentMethod === 'stripe') {
        if (!handles) return;
        const { stripe, elements } = handles;
        // Order-first flow: create the order (awaiting payment) so the server
        // derives the charge amount + the Stripe account, then pay for it.
        let pending = reusable;
        if (!pending) {
          if (placeGuestOrder) {
            const placed = await placeGuest('STRIPE');
            pending = { signature: stripeSignature, token: placed.guestToken, guest: true, orderId: placed.orderId, clientSecret: null };
          } else {
            const order = await api<OrderResponse>('/orders', {
              method: 'POST', token: sessionToken, headers: paymentViewerHeaders(storeSlug),
              body: JSON.stringify({
                address_id: addressId,
                store_id: storeId,
                payment_method: 'STRIPE',
                ...orderFields,
              }),
            });
            pending = { signature: stripeSignature, token: sessionToken, orderId: order.id, clientSecret: null };
          }
          pendingStripeRef.current = pending;
        }
        const orderId = pending.orderId;
        const confirmationPath = (extra: string) =>
          lp(`/checkout/confirmation?orderId=${encodeURIComponent(orderId)}${extra}`);
        // The session token, or the order's guest token (guest routes).
        const tokenForOrder = pending.token;
        // The order is placed (paid, or a payment that settles later).
        const finishPlaced = async (state: 'paid' | 'processing') => {
          pendingStripeRef.current = null;
          if (state === 'paid') {
            // Finalize the order server-side immediately (don't depend on
            // the webhook arriving). The webhook remains as a backup.
            try {
              await api(pay.confirm, {
                method: 'POST', token: tokenForOrder, headers: paymentViewerHeaders(storeSlug),
                body: JSON.stringify({ order_id: orderId }),
              });
            } catch { /* webhook will reconcile as a fallback */ }
          }
          await clearCart();
          // A full page load when Clarity ran here: it never follows onto the
          // confirmation (its URL carries the order and payment ids).
          navigateRespectingClarity(
            confirmationPath(state === 'processing' ? '&stripe_return=1&redirect_status=processing' : ''),
            (href) => router.push(href),
          );
        };

        let clientSecret = pending.clientSecret;
        if (!clientSecret) {
          const intent = await api<CreateIntentResponse>(
            pay.createIntent,
            {
              method: 'POST', token: tokenForOrder, headers: paymentViewerHeaders(storeSlug),
              body: JSON.stringify({ order_id: orderId }),
            },
          );
          const outcome = readCreateIntent(intent, availability.route);
          if (outcome.kind === 'paid' || outcome.kind === 'processing') {
            await finishPlaced(outcome.kind);
            return;
          }
          if (outcome.kind === 'route_changed') {
            // The intent lives on another Stripe account than the one this
            // page loaded Stripe.js for: reload, keep the same order.
            await handlePaymentRouteChanged();
            return;
          }
          if (outcome.kind === 'invalid') {
            failPayment(t('checkout.paymentFailed'));
            return;
          }
          clientSecret = outcome.clientSecret;
          // An intent on the page's route ends a route-change streak.
          pendingStripeRef.current = { ...pending, clientSecret, routeChanges: 0 };
        }

        const { error: stripeError, paymentIntent } = await stripe.confirmPayment({
          elements,
          clientSecret,
          confirmParams: {
            // Redirect methods (Klarna, iDEAL, bank redirects...) come back
            // here; Stripe appends payment_intent + redirect_status.
            return_url: `${window.location.origin}${confirmationPath('&stripe_return=1')}`,
            // The element collects no billing fields (STRIPE_BILLING_FIELDS):
            // all of them come from the form (Klarna needs email + country).
            payment_method_data: { billing_details: billingDetails },
          },
          redirect: 'if_required',
        });
        if (stripeError) {
          const errOutcome = confirmErrorOutcome(stripeError);
          if (errOutcome === 'invalid_details') {
            // Nothing was attempted: same order, same intent.
            failPayment(stripeErrorMessage(stripeError));
            return;
          }
          if (errOutcome === 'declined') {
            // A definitive decline marks the order failed server-side
            // (stock released): the next attempt creates a new order.
            pendingStripeRef.current = null;
            failPayment(stripeErrorMessage(stripeError));
            return;
          }
          if (errOutcome === 'paid' || errOutcome === 'processing') {
            await finishPlaced(errOutcome);
            return;
          }
          // Network / Stripe / unknown error: the charge may have gone
          // through. Check the intent before offering a retry, and keep
          // the order (and intent) so a retry can never charge twice.
          // The server reconcile is asked only when Stripe.js cannot read the
          // intent (it would mark a never-confirmed intent's order failed).
          const retrieved = await stripe.retrievePaymentIntent(clientSecret)
            .then((r) => r.paymentIntent ?? null)
            .catch(() => null);
          const reconciled = retrieved
            ? null
            : await api<ReconcileResponse>(pay.confirm, {
                method: 'POST', token: tokenForOrder, headers: paymentViewerHeaders(storeSlug),
                body: JSON.stringify({ order_id: orderId }),
              }).catch(() => null);
          const settled = settleUncertainPayment(retrieved, reconciled);
          if (settled === 'paid' || settled === 'processing') {
            await finishPlaced(settled);
            return;
          }
          if (settled === 'failed') {
            pendingStripeRef.current = null;
            failPayment(t('checkout.paymentFailed'));
            return;
          }
          failPayment(t('checkout.paymentUncertain'));
          return;
        }
        const placed = intentStatusOutcome(paymentIntent?.status);
        if (placed === 'paid' || placed === 'processing') {
          // `processing`: bank debits and some methods settle later.
          await finishPlaced(placed);
          return;
        }
        // A failed intent ends the attempt; an open one (e.g. an abandoned
        // authentication) can be retried on the same order and intent.
        if (placed === 'failed') pendingStripeRef.current = null;
        failPayment(t('checkout.paymentFailed'));
      } else {
        let placedOrderId: string;
        if (placeGuestOrder) {
          placedOrderId = (await placeGuest('COD')).orderId;
        } else {
          const order = await api<OrderResponse>('/orders', {
            method: 'POST', token: sessionToken, headers: paymentViewerHeaders(storeSlug),
            body: JSON.stringify({
              address_id: addressId,
              store_id: storeId,
              payment_method: 'COD',
              ...orderFields,
            }),
          });
          placedOrderId = order.id;
        }
        await clearCart();
        navigateRespectingClarity(lp(`/checkout/confirmation?orderId=${placedOrderId}`), (href) => router.push(href));
      }
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      const gone = readUnavailableError(err);
      if (gone) {
        // A product of the cart was deleted / unpublished: drop its lines
        // (guest storage + server cart of this session) and re-quote. The
        // order of this attempt (if any) is not reused.
        pendingStripeRef.current = null;
        const resolved = await removeUnavailableLines(gone, activeToken);
        if (!resolved) {
          setError(t('checkout.itemsUnavailable'));
          setErrorCartLink(true);
          setErrorFocusTick((n) => n + 1);
        }
        setRequoteTick((n) => n + 1);
      } else if (code === 'B2B_REVERSE_CHARGE_NOT_CONFIRMED') {
        // The number could not be confirmed at order time (VIES down, the
        // destination changed…): nothing was charged. Re-quote with VAT and
        // let the buyer confirm the new total.
        setRcNotConfirmed(true);
        // `why: CUSTOMER_EXEMPT`: the account's own exemption applies instead.
        const why = (err as { why?: string } | null)?.why;
        setError(why === 'CUSTOMER_EXEMPT' ? t('b2b.vat.notConfirmedCustomerExempt') : t('errors.B2B_REVERSE_CHARGE_NOT_CONFIRMED'));
        // Mark the quote as loading now so the old (VAT-free) total is never
        // shown as the "new" one and submit waits for the re-quote.
        setQuoteLoading(true);
        setRequoteTick((n) => n + 1);
      } else if (code === 'PAYMENT_ROUTE_CHANGED_RETRY') {
        await handlePaymentRouteChanged();
      } else if (code && STRIPE_UNAVAILABLE_CODES.has(code)) {
        // The store's own Stripe key stopped working: other methods stay,
        // and the reloaded config hides the card option if it is off now.
        setError(t('errors.OWN_KEY_NOT_ACTIVE'));
        setErrorFocusTick((n) => n + 1);
        void reloadPaymentConfig().catch(() => { /* keep the current options */ });
      } else if (code === MARKET_PAYMENT_METHOD_NOT_ALLOWED) {
        // M157: the market stopped offering the chosen method while the page
        // was open (nothing was charged). Drop the order of this attempt and
        // reload the store flags + config with the refused method kept off
        // (COD comes only from the store flags, so a config reload alone
        // would leave it on screen).
        pendingStripeRef.current = null;
        setError(t('errors.MARKET_PAYMENT_METHOD_NOT_ALLOWED'));
        setErrorFocusTick((n) => n + 1);
        const refused: RefusedClassicMethod = paymentMethod === 'cod' ? 'cod' : 'card';
        void reloadPaymentConfig({ refused }).catch(() => { /* keep the current options */ });
      } else if (code === 'CHECKOUT_TERMS_NOT_ACCEPTED') {
        // The server found no acceptance (nothing was charged, no order).
        pendingStripeRef.current = null;
        if (termsOn) {
          setTermsError(true);
          setTermsFocusTick((n) => n + 1);
        } else {
          // The store turned the checkbox on while this page was open: say
          // so and reload the store settings so the box appears.
          setError(t('errors.CHECKOUT_TERMS_NOT_ACCEPTED'));
          setErrorFocusTick((n) => n + 1);
          router.refresh();
        }
      } else if (code === 'ORDER_SHIPPING_METHOD_INVALID') {
        // The chosen method was removed/disabled meanwhile: show a friendly
        // message and re-quote so the list (and the selection) refresh.
        setError(t('errors.ORDER_SHIPPING_METHOD_INVALID'));
        setRequoteTick((n) => n + 1);
      } else if (isLineErrorCode(code) && t.has(`errors.${code}`)) {
        // A cart line's personalization fails the field rules (M4.0 K2, or
        // the personalization app's evaluator) or its uploaded file expired:
        // the message names the product line (the order is created from the
        // server cart, or from the local lines of a guest order) and links
        // back to the cart.
        setError(lineErrorMessage(err as ApiError, guestAttempt));
        setErrorCartLink(true);
      } else if (code && code.startsWith('B2B_') && t.has(`errors.${code}`)) {
        // b2b app: the API rejected the company data (format / app off).
        setError(t(`errors.${code}`));
      } else {
        setError(apiError(err));
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  // ── Empty cart guard ───────────────────────────────────────────────────────
  if (items.length === 0) {
    return (
      <div className="min-h-screen store-page flex flex-col items-center justify-center px-4 py-20">
        <UnavailableRemovedNotice className="mb-6 w-full max-w-md" />
        <ShoppingBag className="w-16 h-16 text-gray-200 mb-4" />
        <p className="text-gray-500 mb-4 text-sm">{t('cart.empty')}</p>
        <Link
          {...shoppingLink}
          className="inline-block rounded-md px-6 py-2.5 text-sm font-medium hover:opacity-90 transition"
          style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
        >
          {t('cart.continueShopping')}
        </Link>
      </div>
    );
  }

  // Error box shared by both layouts. A refused reverse charge (409) is a
  // warning, not a failure: it shows the re-quoted total to confirm. Without
  // a submit error, a personalization rejection of the quote is shown (M4.0).
  const cartLink = (
    <Link href={lp('/cart')} className="mt-1 block font-medium underline underline-offset-2 hover:opacity-80">
      {t('checkout.returnToCart')}
    </Link>
  );
  const quoteLineMessage = quoteLineError
    ? lineErrorMessage(quoteLineError.err, quoteLineError.guest)
    : quoteCouponError && quoteCouponCode ? apiError(quoteCouponError) : '';
  const errorBox = (spacing: string) => {
    if (!error) {
      return quoteLineMessage ? (
        <div role="alert" className={`rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 ${spacing}`}>
          <p>{quoteLineMessage}</p>
          {cartLink}
        </div>
      ) : null;
    }
    return rcNotConfirmed ? (
      <div role="alert" tabIndex={-1} data-checkout-error=""
        className={`rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800 focus:outline-none ${spacing}`}>
        <p>{error}</p>
        {quote && !quoteLoading && (
          <p className="mt-1 font-semibold">
            {sumTaxLines(taxLines) > 0
              ? t('b2b.vat.newTotal', { total: formatPrice(displayTotal, currency, locale) })
              : t('b2b.vat.newTotalNoVat', { total: formatPrice(displayTotal, currency, locale) })}
          </p>
        )}
      </div>
    ) : (
      <div role="alert" tabIndex={-1} data-checkout-error=""
        className={`rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 focus:outline-none ${spacing}`}>
        {errorCartLink || errorPasswordLink ? <p>{error}</p> : error}
        {errorCartLink && cartLink}
        {errorPasswordLink && (
          <Link href={lp('/auth/forgot-password')} className="mt-1 block font-medium underline underline-offset-2 hover:opacity-80">
            {t('auth.emailExistsChoosePasswordLink')}
          </Link>
        )}
      </div>
    );
  };

  // Submit label per method: card pays inline, COD just places the order.
  // A store may override the card label per locale (M5.1, e.g. Namez's
  // "Betala med kort"); the translated key stays the fallback.
  const payButtonLabel = resolvePayButtonLabel(checkoutSettings, locale);
  // The card button names the amount that will be charged.
  const payAmount = formatPrice(displayTotal, paymentCurrency, locale);
  const submitLabel = paymentMethod === 'stripe'
    ? (payButtonLabel ? `${payButtonLabel} · ${payAmount}` : t('checkout.payAmount', { amount: payAmount }))
    : t('checkout.placeOrder');
  // Card submit waits for a settled quote (the amount on the button).
  const stripeSubmitBlocked = paymentMethod === 'stripe' && (!stripeReady || quoteLoading || nothingToPay);
  // Load error, or not ready in time: offer a remount instead of the spinner.
  const stripeNeedsRetry = !stripeReady && (stripeLoadFailed || stripeSlow);
  const handleStripeReady = () => { setStripeReady(true); setStripeSlow(false); };
  const handleStripeLoadError = () => setStripeLoadFailed(true);

  // Only one Payment Element may be mounted (one Elements provider), so only
  // the active layout (desktop / mobile column) renders it. A provider keyed by key / account / epoch remounts with a fresh
  // Stripe.js after a payment-route change without touching the form.
  const paymentElement = () => (
    nothingToPay ? (
      <p className="text-xs text-gray-600">{t('checkout.zeroTotalNoCard')}</p>
    ) : (
      <>
        {stripeNeedsRetry ? (
          <div role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
              {t('checkout.paymentFormSlow')}
            </p>
            {stripeLoadFailed && <p className="mt-1 text-xs text-amber-800">{t('checkout.stripeLoadFailed')}</p>}
            <button
              type="button"
              onClick={retryStripe}
              className="mt-2 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
            >
              {t('checkout.retry')}
            </button>
          </div>
        ) : !stripeReady ? (
          <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-6 text-sm text-gray-600">
            <Loader2 className="w-5 h-5 animate-spin shrink-0" style={{ color: 'var(--store-primary, #2563eb)' }} aria-hidden />
            {t('checkout.paymentFormLoading')}
          </div>
        ) : null}
        {/* Kept mounted while loading (hidden, so no faint skeleton bars);
            shown once the element reports ready. */}
        <div
          aria-hidden={!stripeReady}
          className={stripeReady ? '' : 'h-0 overflow-hidden opacity-0 pointer-events-none'}
        >
          <Elements key={stripeElementsKey} stripe={stripePromise} options={stripeOptions}>
            <StripePaymentBridge
              onBind={setStripeHandles}
              onReady={handleStripeReady}
              onLoadError={handleStripeLoadError}
            />
          </Elements>
        </div>
      </>
    )
  );
  // Owner preview with a Stripe test key (the API only says so to the owner),
  // and the pre-live preview note (only test card payments are accepted).
  const testModeBanner = (availability.testMode && stripeAvailable) || availability.ownerPreview ? (
    <div role="status" className="mb-3 space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
      {availability.ownerPreview && <p>{t('checkout.ownerPreviewNotice')}</p>}
      {availability.testMode && stripeAvailable && <p>{t('checkout.testModeBanner')}</p>}
    </div>
  ) : null;
  // Card is off for this store: no selectable option, just a short note
  // when another method is offered.
  const stripeUnavailableNote = !stripeAvailable && !noPaymentMethods ? (
    <p className="text-xs text-gray-500">{t('checkout.stripeNotConfigured')}</p>
  ) : null;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <>
      {/* ══════ MOBILE: collapsible order summary bar ══════ */}
      <div className="lg:hidden border-b store-bd store-surface">
        <button
          type="button"
          onClick={() => setSummaryOpen(!summaryOpen)}
          className="w-full flex items-center justify-between px-4 py-3.5"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <ShoppingBag className="w-4 h-4" style={{ color: 'var(--store-primary, #2563eb)' }} />
            {summaryOpen ? t('checkout.hideOrderSummary') : t('checkout.showOrderSummary')}
            {summaryOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
          <span className="text-sm font-bold text-gray-900">{formatPrice(displayTotal, currency, locale)}</span>
        </button>
        {summaryOpen && (
          <div className="px-4 pb-5 pt-3 border-t border-gray-200">
            <OrderSummary
              items={items} subtotal={summarySubtotal} discount={summaryDiscount}
              total={displayTotal} currency={currency} coupon={summaryCoupon}
              couponCode={couponCode} setCouponCode={setCouponCode}
              couponLoading={couponLoading} couponError={couponError}
              onApplyCoupon={handleApplyCoupon} onRemoveCoupon={() => removeCoupon()}
              shippingCost={shippingCost} shippingEstimate={shippingEstimate}
              shippingLoading={shippingLoading} shippingError={shippingError}
              effectiveShipping={effectiveShipping}
              shippingMethodName={selectedShippingMethod?.name}
              requiresShipping={needsShipping}
              taxLines={taxLines} pricingMode={pricingMode}
              taxEstimated={taxEstimated} taxPending={taxPending}
              b2bNet={b2bNet} netItems={netItems}
              exemptReason={exemptReason} exemptPrices={exemptPrices}
              onRemoveUnavailable={removeItem}
              t={t as (key: string) => string}
            />
          </div>
        )}
      </div>

      {/* ══════ DESKTOP TWO-PANEL LAYOUT ══════ */}
      <form onSubmit={handleSubmit} className="flex-1 flex flex-col lg:flex-row max-w-[1100px] mx-auto w-full">

        {/* ── LEFT PANEL — white, form ── */}
        <div className="flex-1 store-page">
          <div className="max-w-[540px] mx-auto px-5 sm:px-8 py-8">

            {/* Breadcrumbs */}
            <nav className="flex items-center flex-wrap gap-1.5 text-xs text-gray-400 mb-7">
              <Link href={lp('/cart')} className="hover:text-gray-600 transition-colors">
                {t('cart.title')}
              </Link>
              <ChevronRight className="w-3 h-3 rtl:rotate-180" aria-hidden="true" />
              <span className="text-gray-900 font-medium text-sm">{t('checkout.billingDetails')}</span>
              <ChevronRight className="w-3 h-3 rtl:rotate-180" aria-hidden="true" />
              <span>{t('checkout.paymentMethod')}</span>
            </nav>

            {testModeBanner}

            {/* Coupon captured from a campaign link (M5.1) */}
            <CouponAutoApplyNotice className="mb-5" />
            {/* Lines of deleted / unpublished products were dropped. */}
            <UnavailableRemovedNotice className="mb-5" />
            {/* Guest line prices refreshed from the server (owner changed a price). */}
            <PricesRefreshedNotice className="mb-5" />
            {/* M157: Kustom's validation refused the purchase because the
                market no longer offers Kustom; the shopper lands here. */}
            {methodUnavailableNotice && (
              <div className="mb-5 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{t('checkout.kustomValidationReasons.paymentMethodUnavailable')}</span>
              </div>
            )}

              {/* ── Returning customer login ── */}
              {!isLoggedIn && (
                <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setShowLogin(!showLogin)}
                    className="text-sm text-gray-600"
                  >
                    {t('checkout.returningCustomer')}{' '}
                    <span className="font-medium text-blue-600 hover:text-blue-700">
                      {t('checkout.clickToLogin')}
                    </span>
                  </button>
                  {showLogin && (
                    <div className="mt-4 flex flex-col sm:flex-row gap-3">
                      <input type="email" value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder={t('auth.email')} className={inputCls()} />
                      <input type="password" value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder={t('auth.password')} className={inputCls()} />
                      <button type="button" disabled={loginLoading}
                        onClick={(e) => handleLogin(e as unknown as React.FormEvent)}
                        className="px-5 py-2.5 bg-gray-800 text-white text-sm font-medium rounded-md hover:bg-gray-700 disabled:opacity-50 transition flex items-center justify-center gap-2 shrink-0">
                        {loginLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                        {t('auth.signIn')}
                      </button>
                      {loginError && <p className="text-xs text-red-500 self-center">{loginError}</p>}
                    </div>
                  )}
                </div>
              )}

              {/* ── Contact ── */}
              <SectionHeading first>{t('checkout.email')}</SectionHeading>

              <div className="mb-4">
                <Label htmlFor="ck_email" required>{t('checkout.email')}</Label>
                <input id="ck_email" name="email" type="email" value={form.email}
                  onChange={handleChange} className={inputCls(!!fieldErrors.email)}
                  placeholder="you@example.com" />
                {fieldErrors.email && <p className="mt-1 text-xs text-red-500">{fieldErrors.email}</p>}
              </div>

              {/* Create account */}
              {!isLoggedIn && (
                <div className="mb-4">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input type="checkbox" checked={wantAccount}
                      onChange={(e) => setWantAccount(e.target.checked)}
                      className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                    <span className="text-sm text-gray-600">{t('checkout.createAccount')}</span>
                  </label>
                  {wantAccount && (
                    <div className="mt-3">
                      <Label htmlFor="ck_pwd" required>{t('checkout.password')}</Label>
                      <input id="ck_pwd" type="password" value={accountPassword}
                        onChange={(e) => setAccountPassword(e.target.value)}
                        className={inputCls(!!fieldErrors.password)} placeholder={t('checkout.passwordPlaceholder')} />
                      {fieldErrors.password && <p className="mt-1 text-xs text-red-500">{fieldErrors.password}</p>}
                    </div>
                  )}
                  <CustomerCaptcha className="mt-3" onToken={setCaptchaToken} resetSignal={captchaReset} />
                  {fieldErrors.captcha && <p className="mt-1 text-xs text-red-500">{fieldErrors.captcha}</p>}
                </div>
              )}

              {/* ── Delivery ── */}
              <SectionHeading>{t('checkout.billingDetails')}</SectionHeading>

              {/* Saved addresses (logged-in users) */}
              {isLoggedIn && savedAddresses.length > 0 && (
                <div className="mb-5">
                  <div className="space-y-2">
                    {savedAddresses.map((addr) => {
                      const isActive = selectedAddressId === addr.id && !showNewAddressForm;
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => { setSelectedAddressId(addr.id); setShowNewAddressForm(false); }}
                          className={`w-full text-start rounded-lg border-2 p-3 transition ${
                            isActive
                              ? 'border-blue-500 bg-blue-50/40'
                              : 'border-gray-200 hover:border-gray-300 bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              isActive ? 'border-blue-500 bg-blue-500' : 'border-gray-300'
                            }`}>
                              {isActive && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-gray-900">{addr.full_name}</p>
                              {addr.company_name && (
                                <p className="text-xs text-gray-700">{addr.company_name}</p>
                              )}
                              <p className="text-xs text-gray-500 mt-0.5">
                                {addr.line1}
                                {addr.line2 ? `, ${addr.line2}` : ''}
                              </p>
                              <p className="text-xs text-gray-500">
                                {[addr.city, addr.state].filter(Boolean).join(', ')} {addr.postal_code}
                                {addr.country_code ? ` · ${addr.country_code}` : ''}
                              </p>
                              {addr.phone && <p className="text-xs text-gray-400 mt-0.5">{addr.phone}</p>}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setShowNewAddressForm(true); setSelectedAddressId(null); }}
                    className={`mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg border-2 border-dashed p-3 text-sm font-medium transition ${
                      showNewAddressForm
                        ? 'border-blue-500 bg-blue-50/40 text-blue-700'
                        : 'border-gray-200 text-gray-500 hover:border-gray-400 hover:text-gray-700'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                    {t('checkout.newAddress')}
                  </button>
                </div>
              )}

              {/* Address form (guests always, logged-in only when adding new) */}
              {(!isLoggedIn || showNewAddressForm || savedAddresses.length === 0) && (
                <>
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <Label htmlFor="ck_fn" required>{t('checkout.firstName')}</Label>
                      <input id="ck_fn" name="first_name" type="text" value={form.first_name}
                        onChange={handleChange} className={inputCls(!!fieldErrors.first_name)} />
                      {fieldErrors.first_name && <p className="mt-1 text-xs text-red-500">{fieldErrors.first_name}</p>}
                    </div>
                    <div>
                      <Label htmlFor="ck_ln" required>{t('checkout.lastName')}</Label>
                      <input id="ck_ln" name="last_name" type="text" value={form.last_name}
                        onChange={handleChange} className={inputCls(!!fieldErrors.last_name)} />
                      {fieldErrors.last_name && <p className="mt-1 text-xs text-red-500">{fieldErrors.last_name}</p>}
                    </div>
                  </div>

                  <div className="mb-3">
                    <Label htmlFor="ck_cc" required>{t('checkout.country')}</Label>
                    <select id="ck_cc" name="country_code" value={form.country_code}
                      onChange={handleChange} className={inputCls(!!fieldErrors.country_code)}>
                      <option value="">{t('checkout.country')}...</option>
                      {countryOptions.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                    </select>
                    {fieldErrors.country_code && <p className="mt-1 text-xs text-red-500">{fieldErrors.country_code}</p>}
                  </div>

                  <div className="mb-3">
                    <Label htmlFor="ck_l1" required>{t('checkout.address')}</Label>
                    <input id="ck_l1" name="line1" type="text" value={form.line1}
                      onChange={handleChange} className={inputCls(!!fieldErrors.line1)}
                      placeholder={t('checkout.address')} />
                    {fieldErrors.line1 && <p className="mt-1 text-xs text-red-500">{fieldErrors.line1}</p>}
                    <input name="line2" type="text" value={form.line2} onChange={handleChange}
                      placeholder={t('checkout.addressLine2Placeholder')}
                      aria-label={t('checkout.addressLine2Placeholder')}
                      className={`mt-2 ${inputCls()}`} />
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <Label htmlFor="ck_city" required>{t('checkout.city')}</Label>
                      <input id="ck_city" name="city" type="text" value={form.city}
                        onChange={handleChange} className={inputCls(!!fieldErrors.city)} />
                      {fieldErrors.city && <p className="mt-1 text-xs text-red-500">{fieldErrors.city}</p>}
                    </div>
                    <div>
                      <Label htmlFor="ck_state">{t('checkout.state')}</Label>
                      <input id="ck_state" name="state" type="text" value={form.state}
                        onChange={handleChange} className={inputCls()} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <Label htmlFor="ck_pc" required>{t('checkout.postalCode')}</Label>
                      <input id="ck_pc" name="postal_code" type="text" value={form.postal_code}
                        onChange={handleChange} className={inputCls(!!fieldErrors.postal_code)} />
                      {fieldErrors.postal_code && <p className="mt-1 text-xs text-red-500">{fieldErrors.postal_code}</p>}
                    </div>
                    <div>
                      <Label htmlFor="ck_phone" required={checkoutSettings.phone_required}>{t('checkout.phone')}</Label>
                      <input id="ck_phone" name="phone" type="tel" value={form.phone}
                        onChange={handleChange} className={inputCls(!!fieldErrors.phone)} />
                      {fieldErrors.phone && <p className="mt-1 text-xs text-red-500">{fieldErrors.phone}</p>}
                    </div>
                  </div>
                </>
              )}

              {/* ── Company details (b2b app, company view) ── */}
              {/* Shown for saved addresses too: a saved address may lack the
                  company fields; the order body is the snapshot's source. */}
              {isCompany && (
                <>
                  <SectionHeading>{t('b2b.companyDetails')}</SectionHeading>

                  <div className="mb-3">
                    <Label htmlFor="ck_company" required>{t('b2b.companyName')}</Label>
                    <input id="ck_company" name="company_name" type="text" value={form.company_name}
                      onChange={handleChange} className={inputCls(!!fieldErrors.company_name)} autoComplete="organization" />
                    {fieldErrors.company_name && <p className="mt-1 text-xs text-red-500">{fieldErrors.company_name}</p>}
                  </div>

                  <div className={rcEnabled ? 'space-y-3 mb-3' : 'grid grid-cols-2 gap-3 mb-3'}>
                    <div>
                      <Label htmlFor="ck_org" required>{t('b2b.orgNumber')}</Label>
                      <input id="ck_org" name="org_number" type="text" value={form.org_number}
                        onChange={handleChange} className={inputCls(!!fieldErrors.org_number)}
                        placeholder={orgNumberFormatHint(shippingCountryCode, b2bSettings.org_number_countries)} />
                      {fieldErrors.org_number
                        ? <p className="mt-1 text-xs text-red-500">{fieldErrors.org_number}</p>
                        : <p className="mt-1 text-xs text-gray-400">{t('b2b.orgNumberFormat', { format: orgNumberFormatHint(shippingCountryCode, b2bSettings.org_number_countries) })}</p>}
                    </div>
                    <div>
                      <Label htmlFor="ck_vat" required={b2bSettings.require_vat_number}>{t('b2b.vatNumber')}</Label>
                      {rcEnabled ? (
                        // M2.5: live VIES check for the shipping destination.
                        <VatNumberField
                          id="ck_vat" value={form.vat_number} onChange={handleChange}
                          storeSlug={storeSlug} countryCode={shippingCountryCode}
                          error={fieldErrors.vat_number} placeholder="SE556677889901"
                          inputClassName={inputCls} onResult={setVatCheck}
                        />
                      ) : (
                        <>
                          <input id="ck_vat" name="vat_number" type="text" value={form.vat_number}
                            onChange={handleChange} className={inputCls(!!fieldErrors.vat_number)} placeholder="SE556677889901" />
                          {fieldErrors.vat_number && <p className="mt-1 text-xs text-red-500">{fieldErrors.vat_number}</p>}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mb-3">
                    <Label htmlFor="ck_ref">{t('b2b.reference')}</Label>
                    <input id="ck_ref" name="buyer_reference" type="text" value={form.buyer_reference}
                      onChange={handleChange} className={inputCls()} maxLength={100} />
                  </div>
                </>
              )}

              {/* ── Shipping method ── */}
              {/* The form column is shared by the desktop and mobile layouts,
                  so a single list serves both. Rendered once a country is
                  known; each row shows name, transit time and price. */}
              {shippingCountryCode && needsShipping && (
                <>
                  <SectionHeading>{t('checkout.shippingMethod')}</SectionHeading>
                  <div className="mb-5">
                    {shippingLoading ? (
                      <p className="flex items-center gap-2 text-sm text-gray-500">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {t('common.loading')}
                      </p>
                    ) : shippingError ? (
                      <div className="p-3 rounded-lg border-2 border-red-200 bg-red-50 text-xs text-red-700">
                        {shippingError}
                      </div>
                    ) : (
                      <div role="radiogroup" aria-label={t('checkout.shippingMethod')} className="space-y-2">
                        {shippingMethods.map((method) => {
                          const isActive = selectedShippingMethod?.id === method.id;
                          // Handling + transit as one figure (M178).
                          const days = totalDeliveryDays(method.estimated_days, handlingDays);
                          const daysLabel = method.type === 'PICKUP'
                            ? t('checkout.pickUpInStore')
                            : days && !nameStatesDeliveryTime(method.name)
                              ? `${days.min === days.max
                                  ? days.min
                                  : `${days.min}–${days.max}`} ${t('checkout.businessDays')}`
                              : '';
                          return (
                            <label
                              key={method.id}
                              className={`flex items-start gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors ${
                                isActive ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300 bg-white'
                              }`}
                            >
                              <input
                                type="radio"
                                name="shipping_method"
                                value={method.id}
                                checked={isActive}
                                onChange={() => setSelectedShippingMethodId(method.id)}
                                className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-gray-800">{method.name}</p>
                                {daysLabel && <p className="text-xs text-gray-500 mt-0.5">{daysLabel}</p>}
                              </div>
                              {/* A free-shipping coupon frees every method: the row agrees with the summary. */}
                              <span className={`text-sm font-medium shrink-0 ${shownMethodCost(method.cost, clientCoupon.freeShipping) === 0 ? 'text-green-600' : 'text-gray-900'}`}>
                                {shownMethodCost(method.cost, clientCoupon.freeShipping) === 0 ? t('checkout.free') : formatPrice(method.cost, currency, locale)}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="mb-3">
                <Label htmlFor="ck_notes">{t('checkout.orderNotes')}</Label>
                <textarea id="ck_notes" value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  rows={2} placeholder={t(needsShipping ? 'checkout.orderNotesPlaceholder' : 'checkout.orderNotesPlaceholderNoShipping')}
                  className="w-full border border-gray-300 rounded-md px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none" />
              </div>

          </div>
        </div>

        {/* ── RIGHT PANEL — gray, order summary + payment (desktop) ── */}
        <div className="hidden lg:block lg:w-[460px] lg:shrink-0 store-surface border-s store-bd">
          <div className="ps-10 pe-12 py-8">
            <h2 className="text-sm font-semibold text-gray-900 mb-5 uppercase tracking-wide">
              {t('checkout.orderSummary')}
            </h2>
            <OrderSummary
              items={items} subtotal={summarySubtotal} discount={summaryDiscount}
              total={displayTotal} currency={currency} coupon={summaryCoupon}
              couponCode={couponCode} setCouponCode={setCouponCode}
              couponLoading={couponLoading} couponError={couponError}
              onApplyCoupon={handleApplyCoupon} onRemoveCoupon={() => removeCoupon()}
              shippingCost={shippingCost} shippingEstimate={shippingEstimate}
              shippingLoading={shippingLoading} shippingError={shippingError}
              effectiveShipping={effectiveShipping}
              shippingMethodName={selectedShippingMethod?.name}
              requiresShipping={needsShipping}
              taxLines={taxLines} pricingMode={pricingMode}
              taxEstimated={taxEstimated} taxPending={taxPending}
              b2bNet={b2bNet} netItems={netItems}
              exemptReason={exemptReason} exemptPrices={exemptPrices}
              onRemoveUnavailable={removeItem}
              t={t as (key: string) => string}
            />

            {/* ── Payment Method ── */}
            <div className="border-t border-gray-200 mt-5 pt-5">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">{t('checkout.paymentMethod')}</h3>
              <div className="space-y-2">
                {codAvailable && (
                  <label className={`flex items-start gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors ${paymentMethod === 'cod' ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
                    <input type="radio" name="payment" value="cod"
                      checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')}
                      className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500" />
                    <div>
                      <p className="text-sm font-medium text-gray-800">{t('checkout.cashOnDelivery')}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{t('checkout.codDescription')}</p>
                    </div>
                  </label>
                )}
                {noPaymentMethods && (
                  <div className="p-3 rounded-lg border-2 border-amber-200 bg-amber-50 text-xs text-amber-800">
                    {t('checkout.noPaymentMethods')}
                  </div>
                )}

                {stripeOnly ? (
                  isDesktop && paymentElement()
                ) : stripeAvailable ? (
                  <div>
                    <label className={`flex items-start gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors ${paymentMethod === 'stripe' ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
                      <input type="radio" name="payment" value="stripe"
                        checked={paymentMethod === 'stripe'} onChange={() => setPaymentMethod('stripe')}
                        className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500" />
                      <div>
                        <p className="text-sm font-medium text-gray-800">{t('checkout.stripeMethods')}</p>
                        <p className="text-xs text-gray-500 mt-0.5">{t('checkout.stripeDescription')}</p>
                      </div>
                    </label>
                    {paymentMethod === 'stripe' && isDesktop && (
                      <div className="mt-2 rounded-lg border border-gray-200 bg-white p-4">
                        {paymentElement()}
                      </div>
                    )}
                  </div>
                ) : stripeUnavailableNote}

                {kustomAvailable && (
                  <Link
                    href={lp('/checkout')}
                    className="block pt-1 text-xs font-medium text-gray-500 underline underline-offset-2 hover:text-gray-800 transition-colors"
                  >
                    {t('checkout.payWithKustomInstead')}
                  </Link>
                )}
              </div>
            </div>

            {/* Error */}
            {errorBox('mt-4')}

            <TermsCheckbox checked={termsAccepted} onChange={onTermsChange} error={termsError} className="mt-4" />

            {/* Submit */}
            <button
              type="submit"
              disabled={previewMode || loading || hasUnavailableItems || personalizationBlocked || noPaymentMethods || stripeSubmitBlocked || shippingBlocksPay || (rcNotConfirmed && quoteLoading)}
              {...hover(motion, 'press')}
              className="w-full mt-5 py-4 text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
            >
              {loading
                ? <><Loader2 className="w-4 h-4 animate-spin" />{t('checkout.processing')}</>
                : <><Lock className="w-4 h-4" />{submitLabel}</>
              }
            </button>
            {previewMode && <MarketPreviewCheckoutNotice className="mt-2" />}
            {hasUnavailableItems && <RemoveUnavailableHint className="mt-2" />}
            {personalizationBlocked && <InvalidPersonalizationHint items={items} className="mt-2" />}
            <CheckoutLegalLine items={items} className="mt-3" />

            <p className="mt-3 text-xs text-gray-400 text-center flex items-center justify-center gap-1">
              <Lock className="w-3 h-3" />
              {t('checkout.allTransactionsSecure')}
            </p>
          </div>
        </div>

        {/* ── MOBILE: payment + submit (shown below form) ── */}
        <div className="lg:hidden px-5 sm:px-8 pb-8">
          <div className="max-w-[540px] mx-auto">
            <h3 className="text-base font-semibold text-gray-900 pt-4 pb-3 border-b border-gray-200 mb-4">{t('checkout.paymentMethod')}</h3>
            <div className="space-y-2.5 mb-5">
              {noPaymentMethods && (
                <div className="p-4 rounded-lg border-2 border-amber-200 bg-amber-50 text-xs text-amber-800">
                  {t('checkout.noPaymentMethods')}
                </div>
              )}
              {codAvailable && (
                <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-colors ${paymentMethod === 'cod' ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
                  <input type="radio" name="payment_mobile" value="cod"
                    checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')}
                    className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500" />
                  <div>
                    <p className="text-sm font-medium text-gray-800">{t('checkout.cashOnDelivery')}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{t('checkout.codDescription')}</p>
                  </div>
                </label>
              )}
              {stripeUnavailableNote}
              {stripeOnly && !isDesktop && paymentElement()}
              {stripeAvailable && !stripeOnly && (
                <div>
                  <label className={`flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-colors ${paymentMethod === 'stripe' ? 'border-blue-500 bg-blue-50/40' : 'border-gray-200 hover:border-gray-300 bg-white'}`}>
                    <input type="radio" name="payment_mobile" value="stripe"
                      checked={paymentMethod === 'stripe'} onChange={() => setPaymentMethod('stripe')}
                      className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500" />
                    <div>
                      <p className="text-sm font-medium text-gray-800">{t('checkout.stripeMethods')}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{t('checkout.stripeDescription')}</p>
                    </div>
                  </label>
                  {paymentMethod === 'stripe' && !isDesktop && (
                    <div className="mt-2 rounded-lg border border-gray-200 bg-white p-3">
                      {paymentElement()}
                    </div>
                  )}
                </div>
              )}
              {kustomAvailable && (
                <Link
                  href={lp('/checkout')}
                  className="block pt-1 text-xs font-medium text-gray-500 underline underline-offset-2 hover:text-gray-800 transition-colors"
                >
                  {t('checkout.payWithKustomInstead')}
                </Link>
              )}
            </div>
            {errorBox('mb-4')}
            <TermsCheckbox checked={termsAccepted} onChange={onTermsChange} error={termsError} className="mb-4" />
            <button
              type="submit"
              disabled={previewMode || loading || hasUnavailableItems || personalizationBlocked || noPaymentMethods || stripeSubmitBlocked || shippingBlocksPay || (rcNotConfirmed && quoteLoading)}
              {...hover(motion, 'press')}
              className="w-full py-4 text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
            >
              {loading
                ? <><Loader2 className="w-4 h-4 animate-spin" />{t('checkout.processing')}</>
                : <><Lock className="w-4 h-4" />{submitLabel}</>
              }
            </button>
            {previewMode && <MarketPreviewCheckoutNotice className="mt-2" />}
            {hasUnavailableItems && <RemoveUnavailableHint className="mt-2" />}
            {personalizationBlocked && <InvalidPersonalizationHint items={items} className="mt-2" />}
            <CheckoutLegalLine items={items} className="mt-3" />
            <p className="mt-3 text-xs text-gray-400 text-center flex items-center justify-center gap-1">
              <Lock className="w-3 h-3" />
              {t('checkout.allTransactionsSecure')}
            </p>
          </div>
        </div>

      </form>
    </>
  );
}

function LoadingState() {
  const t = useTranslations();
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-sm text-gray-400">
      <Loader2 className="w-5 h-5 animate-spin" />
      {t('common.loading')}
    </div>
  );
}

// ── Mode router ────────────────────────────────────────────────────────────────
// Resolves what this store can accept, then picks the checkout mode: Kustom
// (address + payment inside Kustom's iframe) is the default whenever the store
// offers it; `?method=classic` — or a store without Kustom — gets the form
// above. Availability is fetched once here so neither mode flashes the wrong UI.
function CheckoutRouter() {
  const storeSlug = (useParams<{ storeSlug: string }>()?.storeSlug as string) || '';
  const searchParams = useSearchParams();
  const wantsClassic = searchParams.get('method') === 'classic';
  const [availability, setAvailability] = useState<PaymentAvailability | null>(null);
  // Markets app: `kustom_enabled` / currency must reflect the request market.
  const routerMarket = useMarket();
  const routerMarketKey = routerMarket?.key;
  // Market preview: a Kustom session is LIVE-only (the API refuses it), so
  // the preview always shows the classic form with its pay button disabled.
  const previewMode = useMarketPreview();

  // InitiateCheckout for the vendor tags: once per visit of this page, as
  // soon as the cart has loaded with something to buy. Lives in the router so
  // the Kustom checkout and the classic form (and a switch between them)
  // share the one guard.
  const { items: cartItems, loading: cartLoading, total: cartTotal, totalWithTax: cartTotalWithTax, currency: cartCurrency } = useCart();
  const initiateTrackedRef = useRef(false);
  useEffect(() => {
    if (initiateTrackedRef.current || cartLoading) return;
    const lines = availableLines(cartItems);
    if (lines.length === 0) return;
    initiateTrackedRef.current = true;
    trackInitiateCheckout({
      // What the cart shows as payable for the goods (incl. tax when known).
      value: cartTotalWithTax ?? cartTotal,
      currency: cartCurrency,
      items: lines.map((item) => ({
        productId: item.customProductId || item.productId,
        quantity: item.quantity,
        price: item.price,
        name: item.title || item.name,
      })),
    });
    // A/B experiments (M181): a no-op without an exposure in this browser.
    abTrackCheckoutStarted(storeSlug, lines.map((item) => item.customProductId || item.productId));
  }, [cartLoading, cartItems, cartTotal, cartTotalWithTax, cartCurrency, storeSlug]);

  // Store flags of this visit; the payment config part is reloadable
  // (the store's Stripe route can change while the page is open).
  const storeFlagsRef = useRef<StorePaymentFlags | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      // Both reads carry the request market (`?market=`, `&preview=1`), so
      // the API narrows the flags and the config to the methods the market
      // offers (M157); a failed store read falls back to the config alone.
      let flags: StorePaymentFlags = defaultStorePaymentFlags();
      if (storeSlug) {
        try {
          const store = await storefront.getStore(storeSlug, routerMarket) as StorePaymentPayload;
          flags = storePaymentFlags(store);
        } catch { /* ignore */ }
      }
      let config: PaymentConfig | null = null;
      try {
        config = await api<PaymentConfig>(paymentConfigPath(storeSlug, routerMarket), paymentConfigFetchOptions(storeSlug));
      } catch {
        config = null;
      }
      if (cancelled) return;
      storeFlagsRef.current = flags;
      setAvailability(buildAvailability(flags, config));
    }
    init();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `routerMarket` only changes with its key
  }, [storeSlug, routerMarketKey]);

  // Re-read the payment config (no loading state: the form stays). After a
  // MARKET_PAYMENT_METHOD_NOT_ALLOWED refusal the store flags are re-read too
  // and the refused method stays off for the rest of the visit.
  const reloadPaymentConfig = useCallback(async (opts?: { refused?: RefusedClassicMethod }) => {
    let flags = storeFlagsRef.current;
    if (!flags) return;
    const refused = opts?.refused;
    if (refused) {
      let fresh: StorePaymentFlags | null = null;
      if (storeSlug) {
        try {
          fresh = storePaymentFlags(await storefront.getStore(storeSlug, routerMarket) as StorePaymentPayload);
        } catch { /* keep the cached flags minus the refused method */ }
      }
      flags = storeFlagsAfterRefusal(flags, fresh, refused);
      storeFlagsRef.current = flags;
      // Hide the refused method now, even if the config read below fails.
      const hidden = refused === 'cod' ? 'cod' : 'stripe';
      setAvailability((prev) => (prev ? { ...prev, [hidden]: false } : prev));
    }
    const config = await api<PaymentConfig>(paymentConfigPath(storeSlug, routerMarket), paymentConfigFetchOptions(storeSlug));
    setAvailability(buildAvailability(flags, config));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `routerMarket` only changes with its key
  }, [storeSlug, routerMarketKey]);

  if (!availability) return <LoadingState />;

  const classicPossible = classicPossibleFor(availability);
  // `?method=classic` is honoured only when there is something to pay with there.
  const mode = checkoutMode(availability, { wantsClassic, previewMode });

  if (mode === 'kustom') {
    return <KustomCheckout storeSlug={storeSlug} classicAvailable={classicPossible} cardAvailable={availability.stripe} />;
  }
  return <CheckoutForm availability={availability} reloadPaymentConfig={reloadPaymentConfig} />;
}

export default function StoreCheckoutPage() {
  // useSearchParams needs a Suspense boundary on client pages so the static
  // shell can render before the query string is known.
  return (
    <Suspense fallback={<LoadingState />}>
      <CheckoutRouter />
    </Suspense>
  );
}
