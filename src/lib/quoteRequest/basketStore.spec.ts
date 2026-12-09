import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QUOTE_BASKET_MAX_LINES,
  QUOTE_BASKET_MAX_QTY,
  QUOTE_BASKET_MAX_TOTAL,
  cleanQuantity,
  parseQuoteBasket,
  quoteBasket,
  quoteBasketKey,
  resetQuoteBasketsForTest,
  totalPiecesOf,
} from './basketStore';

// Request basket of the `catalog_quote` app (plans/namez-business/
// PHASE6-DESIGN.md, section 6.1): one stored basket per store, variant ids
// and quantities only, never the shopping cart's key.

const STORE_A = '7a1d3c4e-0000-4000-8000-00000000aaaa';
const STORE_B = '7a1d3c4e-0000-4000-8000-00000000bbbb';
const PRODUCT = '3f0c1c1e-0b7e-4a57-9a53-000000000001';
const variant = (n: number) => `3f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;

/** A minimal browser: localStorage plus `storage` event listeners. */
function fakeWindow(options: { failing?: boolean; blocked?: boolean } = {}) {
  const data = new Map<string, string>();
  const listeners = new Set<(e: StorageEvent) => void>();
  const localStorage = {
    getItem: vi.fn((key: string) => {
      if (options.failing) throw new Error('denied');
      return data.has(key) ? data.get(key)! : null;
    }),
    setItem: vi.fn((key: string, value: string) => {
      if (options.failing) throw new Error('quota');
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      if (options.failing) throw new Error('denied');
      data.delete(key);
    }),
  };
  const win = {
    addEventListener: vi.fn((type: string, fn: (e: StorageEvent) => void) => {
      if (type === 'storage') listeners.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: (e: StorageEvent) => void) => {
      if (type === 'storage') listeners.delete(fn);
    }),
  } as Record<string, unknown>;
  if (options.blocked) {
    Object.defineProperty(win, 'localStorage', {
      get() {
        throw new Error('SecurityError');
      },
    });
  } else {
    win.localStorage = localStorage;
  }
  return {
    win,
    data,
    localStorage,
    listeners,
    fire(key: string | null, newValue: string | null) {
      for (const fn of [...listeners]) fn({ key, newValue } as StorageEvent);
    },
  };
}

let browser: ReturnType<typeof fakeWindow>;

beforeEach(() => {
  browser = fakeWindow();
  vi.stubGlobal('window', browser.win);
});

afterEach(() => {
  resetQuoteBasketsForTest();
  vi.unstubAllGlobals();
});

describe('storage key and value', () => {
  it('one key per store, never the shopping cart key', () => {
    expect(quoteBasketKey(STORE_A)).toBe(`ms-quote-basket:v1:${STORE_A}`);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 5 });
    quoteBasket.add(STORE_B, { variant_id: variant(2), product_id: PRODUCT, quantity: 7 });
    expect([...browser.data.keys()].sort()).toEqual([quoteBasketKey(STORE_A), quoteBasketKey(STORE_B)].sort());
    expect(browser.data.has('guest_cart')).toBe(false);
    for (const call of [...browser.localStorage.setItem.mock.calls, ...browser.localStorage.getItem.mock.calls, ...browser.localStorage.removeItem.mock.calls]) {
      expect(String(call[0]).startsWith('ms-quote-basket:v1:')).toBe(true);
    }
    expect(quoteBasket.getSnapshot(STORE_A).lines.map((l) => l.quantity)).toEqual([5]);
    expect(quoteBasket.getSnapshot(STORE_B).lines.map((l) => l.quantity)).toEqual([7]);
  });

  it('leaves an existing shopping cart untouched', () => {
    browser.data.set('guest_cart', '{"items":[1]}');
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    quoteBasket.clear(STORE_A);
    expect(browser.data.get('guest_cart')).toBe('{"items":[1]}');
  });

  it('stores ids, quantities and times only: no name, no price', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 3, ...({ price: 1, title: 'x' } as object) });
    const stored = JSON.parse(browser.data.get(quoteBasketKey(STORE_A))!) as { v: number; lines: Record<string, unknown>[]; updated_at: number };
    expect(stored.v).toBe(1);
    expect(Object.keys(stored).sort()).toEqual(['lines', 'updated_at', 'v']);
    expect(Object.keys(stored.lines[0]).sort()).toEqual(['added_at', 'product_id', 'quantity', 'variant_id']);
  });

  it('reads a stored basket on first use', () => {
    browser.data.set(
      quoteBasketKey(STORE_A),
      JSON.stringify({ v: 1, lines: [{ variant_id: variant(1), product_id: PRODUCT, quantity: 12, added_at: 5 }], updated_at: 9 }),
    );
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([{ variant_id: variant(1), product_id: PRODUCT, quantity: 12, added_at: 5 }]);
  });
});

describe('snapshots', () => {
  it('the server snapshot is always the same empty basket', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    expect(quoteBasket.getServerSnapshot().lines).toEqual([]);
    expect(quoteBasket.getServerSnapshot()).toBe(quoteBasket.getServerSnapshot());
  });

  it('is the same object until the basket changes (useSyncExternalStore)', () => {
    const empty = quoteBasket.getSnapshot(STORE_A);
    expect(quoteBasket.getSnapshot(STORE_A)).toBe(empty);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    const one = quoteBasket.getSnapshot(STORE_A);
    expect(one).not.toBe(empty);
    expect(quoteBasket.getSnapshot(STORE_A)).toBe(one);
    // No change = no new object and no notification.
    const listener = vi.fn();
    quoteBasket.subscribe(STORE_A, listener);
    quoteBasket.setQuantity(STORE_A, variant(1), 1);
    quoteBasket.remove(STORE_A, variant(9));
    expect(quoteBasket.getSnapshot(STORE_A)).toBe(one);
    expect(listener).not.toHaveBeenCalled();
  });

  it('without a browser (server render) nothing is read and the basket is empty', () => {
    vi.unstubAllGlobals();
    resetQuoteBasketsForTest();
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
    expect(browser.localStorage.getItem).not.toHaveBeenCalled();
  });
});

describe('add, set, remove, clear', () => {
  it('the same variant twice is one line with the summed quantity', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 10 });
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 15 });
    quoteBasket.add(STORE_A, { variant_id: variant(2), product_id: PRODUCT, quantity: 1 });
    const lines = quoteBasket.getSnapshot(STORE_A).lines;
    expect(lines.map((l) => [l.variant_id, l.quantity])).toEqual([[variant(1), 25], [variant(2), 1]]);
    expect(totalPiecesOf(lines)).toBe(26);
  });

  it('refuses anything that is not a variant id with a whole quantity of at least 1', () => {
    for (const quantity of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.4]) {
      expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity })).toEqual({ ok: false, reason: 'INVALID' });
    }
    expect(quoteBasket.add(STORE_A, { variant_id: 'not-an-id', product_id: PRODUCT, quantity: 1 })).toEqual({ ok: false, reason: 'INVALID' });
    expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: '', quantity: 1 })).toEqual({ ok: false, reason: 'INVALID' });
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
    expect(browser.localStorage.setItem).not.toHaveBeenCalled();
  });

  it('caps a quantity at the API limit', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY - 1 });
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 50 });
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(QUOTE_BASKET_MAX_QTY);
    quoteBasket.setQuantity(STORE_A, variant(1), QUOTE_BASKET_MAX_QTY * 3);
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(QUOTE_BASKET_MAX_QTY);
  });

  it('holds at most the total number of pieces the API accepts', () => {
    expect(QUOTE_BASKET_MAX_TOTAL).toBe(1_000_000);
    for (let i = 1; i <= 10; i += 1) {
      expect(quoteBasket.add(STORE_A, { variant_id: variant(i), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY })).toEqual({ ok: true });
    }
    expect(totalPiecesOf(quoteBasket.getSnapshot(STORE_A).lines)).toBe(QUOTE_BASKET_MAX_TOTAL);
    // A new line and more of an existing one are both refused; nothing changes.
    const before = quoteBasket.getSnapshot(STORE_A);
    expect(quoteBasket.add(STORE_A, { variant_id: variant(11), product_id: PRODUCT, quantity: 1 })).toEqual({ ok: false, reason: 'TOTAL_LIMIT' });
    expect(quoteBasket.getSnapshot(STORE_A)).toBe(before);
    quoteBasket.setQuantity(STORE_A, variant(1), 10);
    quoteBasket.setQuantity(STORE_A, variant(2), 10);
    // 800,020 pieces now: 200,000 more on a line that holds 10 would pass the limit.
    expect(quoteBasket.add(STORE_A, { variant_id: variant(11), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY })).toEqual({ ok: true });
    expect(quoteBasket.add(STORE_A, { variant_id: variant(12), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY })).toEqual({ ok: false, reason: 'TOTAL_LIMIT' });
    expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY })).toEqual({ ok: false, reason: 'TOTAL_LIMIT' });
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(10);
    quoteBasket.remove(STORE_A, variant(11));
    // Room again: a new line fits, and a typed quantity is cut to the room left.
    expect(quoteBasket.add(STORE_A, { variant_id: variant(11), product_id: PRODUCT, quantity: 90 })).toEqual({ ok: true });
    quoteBasket.setQuantity(STORE_A, variant(2), QUOTE_BASKET_MAX_QTY);
    quoteBasket.setQuantity(STORE_A, variant(11), QUOTE_BASKET_MAX_QTY);
    // 10 + 9 x 100,000 on the other lines: 99,990 are left for this one.
    expect(quoteBasket.getSnapshot(STORE_A).lines[10].quantity).toBe(QUOTE_BASKET_MAX_QTY - 10);
    expect(totalPiecesOf(quoteBasket.getSnapshot(STORE_A).lines)).toBe(QUOTE_BASKET_MAX_TOTAL);
    // A stored basket above the limit loses the lines that do not fit.
    const stored = { v: 1, lines: Array.from({ length: 12 }, (_, i) => ({ variant_id: variant(i + 1), product_id: PRODUCT, quantity: QUOTE_BASKET_MAX_QTY })) };
    const parsed = parseQuoteBasket(JSON.stringify(stored));
    expect(parsed.lines).toHaveLength(10);
    expect(totalPiecesOf(parsed.lines)).toBe(QUOTE_BASKET_MAX_TOTAL);
  });

  it(`holds at most ${QUOTE_BASKET_MAX_LINES} lines; an existing line can still grow`, () => {
    for (let i = 1; i <= QUOTE_BASKET_MAX_LINES; i += 1) {
      expect(quoteBasket.add(STORE_A, { variant_id: variant(i), product_id: PRODUCT, quantity: 1 })).toEqual({ ok: true });
    }
    expect(quoteBasket.add(STORE_A, { variant_id: variant(9999), product_id: PRODUCT, quantity: 1 })).toEqual({ ok: false, reason: 'LINES_LIMIT' });
    expect(quoteBasket.getSnapshot(STORE_A).lines).toHaveLength(QUOTE_BASKET_MAX_LINES);
    expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 4 })).toEqual({ ok: true });
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(5);
  });

  it('sets a quantity; an invalid one changes nothing', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 10 });
    quoteBasket.setQuantity(STORE_A, variant(1), 40);
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(40);
    for (const bad of [0, -3, Number.NaN]) quoteBasket.setQuantity(STORE_A, variant(1), bad);
    expect(quoteBasket.getSnapshot(STORE_A).lines[0].quantity).toBe(40);
  });

  it('removes one line or several; the last removal deletes the stored key', () => {
    for (const n of [1, 2, 3]) quoteBasket.add(STORE_A, { variant_id: variant(n), product_id: PRODUCT, quantity: n });
    quoteBasket.remove(STORE_A, variant(2));
    expect(quoteBasket.getSnapshot(STORE_A).lines.map((l) => l.variant_id)).toEqual([variant(1), variant(3)]);
    quoteBasket.remove(STORE_A, [variant(1), variant(3)]);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
    expect(browser.data.has(quoteBasketKey(STORE_A))).toBe(false);
  });

  it('clear empties one store only', () => {
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    quoteBasket.add(STORE_B, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    quoteBasket.clear(STORE_A);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
    expect(quoteBasket.getSnapshot(STORE_B).lines).toHaveLength(1);
    expect(browser.data.has(quoteBasketKey(STORE_B))).toBe(true);
  });

  it('tells its subscribers, and only those of the changed store', () => {
    const a = vi.fn();
    const b = vi.fn();
    const stop = quoteBasket.subscribe(STORE_A, a);
    quoteBasket.subscribe(STORE_B, b);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    stop();
    quoteBasket.clear(STORE_A);
    expect(a).toHaveBeenCalledTimes(1);
  });
});

describe('storage failures fall back to memory', () => {
  it('a throwing storage: the basket still works in this tab', () => {
    vi.unstubAllGlobals();
    resetQuoteBasketsForTest();
    browser = fakeWindow({ failing: true });
    vi.stubGlobal('window', browser.win);
    expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 2 })).toEqual({ ok: true });
    quoteBasket.setQuantity(STORE_A, variant(1), 6);
    expect(quoteBasket.getSnapshot(STORE_A).lines.map((l) => l.quantity)).toEqual([6]);
    quoteBasket.clear(STORE_A);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
  });

  it('a blocked storage object (reading window.localStorage throws)', () => {
    vi.unstubAllGlobals();
    resetQuoteBasketsForTest();
    browser = fakeWindow({ blocked: true });
    vi.stubGlobal('window', browser.win);
    expect(quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 2 })).toEqual({ ok: true });
    expect(quoteBasket.getSnapshot(STORE_A).lines).toHaveLength(1);
  });
});

describe('another tab', () => {
  it('a storage event of the store key replaces the basket and notifies', () => {
    const listener = vi.fn();
    quoteBasket.subscribe(STORE_A, listener);
    expect(browser.win.addEventListener).toHaveBeenCalledWith('storage', expect.any(Function));
    const next = { v: 1, lines: [{ variant_id: variant(4), product_id: PRODUCT, quantity: 30, added_at: 1 }], updated_at: 2 };
    browser.fire(quoteBasketKey(STORE_A), JSON.stringify(next));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual(next.lines);
    // The same content again: no second notification.
    browser.fire(quoteBasketKey(STORE_A), JSON.stringify(next));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys (the shopping cart, another store)', () => {
    const listener = vi.fn();
    quoteBasket.subscribe(STORE_A, listener);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    listener.mockClear();
    browser.fire('guest_cart', '[]');
    browser.fire(quoteBasketKey(STORE_B), JSON.stringify({ v: 1, lines: [], updated_at: 1 }));
    expect(listener).not.toHaveBeenCalled();
    expect(quoteBasket.getSnapshot(STORE_A).lines).toHaveLength(1);
  });

  it('a removed key or a cleared storage empties the basket', () => {
    const listener = vi.fn();
    quoteBasket.subscribe(STORE_A, listener);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    browser.fire(quoteBasketKey(STORE_A), null);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
    quoteBasket.add(STORE_A, { variant_id: variant(1), product_id: PRODUCT, quantity: 1 });
    browser.fire(null, null);
    expect(quoteBasket.getSnapshot(STORE_A).lines).toEqual([]);
  });

  it('binds one storage listener however many subscribers there are', () => {
    quoteBasket.subscribe(STORE_A, () => {});
    quoteBasket.subscribe(STORE_A, () => {});
    quoteBasket.subscribe(STORE_B, () => {});
    expect(browser.listeners.size).toBe(1);
  });
});

describe('parseQuoteBasket', () => {
  it('drops everything malformed', () => {
    for (const raw of [null, undefined, '', 'not json', '[]', '{}', '{"v":2,"lines":[]}', '{"v":1,"lines":"x"}', 5]) {
      expect(parseQuoteBasket(raw).lines).toEqual([]);
    }
    const parsed = parseQuoteBasket({
      v: 1,
      updated_at: 3,
      lines: [
        { variant_id: variant(1), product_id: PRODUCT, quantity: 2, added_at: 1 },
        { variant_id: 'x', product_id: PRODUCT, quantity: 2 },
        { variant_id: variant(2), product_id: 'x', quantity: 2 },
        { variant_id: variant(3), product_id: PRODUCT, quantity: 0 },
        { variant_id: variant(4), product_id: PRODUCT, quantity: '7' },
        { variant_id: variant(1), product_id: PRODUCT, quantity: 9 },
        null,
        'x',
        { variant_id: variant(5), product_id: PRODUCT, quantity: 1, price: 5, title: 'injected' },
      ],
    });
    expect(parsed.lines).toEqual([
      { variant_id: variant(1), product_id: PRODUCT, quantity: 2, added_at: 1 },
      { variant_id: variant(4), product_id: PRODUCT, quantity: 7, added_at: 0 },
      { variant_id: variant(5), product_id: PRODUCT, quantity: 1, added_at: 0 },
    ]);
  });

  it('keeps at most the line limit of a stored value', () => {
    const lines = Array.from({ length: QUOTE_BASKET_MAX_LINES + 50 }, (_, i) => ({ variant_id: variant(i + 1), product_id: PRODUCT, quantity: 1 }));
    expect(parseQuoteBasket({ v: 1, lines }).lines).toHaveLength(QUOTE_BASKET_MAX_LINES);
  });
});

describe('cleanQuantity', () => {
  it('whole numbers from 1 to the limit', () => {
    expect(cleanQuantity(1)).toBe(1);
    expect(cleanQuantity('25')).toBe(25);
    expect(cleanQuantity(2.9)).toBe(2);
    expect(cleanQuantity(QUOTE_BASKET_MAX_QTY + 1)).toBe(QUOTE_BASKET_MAX_QTY);
    for (const bad of [0, -1, '', ' ', 'abc', null, undefined, Number.NaN, 0.5]) expect(cleanQuantity(bad)).toBeNull();
  });
});
