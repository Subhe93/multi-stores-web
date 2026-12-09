import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_QUOTE_TIERS, parseQuoteTiers, type QuoteTier } from '@multi-stores/core/quote-bands';
import { activeBand, formatPct, fromPrice, gridSummary, isBanded, lowestListPrice, otherPiecesOf, sharedBand, tierRows, unitPriceAt } from './bands';
import { CATALOG_QUOTE_DEFAULTS, normalizeCatalogQuoteSettings } from './settings';

// Parity of the storefront with the API (plans/namez-business/
// PHASE7-DESIGN.md, sections 3.5 and 9): the SAME vector file the shared
// package and the API (bandResolverFrom + priceQuote) are tested with, fed to
// the function the product page prices with. The expected numbers in the file
// were worked out by hand.

interface VectorLine {
  key: string;
  group: string;
  quantity: number;
  listPrice: number;
}
interface VectorCase {
  name: string;
  currency: string;
  scope: 'basket' | 'model';
  tiers: string;
  otherPieces?: { total: number; byGroup?: Record<string, number> };
  lines: VectorLine[];
  expected: {
    lines: { key: string; listPrice: number; pieces: number; tierIndex: number; pct: number; label: string | null; unitPrice: number; lineTotal: number }[];
    totalPieces: number;
    total: number;
  };
}

const here = dirname(fileURLToPath(import.meta.url));
// The package is linked into node_modules (`file:../multi-stores-shared/packages/core`).
const VECTORS = resolve(here, '../../../node_modules/@multi-stores/core/fixtures/quote-bands.vectors.json');
const file = JSON.parse(readFileSync(VECTORS, 'utf8')) as { tiers: Record<string, QuoteTier[]>; cases: VectorCase[] };

describe('band parity with the API vectors', () => {
  it('the vector file is the full one', () => {
    expect(file.cases.length).toBeGreaterThanOrEqual(18);
    expect(file.tiers.default).toEqual(DEFAULT_QUOTE_TIERS);
    expect(file.cases.some((c) => c.otherPieces)).toBe(true);
    expect(new Set(file.cases.map((c) => c.currency))).toEqual(new Set(['SEK', 'EUR', 'JPY', 'USD']));
  });

  for (const vector of file.cases) {
    it(vector.name, () => {
      const result = gridSummary(vector.lines, {
        tiers: file.tiers[vector.tiers],
        scope: vector.scope,
        currency: vector.currency,
        otherPieces: vector.otherPieces,
      });
      expect(
        result.lines.map(({ key, listPrice, pieces, tierIndex, pct, label, unitPrice, lineTotal }) => ({ key, listPrice, pieces, tierIndex, pct, label, unitPrice, lineTotal })),
      ).toEqual(vector.expected.lines);
      expect(result.totalPieces).toBe(vector.expected.totalPieces);
      expect(result.total).toBe(vector.expected.total);
      // The row price of the grid (band of the counted pieces) is the line's unit price.
      for (const line of vector.expected.lines) {
        const input = vector.lines.find((l) => l.key === line.key)!;
        if (input.quantity > 0) expect(unitPriceAt(file.tiers[vector.tiers], line.pieces, input.listPrice, vector.currency), line.key).toBe(line.unitPrice);
      }
    });
  }
});

describe('the settings reader gives the band function what the API gives it', () => {
  it('absent = the default bands; valid = itself; broken = none (never a made-up discount)', () => {
    expect(CATALOG_QUOTE_DEFAULTS.tiers).toEqual(DEFAULT_QUOTE_TIERS);
    expect(normalizeCatalogQuoteSettings({}).tiers).toEqual(DEFAULT_QUOTE_TIERS);
    expect(normalizeCatalogQuoteSettings(null).tiers).toEqual(DEFAULT_QUOTE_TIERS);
    const own = [
      { min: 1, max: 9, pct: 0 },
      { min: 10, max: 0, pct: 12.5 },
    ];
    expect(normalizeCatalogQuoteSettings({ tiers: own }).tiers).toEqual(own);
    expect(normalizeCatalogQuoteSettings({ tiers: [] }).tiers).toEqual([]);
    const brokenLists: unknown[] = [
      'x',
      5,
      {},
      [{ min: 2, max: 0, pct: 10 }],
      [{ min: 1, max: 0, pct: 95 }],
      [
        { min: 1, max: 5, pct: 0 },
        { min: 7, max: 0, pct: 5 },
      ],
    ];
    for (const broken of brokenLists) {
      expect(normalizeCatalogQuoteSettings({ tiers: broken }).tiers, JSON.stringify(broken)).toEqual([]);
      expect(parseQuoteTiers(broken)).toEqual([]);
    }
  });

  it('scope, "from" basis and stock display: a known value or the default', () => {
    const d = normalizeCatalogQuoteSettings({});
    expect([d.tier_scope, d.from_basis, d.stock_display, d.stock_note]).toEqual(['basket', 'single', 'exact', {}]);
    const set = normalizeCatalogQuoteSettings({ tier_scope: 'model', from_basis: 'best_tier', stock_display: 'banded' });
    expect([set.tier_scope, set.from_basis, set.stock_display]).toEqual(['model', 'best_tier', 'banded']);
    expect(normalizeCatalogQuoteSettings({ stock_display: 'hidden' }).stock_display).toBe('hidden');
    const odd = normalizeCatalogQuoteSettings({ tier_scope: 'all', from_basis: 1, stock_display: null });
    expect([odd.tier_scope, odd.from_basis, odd.stock_display]).toEqual(['basket', 'single', 'exact']);
  });

  it('the stock note keeps valid entries only', () => {
    const note = normalizeCatalogQuoteSettings({
      stock_note: { sv: 'Lager hos oss.', en: '', de: '<b>x</b>', fr: 'a\nb', tr: 'x'.repeat(201), ar: 7, ku: 'x' },
    }).stock_note;
    expect(note).toEqual({ sv: 'Lager hos oss.', en: '' });
    expect(normalizeCatalogQuoteSettings({ stock_note: 'x' }).stock_note).toEqual({});
  });

  it('the private keys of the app are not part of the storefront settings', () => {
    const read = normalizeCatalogQuoteSettings({ number_prefix: 'OF', mail: { sv: { subject: 'x' } } });
    expect(Object.keys(read).sort()).toEqual(['form', 'from_basis', 'org_number_required', 'privacy_path', 'stock_display', 'stock_note', 'tier_scope', 'tiers']);
  });
});

describe('the band a product page is in', () => {
  const basket = { tiers: DEFAULT_QUOTE_TIERS, tier_scope: 'basket' as const };
  const model = { tiers: DEFAULT_QUOTE_TIERS, tier_scope: 'model' as const };

  it('switches at 8, 24, 72 and 144 pieces and names the next band', () => {
    const at = (typed: number) => activeBand(basket, 'p1', typed);
    expect(at(0)).toMatchObject({ counted: 0, tierIndex: 0, pct: 0, label: '1-7', next: { missing: 8, pct: 10 } });
    expect(at(7)).toMatchObject({ tierIndex: 0, pct: 0, next: { missing: 1, pct: 10, label: '8-23' } });
    expect(at(8)).toMatchObject({ tierIndex: 1, pct: 10, label: '8-23', next: { missing: 16, pct: 20 } });
    expect(at(23)).toMatchObject({ tierIndex: 1, next: { missing: 1 } });
    expect(at(24)).toMatchObject({ tierIndex: 2, pct: 20, label: '24-71', next: { missing: 48, pct: 25 } });
    expect(at(72)).toMatchObject({ tierIndex: 3, pct: 25, next: { missing: 72, pct: 30 } });
    expect(at(144)).toMatchObject({ tierIndex: 4, pct: 30, label: '144+', next: null });
    expect(at(100000).next).toBeNull();
  });

  it('basket scope counts the whole basket, model scope the same product only', () => {
    const other = otherPiecesOf([
      { product_id: 'p1', quantity: 4 },
      { product_id: 'p2', quantity: 30 },
      { product_id: 'p1', quantity: 2 },
    ]);
    expect(other).toEqual({ total: 36, byGroup: { p1: 6, p2: 30 } });
    expect(activeBand(basket, 'p1', 2, other)).toMatchObject({ counted: 38, fromBasket: 36, tierIndex: 2, pct: 20 });
    expect(activeBand(model, 'p1', 2, other)).toMatchObject({ counted: 8, fromBasket: 6, tierIndex: 1, pct: 10 });
    expect(activeBand(model, 'p3', 2, other)).toMatchObject({ counted: 2, fromBasket: 0, tierIndex: 0, pct: 0 });
  });

  it('no bands: no band, no next step, the listed price', () => {
    const none = activeBand({ tiers: [], tier_scope: 'basket' }, 'p1', 500);
    expect(none).toMatchObject({ tierIndex: -1, pct: 0, label: null, next: null });
    expect(unitPriceAt([], 500, 70, 'SEK')).toBe(70);
  });

  it('a next band with the same percent is skipped', () => {
    const tiers = [
      { min: 1, max: 9, pct: 5 },
      { min: 10, max: 19, pct: 5 },
      { min: 20, max: 0, pct: 15 },
    ];
    expect(activeBand({ tiers, tier_scope: 'basket' }, 'p', 3).next).toEqual({ missing: 17, pct: 15, label: '20+' });
  });
});

describe('prices shown beside the grid', () => {
  it('"from" price: the lowest positive listed price, zero prices left out', () => {
    expect(lowestListPrice([0, 129, 70, -5, Number.NaN, 75])).toBe(70);
    expect(lowestListPrice([0, 0])).toBeNull();
    expect(fromPrice([0, 129, 70], { tiers: DEFAULT_QUOTE_TIERS, from_basis: 'single' }, 'SEK')).toBe(70);
    expect(fromPrice([0, 129, 70], { tiers: DEFAULT_QUOTE_TIERS, from_basis: 'best_tier' }, 'SEK')).toBe(49);
    expect(fromPrice([70], { tiers: [], from_basis: 'best_tier' }, 'SEK')).toBe(70);
    expect(fromPrice([0], { tiers: DEFAULT_QUOTE_TIERS, from_basis: 'single' }, 'SEK')).toBeNull();
  });

  it('tier rows: the unit price of every band, none without a listed price', () => {
    expect(tierRows(DEFAULT_QUOTE_TIERS, 70, 'SEK').map((r) => [r.label, r.pct, r.unitPrice])).toEqual([
      ['1-7', 0, 70],
      ['8-23', 10, 63],
      ['24-71', 20, 56],
      ['72-143', 25, 53],
      ['144+', 30, 49],
    ]);
    expect(tierRows(DEFAULT_QUOTE_TIERS, 6, 'EUR').map((r) => r.unitPrice)).toEqual([6, 5.4, 4.8, 4.5, 4.2]);
    expect(tierRows(DEFAULT_QUOTE_TIERS, null, 'SEK').every((r) => r.unitPrice === null)).toBe(true);
    expect(tierRows([], 70, 'SEK')).toEqual([]);
  });

  it('a summary with a line without a price says so', () => {
    const summary = gridSummary(
      [
        { key: 'a', group: 'p', quantity: 5, listPrice: 0 },
        { key: 'b', group: 'p', quantity: 5, listPrice: 70 },
      ],
      { tiers: DEFAULT_QUOTE_TIERS, scope: 'basket', currency: 'SEK' },
    );
    expect(summary).toMatchObject({ totalPieces: 10, total: 315, hasUnpriced: true });
    expect(gridSummary([], { tiers: DEFAULT_QUOTE_TIERS, scope: 'basket', currency: 'SEK' })).toMatchObject({ totalPieces: 0, total: 0, hasUnpriced: false });
  });
});

describe('the basket reads the band from the server lines', () => {
  const line = (pct: number, label: string | null, list = 70, unit = 70) => ({ product_id: 'p', list_unit_price: list, unit_price: unit, tier_pct: pct, tier_label: label });

  it('a line is banded only when the server lowered its price', () => {
    expect(isBanded(line(20, '24-71', 70, 56))).toBe(true);
    expect(isBanded(line(0, '1-7'))).toBe(false);
    expect(isBanded(line(0, null))).toBe(false);
    expect(isBanded(line(20, '24-71', 70, 70))).toBe(false);
  });

  it('one shared band, or none', () => {
    expect(sharedBand([line(20, '24-71'), line(20, '24-71')])).toEqual({ label: '24-71', pct: 20 });
    expect(sharedBand([line(20, '24-71'), line(10, '8-23')])).toBeNull();
    expect(sharedBand([line(0, '1-7')])).toBeNull();
    expect(sharedBand([line(0, null)])).toBeNull();
    expect(sharedBand([])).toBeNull();
  });

  it('a percent reads in the page locale', () => {
    expect(formatPct(20, 'sv')).toBe('20');
    expect(formatPct(12.5, 'sv')).toBe('12,5');
    expect(formatPct(12.5, 'en')).toBe('12.5');
  });
});
