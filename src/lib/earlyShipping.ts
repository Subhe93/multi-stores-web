// ── Early shipping line (M177 step 2, pure helpers) ─────────────────────────
// The product page can show "+ shipping <amount>" / "Free shipping" on each
// variant card and next to the buy button (store switch
// `checkout_settings.show_shipping_early`, default off). The figure is NOT
// computed here: POST /shipping/early-cost prices it on the server with the
// checkout formula (ShippingService.quoteZone), for the same destination
// country and market the cart quote uses (`defaultQuoteCountry` +
// `marketBody`, see lib/cartQuote.ts). These helpers only decide when a
// figure may be shown and build / read the request. No React (vitest `unit`).
//
// The server prices a cart that holds ONLY the shown product line, and keeps
// DELIVERY methods only (the cheapest one). Checkout prices the whole cart,
// so the line is hidden as soon as the cart holds anything (`cartEmpty`).

import { marketBody } from './market';

/** The server prices at most this many scenarios per request. */
export const EARLY_SHIPPING_MAX_SCENARIOS = 24;

/** One priced case: `itemCount` units for a line total of `subtotal` (shown currency). */
export interface EarlyShippingScenario {
  itemCount: number;
  subtotal: number;
}

/** Everything that can forbid the line; see `earlyShippingEligible`. */
export interface EarlyShippingGate {
  /** The store switch (`show_shipping_early === true`). */
  enabled: boolean;
  storeId: string | null;
  /** Default destination of the cart quote (ISO2), null when unknown. */
  country: string | null;
  /** False while the default country is still being resolved. */
  countryDone: boolean;
  /** Region picker choice (ISO2), null when none. */
  preferredCountry: string | null;
  /** Store tax pricing mode; only 'INCLUSIVE' shows a figure. */
  pricingMode: string | null;
  isCompany: boolean;
  /** The applied coupon grants free shipping (checkout would charge 0). */
  couponFreeShipping: boolean;
  needsShipping: boolean;
  /**
   * The cart holds no line (and is not loading). With lines in it checkout
   * prices them together with this product (unit count, subtotal against the
   * free threshold, other shipping profiles), so a figure for this product
   * alone could be contradicted.
   */
  cartEmpty: boolean;
}

const iso2 = (v: string | null | undefined): string | null => {
  const s = (v ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(s) ? s : null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Whether a figure may be shown at all. False whenever checkout could show
 * another amount for the default country: the country is unknown or the
 * visitor chose another one, the store prices exclusive of tax or the
 * company (net) view is on (the figure would not match the shown prices),
 * a coupon already makes shipping free, or the cart already holds lines.
 */
export function earlyShippingEligible(g: EarlyShippingGate): boolean {
  if (!g.enabled || !g.needsShipping) return false;
  if (!g.storeId) return false;
  if (!g.countryDone) return false;
  const country = iso2(g.country);
  if (!country) return false;
  if (g.preferredCountry) {
    if (iso2(g.preferredCountry) !== country) return false;
  }
  if (g.pricingMode !== 'INCLUSIVE') return false;
  if (g.isCompany) return false;
  if (g.couponFreeShipping) return false;
  if (!g.cartEmpty) return false;
  return true;
}

/** What one request is made for (everything but the scenarios). */
export interface EarlyShippingTarget {
  storeId: string;
  marketKey?: string | null;
  preview?: boolean;
  productId: string;
  /** ISO2. */
  country: string;
}

/** Scenario as sent: whole units (at least 1) and a 2-decimal subtotal; null when unusable. */
export function normalizeEarlyShippingScenario(s: EarlyShippingScenario | null | undefined): EarlyShippingScenario | null {
  if (!s) return null;
  const itemCount = Math.floor(Number(s.itemCount));
  const subtotal = round2(Number(s.subtotal));
  if (!Number.isFinite(itemCount) || itemCount < 1 || itemCount > 9999) return null;
  if (!Number.isFinite(subtotal) || subtotal < 0) return null;
  return { itemCount, subtotal };
}

/** Requests with the same group key travel in one POST. */
export function earlyShippingGroupKey(p: EarlyShippingTarget): string {
  return JSON.stringify([p.storeId, p.marketKey ?? '', p.preview === true, p.productId, p.country.toUpperCase()]);
}

/** Cache key of one scenario for one target. */
export function earlyShippingKey(p: EarlyShippingTarget, s: EarlyShippingScenario): string {
  return `${earlyShippingGroupKey(p)}|${s.itemCount}|${round2(s.subtotal).toFixed(2)}`;
}

/**
 * Body of POST /shipping/early-cost. Store, market and country travel the
 * same way as in the cart quote body (`buildCartQuoteBody`), so both are
 * priced for the same destination in the same currency.
 */
export function buildEarlyShippingBody(p: EarlyShippingTarget, scenarios: readonly EarlyShippingScenario[]): Record<string, unknown> {
  return {
    store_id: p.storeId,
    ...marketBody(p.marketKey ? { key: p.marketKey, preview: p.preview } : null),
    product_id: p.productId,
    country_code: p.country.toUpperCase(),
    scenarios: scenarios.map((s) => ({ item_count: s.itemCount, subtotal: round2(s.subtotal) })),
  };
}

/**
 * The `costs` of the answer, index-aligned with the sent scenarios. A
 * missing, non-finite or negative entry is null (show nothing); an answer of
 * another length cannot be matched to the scenarios, so it is all null.
 */
export function normalizeEarlyShippingCosts(raw: unknown, count: number): (number | null)[] {
  const none = (): (number | null)[] => Array.from({ length: count }, () => null);
  if (!raw || typeof raw !== 'object') return none();
  const costs = (raw as { costs?: unknown }).costs;
  if (!Array.isArray(costs) || costs.length !== count) return none();
  return costs.map((c) => (typeof c === 'number' && Number.isFinite(c) && c >= 0 ? c : null));
}

/**
 * Scenario of a variant card that is not the current selection: its own
 * price times the page quantity. Null (no line) when the card has no price
 * or shows a "from" price, because the real line total is then unknown. Also
 * null while a personalization option adds to the unit price
 * (`personalizationDelta` non-zero): the card price does not carry it, and
 * the line total after selecting the card would.
 */
export function cardScenario(
  priced: { price: number; from: boolean } | null | undefined,
  quantity: number,
  personalizationDelta = 0,
): EarlyShippingScenario | null {
  if (!priced || priced.from) return null;
  if (personalizationDelta !== 0) return null;
  return normalizeEarlyShippingScenario({ itemCount: quantity, subtotal: priced.price * quantity });
}
