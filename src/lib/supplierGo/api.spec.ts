import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSupplierFacts, parseSupplierFacts, parseSupplierFactsStock } from './api';

// The public supplier facts read of a product page: a defensive parse, one
// GET without credentials, and "nothing" for every answer that is not facts.

const FULL = {
  model_code: 'CA6502',
  brand: 'Roly',
  composition: '100 % bomull',
  care: 'Tvätt 40°',
  weight: { min: 160, max: 160 },
  pack_size: { min: 50, max: 100 },
  standards: ['OEKO-TEX', ' ', 5],
  size_chart: ['/uploads/chart.png', 'https://supplier.example/x.png', '/uploads/../secret', '//evil.example/a.png'],
  variants: [{ variant_id: 'v1', article: 'CA6502-01-3' }, { variant_id: 'v2' }, 'x'],
  versions: [
    { slug: 'beagle-dam', title: 'Beagle Dam', gender: 'women', image_url: '/uploads/a.jpg' },
    { slug: 'bad/slug', title: 'x', gender: null, image_url: null },
    { slug: 'no-title', gender: 'men' },
  ],
  cost: 12.5,
  raw: { secret: true },
};

afterEach(() => vi.unstubAllGlobals());

describe('parseSupplierFacts', () => {
  it('keeps the known fields and drops everything else', () => {
    expect(parseSupplierFacts(FULL)).toEqual({
      model_code: 'CA6502',
      brand: 'Roly',
      composition: '100 % bomull',
      care: 'Tvätt 40°',
      weight: { min: 160, max: 160 },
      pack_size: { min: 50, max: 100 },
      standards: ['OEKO-TEX'],
      size_chart: ['/uploads/chart.png'],
      variants: [{ variant_id: 'v1', article: 'CA6502-01-3' }],
      versions: [{ slug: 'beagle-dam', title: 'Beagle Dam', gender: 'women', image_url: '/uploads/a.jpg' }],
    });
  });

  it('keeps a short weight unit only next to a weight', () => {
    const base = { model_code: 'X1', variants: [], versions: [] };
    expect(parseSupplierFacts({ model_code: 'X1', weight: { min: 1, max: 2 }, weight_unit: ' kg ' })).toEqual({ ...base, weight: { min: 1, max: 2 }, weight_unit: 'kg' });
    expect(parseSupplierFacts({ model_code: 'X1', weight: { min: 1, max: 2 }, weight_unit: 'kilograms!' })).toEqual({ ...base, weight: { min: 1, max: 2 } });
    expect(parseSupplierFacts({ model_code: 'X1', weight_unit: 'kg' })).toEqual(base);
  });

  it('partial data: only what is there', () => {
    expect(parseSupplierFacts({ model_code: 'X1' })).toEqual({ model_code: 'X1', variants: [], versions: [] });
    expect(parseSupplierFacts({ model_code: 'X1', weight: { min: 5, max: 1 }, standards: [], size_chart: 'x' })).toEqual({ model_code: 'X1', variants: [], versions: [] });
  });

  it('no model code, or not an object: nothing', () => {
    for (const raw of [null, undefined, 'x', [], {}, { model_code: '' }, { code: 'NOT_AVAILABLE' }]) expect(parseSupplierFacts(raw)).toBeNull();
  });
});

describe('stock block (PHASE4-DESIGN 3.7)', () => {
  const block = {
    checked_at: '2026-12-09T03:41:07.000Z',
    stale: false,
    variants: {
      v1: { known: true, qty: 120, warehouse: '2010' },
      v2: { known: true, incoming: { date: '2026-12-20', qty: 1200.7 } },
      v3: { known: false, incoming: { date: '2026-12-20', qty: 5 } },
      v4: { known: true, incoming: { date: '20 Dec', qty: 5 } },
      v5: { known: 'yes' },
      v6: 'x',
    },
    stock_qty: 9,
  };

  it('keeps flags, the stamp and incoming only; never a quantity on hand or a warehouse', () => {
    expect(parseSupplierFactsStock(block)).toEqual({
      checked_at: '2026-12-09T03:41:07.000Z',
      stale: false,
      variants: { v1: { known: true }, v2: { known: true, incoming: { date: '2026-12-20', qty: 1200 } }, v3: { known: false }, v4: { known: true } },
    });
    expect(parseSupplierFacts({ model_code: 'X1', stock: block })?.stock?.variants.v1).toEqual({ known: true });
  });

  it('a malformed block is dropped as a whole', () => {
    for (const raw of [null, 'x', {}, { ...block, stale: 'no' }, { ...block, checked_at: 'never' }, { ...block, variants: [] }]) {
      expect(parseSupplierFactsStock(raw)).toBeUndefined();
    }
    expect(parseSupplierFacts({ model_code: 'X1', stock: { stale: true } })).toEqual({ model_code: 'X1', variants: [], versions: [] });
  });
});

describe('fetchSupplierFacts', () => {
  it('one GET of the public route, without credentials or a body', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: FULL }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const facts = await fetchSupplierFacts('namez business', 'p-1', 'sv');
    expect(facts?.model_code).toBe('CA6502');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/storefront\/namez%20business\/supplier\/products\/p-1\/facts\?locale=sv$/);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it('reads a bare answer as well', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(FULL), { status: 200 })),
    );
    expect((await fetchSupplierFacts('demo', 'p-1'))?.brand).toBe('Roly');
  });

  it('the neutral 404, a server error, a broken body and a network failure are all "no facts"', async () => {
    const answers: (() => Promise<Response>)[] = [
      async () => new Response(JSON.stringify({ code: 'NOT_AVAILABLE', message: 'Not available.' }), { status: 404 }),
      async () => new Response('oops', { status: 500 }),
      async () => new Response('<html>', { status: 200 }),
      () => Promise.reject(new TypeError('offline')),
    ];
    for (const answer of answers) {
      vi.stubGlobal('fetch', vi.fn(answer));
      expect(await fetchSupplierFacts('demo', 'p-1')).toBeNull();
    }
  });
});
