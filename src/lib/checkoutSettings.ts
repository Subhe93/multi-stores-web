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
  /** Mandatory terms-acceptance checkbox at the pay button (M190): present
   *  only as true, and only next to valid links and a version. Absent = off. */
  terms_checkbox?: true;
  /** Purchase terms: an absolute https URL or a store-relative path. */
  terms_url?: string;
  /** Privacy policy: same rule. */
  privacy_url?: string;
  /** Returns policy (optional): same rule. */
  refund_url?: string;
  /** Version label of the terms, bumped by the store owner. */
  terms_version?: string;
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

/**
 * Punctuation a link picks up when it is pasted into a chat or a sentence
 * (Latin, Arabic and CJK commas/stops, closing brackets and quotes, an
 * ellipsis) plus invisible marks. Never a character a coupon code is likely
 * to end with (letters, digits, - _ % & + # !).
 */
const COUPON_EDGE_JUNK = /^[\s\u200b-\u200f\u2060\ufeff"'“‘«‹(\[{]+|[\s\u200b-\u200f\u2060\ufeff.,،؛;:)\]}»›"'”’…。、]+$/gu;

/** The code of a `?coupon=` value with link-paste punctuation removed from its edges. */
export function cleanCouponParam(value: string): string {
  let out = value.trim();
  for (let i = 0; i < 2; i += 1) out = out.replace(COUPON_EDGE_JUNK, '');
  return out;
}

const TERMS_RELATIVE_RE = /^\/(?!\/)[A-Za-z0-9/_.~-]{1,199}$/;
const TERMS_LINK_MAX = 500;
const TERMS_VERSION_MAX = 40;

/**
 * A terms / privacy / returns link as the API stores it: an absolute
 * `https://` URL without credentials, or a store-relative path. Anything
 * else is null (mirror of the API's `parseTermsLink`).
 */
export function parseTermsLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const link = value.trim();
  if (!link || link.length > TERMS_LINK_MAX || /\s/.test(link)) return null;
  if (link.startsWith('/')) return TERMS_RELATIVE_RE.test(link) ? link : null;
  if (!/^https:\/\//i.test(link)) return null;
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname ? link : null;
  } catch {
    return null;
  }
}

function parseTermsVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const version = value.trim();
  if (!version || version.length > TERMS_VERSION_MAX || /[\u0000-\u001f\u007f]/.test(version)) return null;
  return version;
}

/**
 * The href of a terms link: an absolute URL as it is, a store-relative path
 * through the storefront's locale / market path builder.
 */
export function resolveTermsLink(url: string, lp: (path: string) => string): string {
  return url.startsWith('/') ? lp(url) : url;
}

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
  // Terms-acceptance checkbox (M190): on only when literally true AND both
  // links and the version are valid, the same rule as the API's read, so the
  // two sides always agree on whether an order needs the acceptance.
  if (raw.terms_checkbox === true) {
    const termsUrl = parseTermsLink(raw.terms_url);
    const privacyUrl = parseTermsLink(raw.privacy_url);
    const version = parseTermsVersion(raw.terms_version);
    if (termsUrl && privacyUrl && version) {
      out.terms_checkbox = true;
      out.terms_url = termsUrl;
      out.privacy_url = privacyUrl;
      out.terms_version = version;
      const refundUrl = parseTermsLink(raw.refund_url);
      if (refundUrl) out.refund_url = refundUrl;
    }
  }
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
    const value = cleanCouponParam(params.get(key) || '');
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
