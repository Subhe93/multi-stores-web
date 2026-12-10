import { describe, expect, it } from 'vitest';
import { buildGridModel, colourOptionKey, leadingDigits, orderValues, parseTypedQuantity, sizeRank, stockDisplay, supplierStockCell, type GridVariantInput } from './gridModel';

// Model of the size x quantity grid (PHASE7-DESIGN.md, section 5.3) on a
// synthetic model of 20 colours x 8 sizes = 160 variants, and on the odd
// shapes a hand-made product can have.

const COLOURS = ['Svart', 'Vit', 'Röd', 'Marin', 'Grå', 'Grön', 'Gul', 'Orange', 'Rosa', 'Lila', 'Brun', 'Beige', 'Turkos', 'Vinröd', 'Oliv', 'Kungsblå', 'Himmelsblå', 'Lime', 'Korall', 'Sand'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** 160 variants in a scrambled order, as the payload may return them. */
function bigModel(): GridVariantInput[] {
  const out: GridVariantInput[] = [];
  let n = 0;
  for (const colour of COLOURS) {
    for (const size of SIZES) {
      n += 1;
      out.push({ id: id(n), sku: `CA6502-${n}`, price: size === '3XL' || size === '4XL' ? 79 : 70, stock: n % 7 === 0 ? 0 : n * 3, options: { Storlek: size, Färg: colour }, is_active: true });
    }
  }
  return out.reverse();
}

const CONFIG = [
  { name: 'Färg', style: 'color', values: COLOURS, colorMap: { Svart: '#000000', Vit: '#ffffff' }, dualColorMap: { Marin: ['#001f3f', '#ffffff'] as [string, string] }, swatchMap: { Röd: '/uploads/swatch-red.png' } },
  { name: 'Storlek', style: 'pill', values: SIZES },
];

describe('160 variants', () => {
  const model = buildGridModel({ variants: bigModel(), optionConfig: CONFIG, trackInventory: true });

  it('finds the colour option by its display style and groups 20 colours of 8 rows', () => {
    expect(model.colourKey).toBe('Färg');
    expect(model.variantCount).toBe(160);
    expect(model.colours.map((c) => c.value)).toEqual(COLOURS);
    for (const colour of model.colours) expect(colour.rows.map((r) => r.label), colour.value).toEqual(SIZES);
    expect(Object.keys(model.priceOf)).toHaveLength(160);
    expect(new Set(Object.values(model.colourOf)).size).toBe(20);
  });

  it('rows carry the listed price and the stock number', () => {
    const svart = model.colours[0];
    expect(svart.rows.map((r) => r.listPrice)).toEqual([70, 70, 70, 70, 70, 70, 79, 79]);
    expect(svart.rows[0]).toMatchObject({ variantId: id(1), stock: 3 });
    expect(svart.rows[6]).toMatchObject({ variantId: id(7), stock: 0 });
  });

  it('tiles: swatch image, the seller colour, two colours, a neutral tile', () => {
    const by = (value: string) => model.colours.find((c) => c.value === value)!;
    expect(by('Röd')).toMatchObject({ image: '/uploads/swatch-red.png' });
    expect(by('Svart')).toMatchObject({ image: null, background: '#000000' });
    expect(by('Marin').background).toContain('linear-gradient');
    expect(by('Marin').background).toContain('#001f3f');
    // No configured colour and not a colour word the storefront knows: letters.
    expect(by('Kungsblå')).toMatchObject({ image: null, background: null, initials: 'KU' });
  });

  it('without tracked inventory there is no stock number at all', () => {
    const untracked = buildGridModel({ variants: bigModel(), optionConfig: CONFIG });
    expect(untracked.colours.every((c) => c.rows.every((r) => r.stock === null))).toBe(true);
  });

  it('labels of the page locale are shown, canonical values stay the keys', () => {
    const labelled = buildGridModel({
      variants: bigModel(),
      optionConfig: CONFIG,
      labels: { names: { Färg: 'Colour' }, values: { Färg: { Röd: 'Red' }, Storlek: { XS: 'Extra small' } } },
    });
    expect(labelled.colourKeyLabel).toBe('Colour');
    const red = labelled.colours.find((c) => c.value === 'Röd')!;
    expect(red.label).toBe('Red');
    expect(red.rows[0].label).toBe('Extra small');
    expect(labelled.colours[0].label).toBe('Svart');
  });
});

describe('order of sizes', () => {
  it('the configured order wins; values it does not name follow by the built-in rule', () => {
    expect(orderValues(['M', 'S', 'XL', 'L'], ['XL', 'L', 'M', 'S'])).toEqual(['XL', 'L', 'M', 'S']);
    expect(orderValues(['M', 'S', '5XL', 'L'], ['L', 'M'])).toEqual(['L', 'M', 'S', '5XL']);
  });

  it('without a config: the clothing ladder', () => {
    expect(orderValues(['XL', '3XL', 'S', 'XXS', 'M', 'XXL', 'L', 'XS', '6XL', '4XL'], undefined)).toEqual(['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '6XL']);
    expect(sizeRank('2xl')).toEqual(sizeRank('XXL'));
    expect(sizeRank(' x l ')).toEqual(sizeRank('XL'));
  });

  it('then the leading number ascending, then the payload order', () => {
    expect(orderValues(['44', '36', '9/10', '3/4', '38', '5/6'], undefined)).toEqual(['3/4', '5/6', '9/10', '36', '38', '44']);
    expect(orderValues(['One size', 'M', '40', 'Lång', 'S'], undefined)).toEqual(['S', 'M', '40', 'One size', 'Lång']);
    expect(orderValues(['B', 'A', 'B'], undefined)).toEqual(['B', 'A']);
  });

  it('a model without a config is ordered by the ladder in every colour', () => {
    const variants = ['XL', 'S', 'M'].flatMap((size, i) => ['Blue', 'Red'].map((colour, j) => ({ id: id(i * 2 + j + 1), price: 10, options: { Size: size, Color: colour } })));
    const model = buildGridModel({ variants });
    expect(model.colourKey).toBe('Color');
    expect(model.colours.map((c) => c.value)).toEqual(['Blue', 'Red']);
    expect(model.colours[0].rows.map((r) => r.label)).toEqual(['S', 'M', 'XL']);
    expect(model.colours[0].background).toBe('#3b82f6');
  });
});

describe('other shapes', () => {
  it('the colour option: display style first, then the name', () => {
    expect(colourOptionKey(['Size', 'Finish'], [{ name: 'Finish', style: 'color' }])).toBe('Finish');
    expect(colourOptionKey(['Size', 'Colour'], [])).toBe('Colour');
    expect(colourOptionKey(['Storlek', 'Färg'], null)).toBeNull();
    expect(colourOptionKey(['Size'], [{ name: 'Gone', style: 'color' }])).toBeNull();
  });

  it('more than two options: rows of the colour, labelled with the other values, size first', () => {
    const variants = [
      { id: id(1), price: 10, options: { Fit: 'Slim', Color: 'Red', Size: 'M' } },
      { id: id(2), price: 10, options: { Fit: 'Regular', Color: 'Red', Size: 'S' } },
      { id: id(3), price: 10, options: { Fit: 'Slim', Color: 'Red', Size: 'S' } },
      { id: id(4), price: 10, options: { Fit: 'Slim', Color: 'Blue', Size: 'S' } },
    ];
    const model = buildGridModel({ variants });
    expect(model.colours.map((c) => c.value)).toEqual(['Red', 'Blue']);
    expect(model.colours[0].rows.map((r) => r.label)).toEqual(['S / Slim', 'S / Regular', 'M / Slim']);
  });

  it('no colour option: one group without tiles', () => {
    const model = buildGridModel({
      variants: [
        { id: id(1), price: 10, options: { Size: 'L' } },
        { id: id(2), price: 10, options: { Size: 'S' } },
      ],
    });
    expect(model.colourKey).toBeNull();
    expect(model.colours).toHaveLength(1);
    expect(model.colours[0]).toMatchObject({ value: '', label: '' });
    expect(model.colours[0].rows.map((r) => r.label)).toEqual(['S', 'L']);
  });

  it('a variant without options is named by its SKU, else a short id', () => {
    const model = buildGridModel({
      variants: [
        { id: id(1), sku: 'MUG-1', price: 10 },
        { id: id(2), price: 10, options: null },
      ],
    });
    expect(model.colours[0].rows.map((r) => r.label)).toEqual(['MUG-1', '00000000']);
  });

  it('inactive and malformed variants are left out; no variant = an empty model', () => {
    const model = buildGridModel({
      variants: [{ id: id(1), price: 10, options: { Size: 'S' }, is_active: false }, { id: '', price: 10 }, null as unknown as GridVariantInput, { id: id(2), price: 10, options: { Size: 'M' } }],
    });
    expect(model.variantCount).toBe(1);
    expect(buildGridModel({ variants: [] })).toMatchObject({ variantCount: 0, colours: [], colourKey: null });
    expect(buildGridModel({ variants: null }).variantCount).toBe(0);
    expect(buildGridModel({ variants: undefined }).colours).toEqual([]);
  });

  it('a missing, zero, negative or broken price is "no price" (0)', () => {
    const model = buildGridModel({
      variants: [
        { id: id(1), price: 0, options: { Size: 'S' } },
        { id: id(2), price: -5, options: { Size: 'M' } },
        { id: id(3), price: Number.NaN, options: { Size: 'L' } },
        { id: id(4), price: '89' as unknown as number, options: { Size: 'XL' } },
      ],
    });
    expect(model.colours[0].rows.map((r) => r.listPrice)).toEqual([0, 0, 0, 89]);
  });

  it('missing stock data stays "unknown", never zero', () => {
    const model = buildGridModel({
      variants: [
        { id: id(1), price: 10, options: { Size: 'S' } },
        { id: id(2), price: 10, stock: null, options: { Size: 'M' } },
        { id: id(3), price: 10, stock: 3.9, options: { Size: 'L' } },
        { id: id(4), price: 10, stock: -2, options: { Size: 'XL' } },
      ],
      trackInventory: true,
    });
    expect(model.colours[0].rows.map((r) => r.stock)).toEqual([null, null, 3, 0]);
  });
});

describe('stock display', () => {
  it('exact: the number', () => {
    expect(stockDisplay(1250, 'exact')).toEqual({ amount: 1250, plus: false });
    expect(stockDisplay(0, 'exact')).toEqual({ amount: 0, plus: false });
  });

  it('banded: the largest step that fits, and 0 at zero', () => {
    const banded = (n: number) => stockDisplay(n, 'banded');
    expect(banded(0)).toEqual({ amount: 0, plus: false });
    expect([1, 9, 10, 49, 50, 99, 100, 499, 500, 999, 1000, 25000].map((n) => banded(n)!.amount)).toEqual([1, 1, 10, 10, 50, 50, 100, 100, 500, 500, 1000, 1000]);
    expect(banded(3)).toEqual({ amount: 1, plus: true });
  });

  it('hidden, or no stock number: no cell', () => {
    expect(stockDisplay(40, 'hidden')).toBeNull();
    expect(stockDisplay(null, 'exact')).toBeNull();
    expect(stockDisplay(null, 'banded')).toBeNull();
  });
});

describe('stock cell with the supplier app (PHASE4-DESIGN 3.7, T-U16)', () => {
  const block = (stale = false) => ({
    checked_at: '2026-12-09T03:41:07.000Z',
    stale,
    variants: { k: { known: true }, z: { known: true, incoming: { date: '2026-12-20', qty: 1200 } }, u: { known: false } },
  });

  it('no block (not loaded, none published, failed) or hidden: no cell', () => {
    expect(supplierStockCell('k', 40, 'exact', null)).toBeNull();
    expect(supplierStockCell('k', 40, 'exact', undefined)).toBeNull();
    expect(supplierStockCell('k', 40, 'hidden', block())).toBeNull();
  });

  it('the payload 999 of an unknown, missing or stale variant never becomes a number', () => {
    expect(supplierStockCell('u', 999, 'exact', block())).toEqual({ kind: 'ask' });
    expect(supplierStockCell('missing', 999, 'exact', block())).toEqual({ kind: 'ask' });
    expect(supplierStockCell('k', 999, 'exact', block(true))).toEqual({ kind: 'ask' });
    expect(supplierStockCell('k', null, 'exact', block())).toEqual({ kind: 'ask' });
    expect(supplierStockCell('__proto__', 999, 'exact', block())).toEqual({ kind: 'ask' });
  });

  it('known: the payload number in the chosen mode; at zero the incoming quantity', () => {
    expect(supplierStockCell('k', 120, 'exact', block())).toEqual({ kind: 'count', amount: 120, plus: false });
    expect(supplierStockCell('k', 120, 'banded', block())).toEqual({ kind: 'count', amount: 100, plus: true });
    expect(supplierStockCell('z', 0, 'exact', block())).toEqual({ kind: 'count', amount: 0, plus: false, incoming: { date: '2026-12-20', amount: 1200, plus: false } });
    expect(supplierStockCell('z', 0, 'banded', block())).toEqual({ kind: 'count', amount: 0, plus: false, incoming: { date: '2026-12-20', amount: 1000, plus: true } });
    expect(supplierStockCell('z', 5, 'exact', block())).toEqual({ kind: 'count', amount: 5, plus: false });
  });
});

describe('typed quantities', () => {
  it('digits only; empty or zero = 0; cut at the limit', () => {
    expect(parseTypedQuantity('', 100000)).toBe(0);
    expect(parseTypedQuantity('0', 100000)).toBe(0);
    expect(parseTypedQuantity('007', 100000)).toBe(7);
    expect(parseTypedQuantity(' 12 ', 100000)).toBe(12);
    // Cut at the first non-digit: a decimal or a separator never joins the digits.
    expect(parseTypedQuantity('12a3', 100000)).toBe(12);
    expect(parseTypedQuantity('12.5', 100000)).toBe(12);
    expect(parseTypedQuantity('1,5', 100000)).toBe(1);
    expect(parseTypedQuantity('1 250', 100000)).toBe(1);
    expect(parseTypedQuantity('-5', 100000)).toBe(0);
    expect(parseTypedQuantity('x12', 100000)).toBe(0);
    expect(leadingDigits('12.5')).toBe('12');
    expect(leadingDigits('1,5')).toBe('1');
    expect(leadingDigits('007')).toBe('007');
    expect(leadingDigits('.5')).toBe('');
    expect(parseTypedQuantity('999999', 100000)).toBe(100000);
    expect(parseTypedQuantity('99999999999999999999', 100000)).toBe(100000);
  });
});
