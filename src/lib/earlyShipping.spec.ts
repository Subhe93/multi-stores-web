import { describe, expect, it } from 'vitest';
import {
  buildEarlyShippingBody,
  cardScenario,
  earlyShippingEligible,
  earlyShippingGroupKey,
  earlyShippingKey,
  normalizeEarlyShippingCosts,
  normalizeEarlyShippingScenario,
  type EarlyShippingGate,
} from './earlyShipping';
import { buildCartQuoteBody, defaultQuoteCountry } from './cartQuote';
import ar from '../i18n/messages/ar.json';
import de from '../i18n/messages/de.json';
import en from '../i18n/messages/en.json';
import fr from '../i18n/messages/fr.json';
import ku from '../i18n/messages/ku.json';
import sv from '../i18n/messages/sv.json';
import tr from '../i18n/messages/tr.json';

// M177 step 2: when the early shipping line may be shown, and how its
// request is built. The amount itself is priced by the API.

const OPEN: EarlyShippingGate = {
  enabled: true,
  storeId: 's1',
  country: 'SE',
  countryDone: true,
  preferredCountry: null,
  pricingMode: 'INCLUSIVE',
  isCompany: false,
  couponFreeShipping: false,
  needsShipping: true,
  cartEmpty: true,
};

describe('earlyShippingEligible', () => {
  it('shows for an inclusive store with a known default country', () => {
    expect(earlyShippingEligible(OPEN)).toBe(true);
    expect(earlyShippingEligible({ ...OPEN, country: 'se' })).toBe(true);
    // The region picker agreeing with the default country changes nothing.
    expect(earlyShippingEligible({ ...OPEN, preferredCountry: 'se' })).toBe(true);
  });

  const closed: [string, Partial<EarlyShippingGate>][] = [
    ['switch off', { enabled: false }],
    ['no store id', { storeId: null }],
    ['country unknown', { country: null }],
    ['country not ISO2', { country: 'SWE' }],
    ['country still resolving', { countryDone: false }],
    ['visitor chose another country', { preferredCountry: 'NO' }],
    ['exclusive pricing', { pricingMode: 'EXCLUSIVE' }],
    ['no tax config', { pricingMode: null }],
    ['company view', { isCompany: true }],
    ['free-shipping coupon applied', { couponFreeShipping: true }],
    ['product without shipping', { needsShipping: false }],
    // Checkout prices the whole cart: 49 + 20 x 2 units, or free above the
    // threshold, or another profile's cost. Never the product alone.
    ['the cart already holds lines', { cartEmpty: false }],
  ];
  for (const [name, patch] of closed) {
    it(`hidden: ${name}`, () => {
      expect(earlyShippingEligible({ ...OPEN, ...patch })).toBe(false);
    });
  }
});

describe('scenario and keys', () => {
  it('normalizes units and rounds the subtotal to 2 decimals', () => {
    expect(normalizeEarlyShippingScenario({ itemCount: 2, subtotal: 199.999 })).toEqual({ itemCount: 2, subtotal: 200 });
    expect(normalizeEarlyShippingScenario({ itemCount: 1, subtotal: 0.1 + 0.2 })).toEqual({ itemCount: 1, subtotal: 0.3 });
    expect(normalizeEarlyShippingScenario({ itemCount: 0, subtotal: 10 })).toBeNull();
    expect(normalizeEarlyShippingScenario({ itemCount: 1, subtotal: -1 })).toBeNull();
    expect(normalizeEarlyShippingScenario({ itemCount: 1, subtotal: Number.NaN })).toBeNull();
    expect(normalizeEarlyShippingScenario({ itemCount: 10000, subtotal: 1 })).toBeNull();
    expect(normalizeEarlyShippingScenario(null)).toBeNull();
  });

  it('the key separates store, market, preview, product, country, quantity and subtotal', () => {
    const base = { storeId: 's1', marketKey: 'se', preview: false, productId: 'p1', country: 'SE' };
    const s = { itemCount: 1, subtotal: 199 };
    const key = earlyShippingKey(base, s);
    expect(earlyShippingKey({ ...base, country: 'se' }, { itemCount: 1, subtotal: 199.001 })).toBe(key);
    const others = [
      earlyShippingKey({ ...base, storeId: 's2' }, s),
      earlyShippingKey({ ...base, marketKey: 'no' }, s),
      earlyShippingKey({ ...base, marketKey: null }, s),
      earlyShippingKey({ ...base, preview: true }, s),
      earlyShippingKey({ ...base, productId: 'p2' }, s),
      earlyShippingKey({ ...base, country: 'NO' }, s),
      earlyShippingKey(base, { itemCount: 2, subtotal: 199 }),
      earlyShippingKey(base, { itemCount: 1, subtotal: 199.01 }),
    ];
    expect(new Set([key, ...others]).size).toBe(others.length + 1);
    // One request per store / market / product / country, whatever the scenario.
    expect(earlyShippingGroupKey(base)).toBe(earlyShippingGroupKey({ ...base, country: 'se' }));
    expect(earlyShippingGroupKey(base)).not.toBe(earlyShippingGroupKey({ ...base, productId: 'p2' }));
  });

  it('cardScenario: price x quantity, nothing for a "from" or missing price', () => {
    expect(cardScenario({ price: 199, from: false }, 2)).toEqual({ itemCount: 2, subtotal: 398 });
    expect(cardScenario({ price: 19.99, from: false }, 3)).toEqual({ itemCount: 3, subtotal: 59.97 });
    expect(cardScenario({ price: 199, from: true }, 1)).toBeNull();
    expect(cardScenario(null, 1)).toBeNull();
    expect(cardScenario({ price: 199, from: false }, 0)).toBeNull();
  });
});

describe('cardScenario with a personalization price', () => {
  it('no line on a non-selected card while an option adds to the unit price', () => {
    // 380 < 399 would say "paid", but selecting the card gives 380 + 30 = 410 (free).
    expect(cardScenario({ price: 380, from: false }, 1, 30)).toBeNull();
    expect(cardScenario({ price: 380, from: false }, 1, -5)).toBeNull();
    expect(cardScenario({ price: 380, from: false }, 2, 0)).toEqual({ itemCount: 2, subtotal: 760 });
  });
});

describe('request body', () => {
  it('carries the product, the destination and the scenarios', () => {
    expect(
      buildEarlyShippingBody({ storeId: 's1', productId: 'p1', country: 'se' }, [
        { itemCount: 1, subtotal: 199 },
        { itemCount: 2, subtotal: 358.2 },
      ]),
    ).toEqual({
      store_id: 's1',
      product_id: 'p1',
      country_code: 'SE',
      scenarios: [
        { item_count: 1, subtotal: 199 },
        { item_count: 2, subtotal: 358.2 },
      ],
    });
  });

  it('adds the market key, and preview only on a preview host', () => {
    const s = [{ itemCount: 1, subtotal: 10 }];
    expect(buildEarlyShippingBody({ storeId: 's1', marketKey: 'se', productId: 'p1', country: 'SE' }, s)).toMatchObject({ market_key: 'se' });
    expect(buildEarlyShippingBody({ storeId: 's1', marketKey: 'se', productId: 'p1', country: 'SE' }, s)).not.toHaveProperty('preview');
    expect(buildEarlyShippingBody({ storeId: 's1', marketKey: 'se', preview: true, productId: 'p1', country: 'SE' }, s)).toMatchObject({
      market_key: 'se',
      preview: true,
    });
    expect(buildEarlyShippingBody({ storeId: 's1', preview: true, productId: 'p1', country: 'SE' }, s)).not.toHaveProperty('preview');
  });

  // Parity with the cart quote (POST /orders/quote, the checkout price path):
  // the early line asks for the same store, market, preview flag and
  // destination country, so the server prices both for the same zone and
  // currency. The formula itself is shared on the server (quoteZone).
  it('targets the same store, market and country as the cart quote body', () => {
    const cases = [
      { marketCountries: ['SE', 'NO'], currency: 'SEK', locale: 'sv', marketKey: 'se', preview: false },
      { marketCountries: ['DE'], currency: 'EUR', locale: 'de', marketKey: 'eu', preview: true },
      { marketCountries: null, currency: 'SEK', locale: 'en', marketKey: undefined, preview: false },
      { marketCountries: null, currency: 'EUR', locale: 'fr', marketKey: undefined, preview: false },
    ];
    for (const c of cases) {
      const country = defaultQuoteCountry(c.marketCountries, c.currency, c.locale)!;
      expect(country).toBeTruthy();
      const cart = buildCartQuoteBody({
        storeId: 's1', marketKey: c.marketKey, marketPreview: c.preview, lines: [{ quantity: 2, product_id: 'p1' }],
        countryCode: country, couponCode: null, locale: c.locale, isCompany: false,
      });
      const early = buildEarlyShippingBody(
        { storeId: 's1', marketKey: c.marketKey, preview: c.preview, productId: 'p1', country },
        [{ itemCount: 2, subtotal: 398 }],
      );
      const target = (b: Record<string, unknown>) => ({
        store_id: b.store_id, market_key: b.market_key, preview: b.preview, country_code: b.country_code,
      });
      expect(target(early)).toEqual(target(cart));
    }
  });
});

describe('normalizeEarlyShippingCosts', () => {
  it('keeps finite non-negative numbers, index-aligned', () => {
    expect(normalizeEarlyShippingCosts({ costs: [69, 0, null, 49.5] }, 4)).toEqual([69, 0, null, 49.5]);
  });
  it('turns unusable entries into null', () => {
    expect(normalizeEarlyShippingCosts({ costs: [-1, '69', Number.NaN, Infinity, undefined] }, 5)).toEqual([null, null, null, null, null]);
  });
  it('a length mismatch or a malformed answer is all null', () => {
    expect(normalizeEarlyShippingCosts({ costs: [69] }, 2)).toEqual([null, null]);
    expect(normalizeEarlyShippingCosts({ costs: [69, 0, 0] }, 2)).toEqual([null, null]);
    expect(normalizeEarlyShippingCosts(null, 2)).toEqual([null, null]);
    expect(normalizeEarlyShippingCosts({}, 1)).toEqual([null]);
    expect(normalizeEarlyShippingCosts([69], 1)).toEqual([null]);
  });
});

describe('messages', () => {
  const LOCALES: Record<string, { product: Record<string, unknown> }> = { ar, de, en, fr, ku, sv, tr } as never;
  for (const [locale, messages] of Object.entries(LOCALES)) {
    it(`${locale} has both lines, the paid one with {amount}`, () => {
      const cost = messages.product.earlyShippingCost;
      const free = messages.product.earlyShippingFree;
      expect(typeof cost).toBe('string');
      expect(cost as string).toContain('{amount}');
      expect(typeof free).toBe('string');
      expect((free as string).trim()).not.toBe('');
      expect(free as string).not.toContain('{');
    });
  }
});
