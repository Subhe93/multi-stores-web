// ── Store checkout settings (M5 W2-A, M5-PLAN §4 M5.1) ───────────────────────
// Mirror of `multi-stores-api/src/modules/stores/checkout-settings.ts`. The
// storefront payload carries a `checkout` block only when the merchant
// overrode a default; everything else (and every store that never touched the
// setting) resolves to DEFAULT_CHECKOUT_SETTINGS, which is today's behaviour.

import { normalizeExternalReturn } from './externalReturn';

export const AFTER_ADD_TO_CART = ['stay', 'cart', 'checkout'] as const;
export type AfterAddToCart = (typeof AFTER_ADD_TO_CART)[number];

export interface CheckoutSettings {
  /** Where the shopper goes after "add to cart" (`stay` = confirmation toast). */
  after_add_to_cart: AfterAddToCart;
  /** Whether the checkout form requires a phone number. */
  phone_required: boolean;
  /** Pay button label per locale; null = the translated default. */
  pay_button_label: Record<string, string> | null;
  /** Query keys that carry a coupon code on any store URL. */
  coupon_param: string[];
  /** Apply a coupon found in the URL automatically. */
  coupon_autoapply: boolean;
  // External site return (headless booking P3). Present only when the store
  // has a valid external site; absent keys mean today's behaviour.
  /** The store's own website (https, exact host). */
  external_site_url?: string | null;
  /** After-payment target on that site; may carry `{order_number}`. */
  return_url?: string | null;
  /** `button` (default) or `auto` (countdown redirect after a paid order). */
  return_mode?: 'button' | 'auto';
  /** "Back to site" label per locale; null = translated default. */
  back_label?: Record<string, string> | null;
  /** Focused storefront (src/lib/focusedStorefront.ts): present (true) only
   *  when the store turned it on and has a valid external site. */
  external_focus?: boolean;
  /** Return button label per locale, used only by the "back to the site"
   *  button of the paid confirmation; absent = `back_label`, then the
   *  translated default. Present only next to a valid external site. */
  return_label?: Record<string, string> | null;
  /** Store without customer accounts: present (true) only when the store
   *  turned it on. Independent of the external site. */
  no_customer_accounts?: boolean;
  /** Kustom checkout heading logo: present only as `swish` or `none`;
   *  absent = Klarna (today's heading). */
  checkout_badge?: 'swish' | 'none';
  /** One line under that heading per locale; absent = no line. */
  checkout_note?: Record<string, string> | null;
  /** Shipping cost shown early on the product page (M177 step 2): present
   *  only as true; absent = off, and the storefront renders as before. */
  show_shipping_early?: boolean;
  /** Look of the focused product page: present only as `goods`, next to a
   *  valid external site; absent = the booking look. */
  focus_product_layout?: 'goods';
  /** Terms / returns / privacy line at the checkout pay button: present only
   *  as true; absent = no line. Independent of the external site. */
  checkout_legal_links?: true;
}

export const DEFAULT_CHECKOUT_SETTINGS: Readonly<CheckoutSettings> = Object.freeze({
  after_add_to_cart: 'stay',
  phone_required: false,
  pay_button_label: null,
  coupon_param: ['coupon'],
  coupon_autoapply: false,
});

const COUPON_PARAM_RE = /^[A-Za-z0-9_-]+$/;
// Coupon codes are short identifiers; anything longer is noise from the URL.
const MAX_COUPON_CODE_LENGTH = 64;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Coerce the `checkout` block of `storefront.getStore`. Missing / malformed
 * input (and every unknown key) yields the defaults, so a store without the
 * block behaves exactly as before.
 */
export function normalizeCheckoutSettings(raw: unknown): CheckoutSettings {
  const out: CheckoutSettings = { ...DEFAULT_CHECKOUT_SETTINGS, coupon_param: [...DEFAULT_CHECKOUT_SETTINGS.coupon_param] };
  if (!isPlainObject(raw)) return out;
  if ((AFTER_ADD_TO_CART as readonly string[]).includes(raw.after_add_to_cart as string)) {
    out.after_add_to_cart = raw.after_add_to_cart as AfterAddToCart;
  }
  if (typeof raw.phone_required === 'boolean') out.phone_required = raw.phone_required;
  if (typeof raw.coupon_autoapply === 'boolean') out.coupon_autoapply = raw.coupon_autoapply;
  if (isPlainObject(raw.pay_button_label)) {
    const labels: Record<string, string> = {};
    for (const [locale, label] of Object.entries(raw.pay_button_label)) {
      if (typeof label === 'string' && label.trim()) labels[locale] = label.trim();
    }
    if (Object.keys(labels).length) out.pay_button_label = labels;
  }
  if (Array.isArray(raw.coupon_param)) {
    const keys = raw.coupon_param.filter((k): k is string => typeof k === 'string' && COUPON_PARAM_RE.test(k));
    if (keys.length) out.coupon_param = keys;
  }
  // Store without customer accounts: only when literally true, so every other
  // store keeps the exact previous shape. Works without an external site.
  if (raw.no_customer_accounts === true) out.no_customer_accounts = true;
  // Early shipping line (M177): only when literally true, same reason.
  if (raw.show_shipping_early === true) out.show_shipping_early = true;
  // Legal links line at the pay button: only when literally true, same reason.
  if (raw.checkout_legal_links === true) out.checkout_legal_links = true;
  // Checkout heading logo and note: only when set, so every other store
  // keeps the exact previous shape (and today's Klarna heading).
  if (raw.checkout_badge === 'swish' || raw.checkout_badge === 'none') out.checkout_badge = raw.checkout_badge;
  if (isPlainObject(raw.checkout_note)) {
    const notes: Record<string, string> = {};
    for (const [locale, note] of Object.entries(raw.checkout_note)) {
      if (typeof note === 'string' && note.trim()) notes[locale] = note.trim();
    }
    if (Object.keys(notes).length) out.checkout_note = notes;
  }
  // Re-checked here as well (R-D4): an invalid site drops all four keys.
  const external = normalizeExternalReturn(raw);
  if (external) {
    Object.assign(out, external);
    // Focused storefront: only next to a valid site, and only when true, so
    // every other store keeps the exact previous shape.
    if (raw.external_focus === true) out.external_focus = true;
    // Goods look of the focused product page; anything else = booking look.
    if (raw.focus_product_layout === 'goods') out.focus_product_layout = 'goods';
  }
  return out;
}

/**
 * The pay button label for `locale`, or null to use the translated default.
 * Falls back from a regional tag (`sv-SE`) to its language (`sv`); never to
 * another language, so a label the merchant wrote in Swedish does not show
 * on the English checkout.
 */
export function resolvePayButtonLabel(settings: CheckoutSettings | null | undefined, locale: string): string | null {
  return pickLocaleLabel(settings?.pay_button_label, locale);
}

/** The checkout heading note for `locale` (same fallback as the pay label). */
export function resolveCheckoutNote(settings: CheckoutSettings | null | undefined, locale: string): string | null {
  return pickLocaleLabel(settings?.checkout_note, locale);
}

function pickLocaleLabel(labels: Record<string, string> | null | undefined, locale: string): string | null {
  if (!labels) return null;
  const exact = labels[locale];
  if (exact) return exact;
  const language = locale.split('-')[0]!;
  return labels[language] || null;
}

/**
 * Reads a coupon code from `search` (the URL query) using the store's
 * `coupon_param` keys. Returns the code and the query string with every
 * coupon key removed (what the URL is rewritten to), or null when none of
 * the keys is present / the value is unusable. The first key in
 * `coupon_param` order wins when several are present.
 */
export function captureCouponFromSearch(
  search: string,
  settings: Pick<CheckoutSettings, 'coupon_param' | 'coupon_autoapply'>,
): { code: string; search: string } | null {
  if (!settings.coupon_autoapply || !search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  let code: string | null = null;
  let seen = false;
  for (const key of settings.coupon_param) {
    if (!params.has(key)) continue;
    seen = true;
    const value = (params.get(key) || '').trim();
    params.delete(key);
    if (!code && value && value.length <= MAX_COUPON_CODE_LENGTH) code = value;
  }
  if (!seen || !code) return null;
  const rest = params.toString();
  return { code, search: rest ? `?${rest}` : '' };
}

/** localStorage key of the coupon waiting to be applied, per store. */
export function pendingCouponStorageKey(storeId: string | undefined): string {
  return `ms_pending_coupon:${storeId || 'store'}`;
}

/** The notice the cart / checkout shows after an automatic coupon attempt. */
export interface CouponAutoApplyNotice {
  code: string;
  /** `pending` = captured, waiting for a cart line to validate against. */
  status: 'pending' | 'applied' | 'invalid';
}

/**
 * Store without customer accounts: the guest checkout found an account for
 * the email (AUTH_EMAIL_EXISTS) that the buyer never received a password
 * for, so "log in" is a dead end and the checkout offers "choose a password"
 * instead. False for every store without the option.
 */
export function guestEmailExistsNeedsPasswordSetup(
  code: string | null | undefined,
  settings: Pick<CheckoutSettings, 'no_customer_accounts'>,
): boolean {
  return code === 'AUTH_EMAIL_EXISTS' && settings.no_customer_accounts === true;
}
