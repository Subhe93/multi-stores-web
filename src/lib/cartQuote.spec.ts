import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COUPON_BELOW_COST_CODES, buildCartQuoteBody, clientCouponFigures, couponBelowCostCode, defaultQuoteCountry, deliveryQuoteChoice, kustomShippingNoteShown, normalizeCartQuote, quoteTotalBeforeTax, quotedSummaryFigures, shownMethodCost } from './cartQuote';

describe('clientCouponFigures (checkout summary without a quote)', () => {
  it('keeps the client discount, total and free shipping of an accepted coupon', () => {
    expect(clientCouponFigures({ subtotal: 300, total: 210, discount: 90, couponFreeShipping: true, refused: false }))
      .toEqual({ discount: 90, total: 210, freeShipping: true });
  });
  it('a coupon the quote refused (provider-cost floor) shows no discount, no free shipping, the full total', () => {
    expect(clientCouponFigures({ subtotal: 300, total: 210, discount: 90, couponFreeShipping: true, refused: true }))
      .toEqual({ discount: 0, total: 300, freeShipping: false });
  });
});

describe('kustomShippingNoteShown (M182)', () => {
  it('shows "calculated in the checkout" only while the cost is unknown and no coupon makes shipping free', () => {
    expect(kustomShippingNoteShown({ needsShipping: true, shippingCost: null, couponFreeShipping: false })).toBe(true);
    // The shipping row already reads "Free shipping": no contradicting note.
    expect(kustomShippingNoteShown({ needsShipping: true, shippingCost: null, couponFreeShipping: true })).toBe(false);
    expect(kustomShippingNoteShown({ needsShipping: true, shippingCost: 0, couponFreeShipping: false })).toBe(false);
    expect(kustomShippingNoteShown({ needsShipping: false, shippingCost: null, couponFreeShipping: false })).toBe(false);
  });
});

describe('defaultQuoteCountry', () => {
  it('prefers the market first country, then the currency, then the store language', () => {
    expect(defaultQuoteCountry(['se', 'NO'], 'EUR', 'de')).toBe('SE');
    expect(defaultQuoteCountry([], 'SEK', 'en')).toBe('SE');
    expect(defaultQuoteCountry(null, 'EUR', 'de-AT')).toBe('DE');
    expect(defaultQuoteCountry(undefined, 'EUR', undefined)).toBeNull();
  });

  it('uses the store tax country before the language (marketplace EUR + en + tax SE => SE, not GB)', () => {
    expect(defaultQuoteCountry(null, 'EUR', 'en', 'SE')).toBe('SE');
    expect(defaultQuoteCountry([], 'EUR', 'en', 'se')).toBe('SE');
    // Market and currency still come first.
    expect(defaultQuoteCountry(['DE'], 'EUR', 'en', 'SE')).toBe('DE');
    expect(defaultQuoteCountry(null, 'NOK', 'en', 'SE')).toBe('NO');
    // No (or an invalid) tax country: the language as before.
    expect(defaultQuoteCountry(null, 'EUR', 'en', null)).toBe('GB');
    expect(defaultQuoteCountry(null, 'EUR', 'en', 'Sweden')).toBe('GB');
  });

  it("prefers the customer's saved country when the market ships there (or there is no market)", () => {
    expect(defaultQuoteCountry(null, 'EUR', 'en', 'SE', 'fi')).toBe('FI');
    expect(defaultQuoteCountry(['SE', 'NO'], 'SEK', 'sv', 'SE', 'NO')).toBe('NO');
    // Outside the market: the market's first country.
    expect(defaultQuoteCountry(['SE'], 'SEK', 'sv', 'SE', 'DE')).toBe('SE');
    expect(defaultQuoteCountry(null, 'SEK', 'sv', null, '')).toBe('SE');
  });
});

describe('coupon-below-cost translations (checkout shows errors.<code> via useApiError)', () => {
  const LOCALES = ['en', 'ar', 'tr', 'de', 'fr', 'sv'];
  const read = (locale: string) =>
    JSON.parse(readFileSync(fileURLToPath(new URL(`../i18n/messages/${locale}.json`, import.meta.url)), 'utf8')) as Record<string, Record<string, unknown>>;
  it.each(LOCALES)('%s has every code and the cart / banner notes', (locale) => {
    const m = read(locale);
    for (const code of COUPON_BELOW_COST_CODES) {
      expect(typeof m.errors![code]).toBe('string');
      expect(String(m.errors![code]).length).toBeGreaterThan(10);
    }
    expect(m.cart!.couponNotApplicableToItems).toContain('{code}');
    expect(m.product!.couponBelowCost).toContain('{code}');
    expect(typeof m.cart!.estimatedTotal).toBe('string');
    expect(typeof m.cart!.finalTotalAtCheckout).toBe('string');
  });
});

describe('couponBelowCostCode', () => {
  it('recognises the provider-cost floor codes only', () => {
    expect(couponBelowCostCode({ code: 'ORDER_DISCOUNT_BELOW_PROVIDER_COST' })).toBe('ORDER_DISCOUNT_BELOW_PROVIDER_COST');
    expect(couponBelowCostCode({ code: 'PROMOTION_COUPON_BELOW_COST' })).toBe('PROMOTION_COUPON_BELOW_COST');
    expect(couponBelowCostCode({ code: 'PROMOTION_COUPON_INVALID' })).toBeNull();
    expect(couponBelowCostCode(new Error('x'))).toBeNull();
    expect(couponBelowCostCode(null)).toBeNull();
  });
});

describe('buildCartQuoteBody', () => {
  const base = { storeId: 's1', lines: [{ quantity: 1, product_id: 'p1' }], countryCode: 'SE', couponCode: null, locale: 'sv', isCompany: false };
  it('builds the checkout quote body', () => {
    expect(buildCartQuoteBody(base)).toEqual({ store_id: 's1', lines: [{ quantity: 1, product_id: 'p1' }], country_code: 'SE', locale: 'sv' });
  });
  it('adds market, preview, coupon and company; omits lines for the server cart', () => {
    expect(buildCartQuoteBody({ ...base, marketKey: 'se', marketPreview: true, lines: null, couponCode: 'X', isCompany: true })).toEqual({
      store_id: 's1', market_key: 'se', preview: true, country_code: 'SE', coupon_code: 'X', locale: 'sv', buyer_type: 'COMPANY',
    });
  });
  it('QShot hand-off: the leniency flag only when asked for (absent otherwise)', () => {
    expect(buildCartQuoteBody({ ...base, allowIncompletePersonalization: true })).toMatchObject({ allow_incomplete_personalization: true });
    expect(buildCartQuoteBody({ ...base, allowIncompletePersonalization: false })).not.toHaveProperty('allow_incomplete_personalization');
    expect(buildCartQuoteBody(base)).not.toHaveProperty('allow_incomplete_personalization');
  });
});

describe('normalizeCartQuote', () => {
  const ok = { subtotal: '300', shipping_cost: '49', discount_amount: 0, total: 349, currency: 'sek', tax_total: 69.8, tax_lines: [], shipping: { available: true } };
  it('reads the figures (numeric strings included)', () => {
    expect(normalizeCartQuote(ok, 'SEK')).toMatchObject({ subtotal: 300, shippingCost: 49, total: 349, currency: 'SEK', taxPricingMode: 'INCLUSIVE', b2b: null });
  });
  it('is null without a usable shipping quote, on a currency mismatch or a missing amount', () => {
    expect(normalizeCartQuote({ ...ok, shipping: null }, 'SEK')).toBeNull();
    expect(normalizeCartQuote({ ...ok, shipping: { available: false, message: 'x' } }, 'SEK')).toBeNull();
    expect(normalizeCartQuote(ok, 'EUR')).toBeNull();
    expect(normalizeCartQuote({ ...ok, total: undefined }, 'SEK')).toBeNull();
    expect(normalizeCartQuote(null, 'SEK')).toBeNull();
  });
  it('quoteTotalBeforeTax trims float noise', () => {
    expect(quoteTotalBeforeTax({ total: 436.25, taxTotal: 87.25 })).toBe(349);
  });
});

describe('quotedSummaryFigures', () => {
  it('uses the quote subtotal and discount once quoted (exempt or not)', () => {
    expect(quotedSummaryFigures({ subtotal: 320, discount_amount: 32 }, { subtotal: 300, discount: 40 })).toEqual({
      subtotal: 320,
      discount: 32,
    });
    // Decimal strings from the API.
    expect(quotedSummaryFigures({ subtotal: '320.50', discount_amount: '0' }, { subtotal: 300, discount: 40 })).toEqual({
      subtotal: 320.5,
      discount: 0,
    });
  });
  it('falls back to the client figures without a quote or a usable amount', () => {
    expect(quotedSummaryFigures(null, { subtotal: 300, discount: 40 })).toEqual({ subtotal: 300, discount: 40 });
    expect(quotedSummaryFigures({ subtotal: undefined, discount_amount: 'x' }, { subtotal: 300, discount: 40 })).toEqual({
      subtotal: 300,
      discount: 40,
    });
  });
});

// Cart of services / digital products only: the quote carries
// `requires_shipping: false` and the cart hides its shipping row.
describe('normalizeCartQuote requires_shipping', () => {
  const ok = { subtotal: 300, shipping_cost: 0, discount_amount: 0, total: 300, currency: 'SEK', tax_lines: [], shipping: { available: true, cost: 0, methods: [] } };
  it('keeps the flag only for the literal false', () => {
    expect(normalizeCartQuote({ ...ok, requires_shipping: false }, 'SEK')).toMatchObject({ requiresShipping: false, shippingCost: 0, total: 300 });
  });
  it('a quote that ships (or from an older API) has no key at all', () => {
    for (const quote of [ok, { ...ok, requires_shipping: true }, { ...ok, requires_shipping: null }]) {
      expect(normalizeCartQuote(quote, 'SEK')).not.toHaveProperty('requiresShipping');
    }
  });
});

describe('deliveryQuoteChoice (M177 step 2: the cart shows the cheapest DELIVERY method)', () => {
  const pickup = { id: 'pickup', type: 'PICKUP', cost: 0 };
  const postal = { id: 'postal', type: 'DELIVERY', cost: 69 };
  const express = { id: 'express', type: 'DELIVERY', cost: 129 };
  const raw = (methods: unknown[], method: unknown, over: Record<string, unknown> = {}) => ({
    shipping: { available: true, methods, method, ...over },
  });

  it('keeps a quote whose default already is the cheapest delivery', () => {
    expect(deliveryQuoteChoice(raw([postal, express], postal))).toEqual({ kind: 'keep' });
  });
  it('asks again for the cheapest delivery when a cheaper pickup is the default', () => {
    expect(deliveryQuoteChoice(raw([express, postal, pickup], pickup))).toEqual({ kind: 'requote', methodId: 'postal' });
    // Ties keep the first delivery method.
    const twin = { id: 'twin', type: 'DELIVERY', cost: 69 };
    expect(deliveryQuoteChoice(raw([pickup, postal, twin], pickup))).toEqual({ kind: 'requote', methodId: 'postal' });
  });
  it('keeps a pickup default that costs the same as the cheapest delivery', () => {
    const free = { id: 'free', type: 'DELIVERY', cost: 0 };
    expect(deliveryQuoteChoice(raw([pickup, free], pickup))).toEqual({ kind: 'keep' });
  });
  it('no delivery method: no figure', () => {
    expect(deliveryQuoteChoice(raw([pickup], pickup))).toEqual({ kind: 'none' });
    expect(deliveryQuoteChoice(raw([{ id: 'x', type: 'DELIVERY', cost: 'abc' }], pickup))).toEqual({ kind: 'none' });
  });
  it('keeps what it cannot judge: no methods, unavailable, malformed', () => {
    expect(deliveryQuoteChoice(raw([], null))).toEqual({ kind: 'keep' });
    expect(deliveryQuoteChoice(raw([pickup], pickup, { available: false }))).toEqual({ kind: 'keep' });
    expect(deliveryQuoteChoice(null)).toEqual({ kind: 'keep' });
    expect(deliveryQuoteChoice({})).toEqual({ kind: 'keep' });
  });
  it('a missing default method asks for the cheapest delivery', () => {
    expect(deliveryQuoteChoice(raw([postal], null))).toEqual({ kind: 'requote', methodId: 'postal' });
  });
});

describe('shownMethodCost', () => {
  it('every method row is free under a free-shipping coupon', () => {
    expect(shownMethodCost(49, true)).toBe(0);
    expect(shownMethodCost(199, true)).toBe(0);
    expect(shownMethodCost(0, true)).toBe(0);
  });
  it('keeps the method price otherwise', () => {
    expect(shownMethodCost(49, false)).toBe(49);
    expect(shownMethodCost(0, false)).toBe(0);
  });
});
