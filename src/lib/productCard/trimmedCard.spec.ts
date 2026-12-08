import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storefront } from '@/lib/api';
import { listingProjector, toListingCard, type StorefrontProductRow } from '@/lib/listing';
import { explorerPageParams, loadExplorerPage } from '@/lib/listingFilters/explorer';
import { EMPTY_FILTERS } from '@/lib/listingFilters/query';
import { loadListing } from '@/lib/listingLoad';
import { normalizeStoreApps } from '@/lib/storeApps';
import { cardOptionLabels, toCardExtras, type CardSourceRow } from './model';
import { cardSizes, cardSwatches } from './options';
import { cardPayloadOf, cardQuery, hasSupplierSync, readProductCard, resolveProductCard, unpagedLimitQuery, UNPAGED_LIST_LIMIT } from './settings';
import { cardStock } from './stock';
import { cardExtrasFromSummary } from './summary';

// Trimmed product card (`card=2`) of a store with the supplier_sync app
// (plans/namez-business/LISTING-FIX-DESIGN.md, 7.3; tests I7 and the web
// half of P6).
//
// Two halves:
// - isolation: a store WITHOUT the app sends the requests of before and
//   builds the card model of before;
// - the gated store: its requests carry `card=2` and always a `limit`, and
//   the card model read from `card_summary` equals the one computed from
//   the `card=1` row of the same product.

let urls: string[];
let total = 0;

beforeEach(() => {
  urls = [];
  total = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      urls.push(url);
      const paged = /[?&]page=/.test(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: paged ? { items: [], total, page: 1, limit: 60, has_more: false } : [] }),
      } as Response;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const path = (u: string) => u.replace(/^.*\/storefront/, '');

const CUSTOMIZATIONS = { product: { card: { swatches: true } } };
const APPS_ON = { supplier_sync: { enabled: true } };
/** Every other app on, supplier_sync absent or not in effect. */
const APPS_OFF: unknown[] = [
  undefined,
  null,
  {},
  { markets: { enabled: true }, b2b: { enabled: true, settings: {} }, ab_testing: { enabled: true } },
  { supplier_sync: { enabled: false } },
  { supplier_sync: true },
  { supplier_sync: { enabled: 'true' } },
  ['supplier_sync'],
  'supplier_sync',
];

describe('store without supplier_sync: settings and requests are unchanged', () => {
  it('readProductCard returns the resolved object, with no payload key', () => {
    const plain = resolveProductCard(CUSTOMIZATIONS.product.card);
    for (const apps of APPS_OFF) {
      const got = readProductCard(CUSTOMIZATIONS, apps);
      expect(got).toEqual(plain);
      expect(got).not.toHaveProperty('payload');
      expect(JSON.stringify(got)).toBe(JSON.stringify(plain));
      expect(hasSupplierSync(apps)).toBe(false);
      expect(unpagedLimitQuery(apps)).toEqual({});
      expect(cardQuery(got)).toEqual({ card: '1' });
    }
    // One argument, as every call site wrote it before.
    expect(JSON.stringify(readProductCard(CUSTOMIZATIONS))).toBe(JSON.stringify(plain));
    // A store without card settings has none with or without the app.
    expect(readProductCard({}, APPS_ON)).toBeNull();
    expect(readProductCard({ product: {} }, {})).toBeNull();
    expect(cardQuery(null)).toEqual({});
  });

  it('full list, paged list and filtered list write the URLs of before', async () => {
    const settings = readProductCard(CUSTOMIZATIONS, {});
    await storefront.getProducts('demo', { locale: 'sv', limit: '8', ...cardQuery(settings) }, 'se');
    await storefront.getProducts('demo', { featured: 'true', locale: 'sv', ...cardQuery(settings), ...unpagedLimitQuery({}) }, 'se');
    await storefront.getProducts('demo', { featured: 'true', locale: 'sv', ...cardQuery(null), ...unpagedLimitQuery(undefined) });
    await storefront.getProductsPage('demo', { locale: 'sv', page: 2, limit: 60, ...cardQuery(settings) }, 'se');
    await storefront.getProductsPage(
      'demo',
      explorerPageParams({ locale: 'sv', baseCollection: 'herr', state: { ...EMPTY_FILTERS, color: ['röd'] }, card: true, page: 1, limit: 24 }),
    );
    await storefront.getProductsPage('demo', explorerPageParams({ locale: 'sv', state: EMPTY_FILTERS, card: false, page: 1, limit: 24 }));
    expect(urls.map(path)).toEqual([
      '/demo/products?locale=sv&limit=8&card=1&market=se',
      '/demo/products?featured=true&locale=sv&card=1&market=se',
      '/demo/products?featured=true&locale=sv',
      '/demo/products?locale=sv&page=2&limit=60&card=1&market=se',
      '/demo/products?locale=sv&creator_category=herr&page=1&limit=24&card=1&color=r%C3%B6d&facets=1',
      '/demo/products?locale=sv&page=1&limit=24&facets=1',
    ]);
  });

  it('a listing route sends the probe and the full request of before (small catalogue)', async () => {
    total = 12;
    const queryParams: Record<string, string> = { locale: 'sv', creator_category: 'herr' };
    Object.assign(queryParams, cardQuery(readProductCard(CUSTOMIZATIONS, {})));
    Object.assign(queryParams, unpagedLimitQuery({}));
    expect(queryParams).toEqual({ locale: 'sv', creator_category: 'herr', card: '1' });
    const res = await loadListing('demo', { queryParams });
    expect(res.mode).toBe('legacy');
    expect(urls.map(path)).toEqual([
      '/demo/products?locale=sv&creator_category=herr&page=1&limit=1',
      '/demo/products?locale=sv&creator_category=herr&card=1',
    ]);
  });

  it('a listing route sends the probe and the first page of before (large catalogue)', async () => {
    total = 500;
    const queryParams: Record<string, string> = { locale: 'sv', ...cardQuery(readProductCard(CUSTOMIZATIONS, {})), ...unpagedLimitQuery({}) };
    const res = await loadListing('demo', { queryParams, sort: 'price_asc', page: 3 });
    expect(res.mode).toBe('server');
    expect(urls.map(path)).toEqual([
      '/demo/products?locale=sv&page=1&limit=1',
      '/demo/products?locale=sv&sort=price_asc&page=3&limit=60&card=1',
    ]);
  });

  it('the explorer request has no cardPayload key to send', async () => {
    await loadExplorerPage('demo', { locale: 'sv', state: EMPTY_FILTERS, card: true });
    expect(path(urls[0])).toBe('/demo/products?locale=sv&page=1&limit=24&card=1&facets=1');
    expect(explorerPageParams({ locale: 'sv', state: EMPTY_FILTERS, card: true, page: 1, limit: 24 })).toHaveProperty('card', '1');
    // Without the app no caller has a payload to pass (`cardPayloadOf` gives {}).
    expect(explorerPageParams({ locale: 'sv', state: EMPTY_FILTERS, card: false, ...cardPayloadOf(null, {}), page: 1, limit: 24 })).not.toHaveProperty('card');
  });
});

describe('store without supplier_sync: the apps argument changes nothing', () => {
  it.each(APPS_OFF.map((a) => [a]))('cardQuery and cardPayloadOf with apps %j', (apps) => {
    const settings = resolveProductCard(CUSTOMIZATIONS.product.card);
    expect(cardQuery(settings, apps)).toEqual({ card: '1' });
    expect(cardQuery(null, apps)).toEqual({});
    expect(cardQuery(undefined, false)).toEqual({});
    expect(cardPayloadOf(settings, apps)).toEqual({});
    expect(cardPayloadOf(null, apps)).toEqual({});
  });
});

describe('store with supplier_sync: trimmed card and always a limit', () => {
  it('readProductCard marks the payload; raw and normalized apps agree', () => {
    const settings = readProductCard(CUSTOMIZATIONS, APPS_ON);
    expect(settings).toEqual({ ...resolveProductCard(CUSTOMIZATIONS.product.card), payload: '2' });
    expect(readProductCard(CUSTOMIZATIONS, normalizeStoreApps(APPS_ON))?.payload).toBe('2');
    expect(cardQuery(settings)).toEqual({ card: '2' });
    expect(unpagedLimitQuery(APPS_ON)).toEqual({ limit: String(UNPAGED_LIST_LIMIT) });
    // The API's own cap of one answer (LIST_LIMIT_MAX).
    expect(UNPAGED_LIST_LIMIT).toBe(100);
  });

  it('every list request carries card=2 and a limit', async () => {
    const settings = readProductCard(CUSTOMIZATIONS, APPS_ON);
    // Section list, built-in home list, next page, filtered listing.
    await storefront.getProducts('demo', { locale: 'sv', limit: '8', ...cardQuery(settings) }, 'se');
    await storefront.getProducts('demo', { featured: 'true', locale: 'sv', ...cardQuery(settings), ...unpagedLimitQuery(APPS_ON) }, 'se');
    await storefront.getProductsPage('demo', { locale: 'sv', page: 2, limit: 60, ...cardQuery(settings) }, 'se');
    await loadExplorerPage('demo', { locale: 'sv', baseCollection: 'herr', state: { ...EMPTY_FILTERS, size: ['m'] }, card: true, cardPayload: '2', page: 2 });
    expect(urls.map(path)).toEqual([
      '/demo/products?locale=sv&limit=8&card=2&market=se',
      '/demo/products?featured=true&locale=sv&card=2&limit=100&market=se',
      '/demo/products?locale=sv&page=2&limit=60&card=2&market=se',
      '/demo/products?locale=sv&creator_category=herr&page=2&limit=24&card=2&size=m&facets=1',
    ]);
    for (const u of urls) expect(u).toMatch(/[?&]limit=\d+/);
  });

  it('a listing route never asks for an unbounded list (small catalogue)', async () => {
    total = 12;
    const queryParams: Record<string, string> = { locale: 'sv', creator_category: 'herr' };
    Object.assign(queryParams, cardQuery(readProductCard(CUSTOMIZATIONS, APPS_ON)));
    Object.assign(queryParams, unpagedLimitQuery(APPS_ON));
    await loadListing('demo', { queryParams });
    expect(urls.map(path)).toEqual([
      '/demo/products?locale=sv&creator_category=herr&page=1&limit=1&card=2',
      '/demo/products?locale=sv&creator_category=herr&card=2&limit=100',
    ]);
  });

  it('a listing route pages with card=2 (large catalogue)', async () => {
    total = 2000;
    const queryParams: Record<string, string> = { locale: 'sv', ...cardQuery(readProductCard(CUSTOMIZATIONS, APPS_ON)), ...unpagedLimitQuery(APPS_ON) };
    const res = await loadListing('demo', { queryParams, sort: 'newest' });
    expect(res.mode).toBe('server');
    expect(urls.map(path)).toEqual(['/demo/products?locale=sv&page=1&limit=1&card=2', '/demo/products?locale=sv&sort=newest&page=1&limit=60&card=2']);
  });

  it('without card settings the store still bounds its full list', async () => {
    const settings = readProductCard({}, APPS_ON);
    await storefront.getProducts('demo', { featured: 'true', locale: 'sv', ...cardQuery(settings), ...unpagedLimitQuery(APPS_ON) });
    expect(path(urls[0])).toBe('/demo/products?featured=true&locale=sv&limit=100');
  });

  it('the trimmed card does not depend on card settings when the apps are passed', async () => {
    // No `product.card` in the theme: no settings object at all.
    const settings = readProductCard({}, APPS_ON);
    expect(settings).toBeNull();
    expect(cardQuery(settings, APPS_ON)).toEqual({ card: '2' });
    expect(cardQuery(null, normalizeStoreApps(APPS_ON))).toEqual({ card: '2' });
    expect(cardQuery(undefined, true)).toEqual({ card: '2' });
    expect(cardPayloadOf(settings, APPS_ON)).toEqual({ cardPayload: '2' });
    await storefront.getProducts('demo', { featured: 'true', locale: 'sv', ...cardQuery(settings, APPS_ON), ...unpagedLimitQuery(APPS_ON) });
    // The explorer of such a store: classic card (`card` false), trimmed rows.
    await loadExplorerPage('demo', { locale: 'sv', state: EMPTY_FILTERS, card: false, ...cardPayloadOf(settings, APPS_ON), page: 1 });
    expect(urls.map(path)).toEqual(['/demo/products?featured=true&locale=sv&card=2&limit=100', '/demo/products?locale=sv&page=1&limit=24&card=2&facets=1']);
  });

  it('a failed probe goes to the paged request, never to the capped full list', async () => {
    total = 2000;
    const fetchMock = vi.mocked(fetch);
    const answer = fetchMock.getMockImplementation()!;
    let failed = false;
    fetchMock.mockImplementation(async (...a: Parameters<typeof fetch>) => {
      if (!failed) {
        failed = true;
        urls.push(String(a[0]));
        throw new Error('down');
      }
      return answer(...a);
    });
    const queryParams: Record<string, string> = { locale: 'sv', ...cardQuery(null, APPS_ON), ...unpagedLimitQuery(APPS_ON) };
    const res = await loadListing('demo', { queryParams });
    expect(res.mode).toBe('server');
    const asked = urls.map(path);
    expect(asked[0]).toBe('/demo/products?locale=sv&page=1&limit=1&card=2');
    expect(asked[asked.length - 1]).toBe('/demo/products?locale=sv&page=1&limit=60&card=2');
    for (const u of asked) expect(u).toMatch(/[?&]page=1/);
  });

  it('a low-stock count outside 1 to 10 is not drawn', () => {
    const stock = (s: unknown) => toCardExtras({ id: 'p', card_summary: { v: 2, has_variants: false, stock: s, colors: null, sizes: null } }).stock;
    expect(stock({ sold_out: false, count: 3 })).toEqual({ soldOut: false, count: 3 });
    expect(stock({ sold_out: false, count: 0 })).toEqual({ soldOut: false, count: null });
    expect(stock({ sold_out: false, count: 2.5 })).toEqual({ soldOut: false, count: null });
    expect(stock({ sold_out: false, count: 11 })).toEqual({ soldOut: false, count: null });
    expect(stock({ sold_out: true, count: 4 })).toEqual({ soldOut: true, count: null });
  });
});

// ── Card model ───────────────────────────────────────────────────────────

interface Pair {
  store: string;
  locale: string;
  market?: string;
  /** The `card=1` row of the product (fields the card reads). */
  full: CardSourceRow & StorefrontProductRow & { variants: Array<{ id: string }> };
  /** The `card=2` row of the same product, same request. */
  lean: CardSourceRow & StorefrontProductRow;
}

// Recorded from the API on the throwaway load-test database: the same
// request once with card=1 and once with card=2 (two edge stores of the
// API's parity spec, one of them through a market, and the load-test store).
const PAIRS = JSON.parse(readFileSync(resolve(__dirname, '__fixtures__/card-pairs.json'), 'utf8')) as Pair[];

/** The model as it was computed before the summary reader existed. */
function legacyExtras(row: CardSourceRow, locale?: string | null) {
  const second = row.images?.[1]?.url;
  const labels = cardOptionLabels(row, locale);
  return {
    second_image: typeof second === 'string' && second ? second : null,
    swatches: cardSwatches(row, labels),
    sizes: cardSizes(row, labels),
    stock: cardStock(row),
    has_variants: (row.variants?.length ?? 0) > 0,
  };
}

describe('card model of a row without card_summary is the one of before', () => {
  it('for every recorded card=1 row', () => {
    expect(PAIRS.length).toBeGreaterThan(30);
    for (const { full, locale } of PAIRS) {
      expect(cardExtrasFromSummary(full)).toBeNull();
      const got = toCardExtras(full, locale);
      expect(got).toEqual(legacyExtras(full, locale));
      expect(Object.keys(got)).toEqual(['second_image', 'swatches', 'sizes', 'stock', 'has_variants']);
    }
  });

  it('ignores a card_summary it does not understand', () => {
    const row = PAIRS.find((p) => p.full.variants.length > 0)!.full;
    for (const card_summary of [null, 'x', 2, [], {}, { v: 1 }, { v: '2' }, { v: 3, colors: null }]) {
      expect(toCardExtras({ ...row, card_summary }, 'sv')).toEqual(legacyExtras(row, 'sv'));
    }
  });
});

describe('card model of a trimmed row equals the one of the card=1 row (P6)', () => {
  /**
   * The API reads variants without ORDER BY; the web lists option values
   * the option config does not name in the order of the variant rows, the
   * summary in the order of the smallest variant id (design note 15). The
   * rows are put in id order so both sides read the same sequence.
   */
  const ordered = (row: Pair['full']): Pair['full'] => ({
    ...row,
    variants: [...row.variants].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  });

  it('for every recorded pair', () => {
    const seen = { swatches: 0, dual: 0, labels: 0, sizes: 0, soldOut: 0, count: 0, untracked: 0, noVariants: 0 };
    for (const { full, lean, locale, store } of PAIRS) {
      expect(lean.id).toBe(full.id);
      expect(lean).not.toHaveProperty('variants');
      const { price_from, price_to, ...model } = toCardExtras(lean, locale);
      expect(model, `${store} ${full.id} ${locale}`).toEqual(toCardExtras(ordered(full), locale));
      expect(typeof price_from).toBe('number');
      expect(price_to).toBeGreaterThanOrEqual(price_from as number);

      const m = model;
      if (m.swatches?.items.length) seen.swatches += 1;
      if (m.swatches?.items.some((s) => s.css2)) seen.dual += 1;
      if (m.swatches?.items.some((s) => s.label) || m.sizes?.items.some((s) => s.label)) seen.labels += 1;
      if (m.sizes) seen.sizes += 1;
      if (m.stock?.soldOut) seen.soldOut += 1;
      if (m.stock?.count) seen.count += 1;
      if (m.stock === null) seen.untracked += 1;
      if (!m.has_variants) seen.noVariants += 1;
    }
    // The fixture exercises each branch of the reader (an image swatch and
    // the "N colours" count are not in the recorded stores: see the
    // hand-written cases below).
    for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(0);
  });

  it('the listing projection of both rows is the same card', () => {
    for (const { full, lean, locale } of PAIRS) {
      // The trimmed contract has no vendor (stores of this app are independent).
      const { vendor: _v, ...want } = listingProjector<StorefrontProductRow>(true, toListingCard, locale)(ordered(full));
      const { vendor: _w, card, ...got } = listingProjector<StorefrontProductRow>(true, toListingCard, locale)(lean);
      const { price_from: _f, price_to: _t, ...model } = card!;
      const byLocale = <T extends { locale: string }>(a: T[]) => [...a].sort((x, y) => (x.locale < y.locale ? -1 : 1));
      expect({ ...got, translations: byLocale(got.translations), card: model }).toEqual({ ...want, translations: byLocale(want.translations) });
    }
  });

  it('reads "+N", the colour count and a malformed summary safely', () => {
    const base = { id: 'p', images: [{ url: '/a.webp' }, { url: '/b.webp' }] };
    const summary = (over: Record<string, unknown>) => ({ v: 2, price_from: 10, price_to: 12, has_variants: true, stock: null, colors: null, sizes: null, ...over });
    expect(
      toCardExtras({ ...base, card_summary: summary({ colors: { total: 40, items: [{ value: 'A', css: '#000' }, { value: 'B', css: '#fff', css2: '#000', label: 'Bee' }] } }) }),
    ).toEqual({
      second_image: '/b.webp',
      swatches: { total: 40, more: 38, items: [{ value: 'A', css: '#000' }, { value: 'B', css: '#fff', css2: '#000', label: 'Bee' }] },
      sizes: null,
      stock: null,
      has_variants: true,
      price_from: 10,
      price_to: 12,
    });
    // An image swatch reads like the one options.ts builds from `swatchMap`.
    const imageRow = {
      id: 'p',
      variant_option_config: [{ name: 'Color', style: 'image', swatchMap: { Sand: '/uploads/sand.webp' } }],
      variants: [{ id: 'v1', options: { Color: 'Sand' }, stock: 999, is_active: true }],
    };
    expect(toCardExtras({ id: 'p', card_summary: summary({ colors: { total: 1, items: [{ value: 'Sand', image: '/uploads/sand.webp' }] } }) }).swatches).toEqual(
      toCardExtras(imageRow).swatches,
    );
    // A value that cannot be drawn: no dots, "N colours", never "+N".
    expect(toCardExtras({ ...base, card_summary: summary({ colors: { total: 7, items: [] } }) }).swatches).toEqual({ items: [], more: 0, total: 7 });
    expect(toCardExtras({ ...base, card_summary: summary({ sizes: { total: 10, items: [{ value: 'S', available: true }, { value: 'M', available: false }] } }) }).sizes).toEqual({
      items: [{ value: 'S', available: true }, { value: 'M', available: false }],
      more: 8,
    });
    expect(toCardExtras({ ...base, card_summary: summary({ stock: { sold_out: true, count: 3 } }) }).stock).toEqual({ soldOut: true, count: null });
    expect(toCardExtras({ ...base, card_summary: summary({ stock: { sold_out: false, count: 3 } }) }).stock).toEqual({ soldOut: false, count: 3 });
    expect(
      toCardExtras({ id: 'p', card_summary: { v: 2, colors: 'x', sizes: { items: [null, { value: '' }] }, stock: 4, price_from: 'a' } }),
    ).toEqual({ second_image: null, swatches: null, sizes: null, stock: null, has_variants: false });
  });
});
