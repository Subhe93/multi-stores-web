// Request basket of the `catalog_quote` store app (plans/namez-business/
// PHASE6-DESIGN.md, section 6.1). A module store: no React provider, so no
// layout and no provider tree of the storefront is touched. Only components
// of the app import this file; a store without the app never loads it.
//
// The basket holds variant ids and quantities only. Names and prices always
// come from the server preview, and the server recomputes everything again on
// submit. It has nothing to do with the shopping cart and never reads its key.

import { useCallback, useMemo, useSyncExternalStore } from 'react';

export const QUOTE_BASKET_KEY_PREFIX = 'ms-quote-basket:v1:';
/** Same limits as the API (catalog-quote.constants.ts). */
export const QUOTE_BASKET_MAX_LINES = 200;
export const QUOTE_BASKET_MAX_QTY = 100_000;
export const QUOTE_BASKET_MAX_TOTAL = 1_000_000;

export interface QuoteBasketLine {
  variant_id: string;
  product_id: string;
  quantity: number;
  /** Epoch milliseconds of the first add. */
  added_at: number;
}

export interface QuoteBasket {
  v: 1;
  lines: QuoteBasketLine[];
  updated_at: number;
}

export type QuoteBasketAddResult = { ok: true } | { ok: false; reason: 'LINES_LIMIT' | 'TOTAL_LIMIT' | 'INVALID' };

const EMPTY: QuoteBasket = Object.freeze({ v: 1 as const, lines: Object.freeze([]) as unknown as QuoteBasketLine[], updated_at: 0 });

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const quoteBasketKey = (storeId: string) => `${QUOTE_BASKET_KEY_PREFIX}${storeId}`;

/** A whole quantity between 1 and the limit, or null. */
export function cleanQuantity(raw: unknown): number | null {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const whole = Math.floor(n);
  if (whole < 1) return null;
  return Math.min(whole, QUOTE_BASKET_MAX_QTY);
}

/** Defensive read of a stored value: anything malformed is dropped. */
export function parseQuoteBasket(raw: unknown): QuoteBasket {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return EMPTY;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY;
  const obj = value as Record<string, unknown>;
  if (obj.v !== 1 || !Array.isArray(obj.lines)) return EMPTY;
  const seen = new Set<string>();
  const lines: QuoteBasketLine[] = [];
  for (const entry of obj.lines) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.variant_id !== 'string' || !ID.test(e.variant_id)) continue;
    if (typeof e.product_id !== 'string' || !ID.test(e.product_id)) continue;
    const quantity = cleanQuantity(e.quantity);
    if (quantity === null || seen.has(e.variant_id)) continue;
    // A line that would take the basket over the total limit is dropped.
    if (totalPiecesOf(lines) + quantity > QUOTE_BASKET_MAX_TOTAL) continue;
    seen.add(e.variant_id);
    lines.push({
      variant_id: e.variant_id,
      product_id: e.product_id,
      quantity,
      added_at: typeof e.added_at === 'number' && Number.isFinite(e.added_at) ? e.added_at : 0,
    });
    if (lines.length >= QUOTE_BASKET_MAX_LINES) break;
  }
  if (lines.length === 0) return EMPTY;
  return { v: 1, lines, updated_at: typeof obj.updated_at === 'number' && Number.isFinite(obj.updated_at) ? obj.updated_at : 0 };
}

interface Entry {
  basket: QuoteBasket;
  loaded: boolean;
  listeners: Set<() => void>;
}

const entries = new Map<string, Entry>();
let storageBound = false;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    // Storage blocked (private mode, cookie settings): memory only.
    return null;
  }
}

function entryOf(storeId: string): Entry {
  let entry = entries.get(storeId);
  if (!entry) {
    entry = { basket: EMPTY, loaded: false, listeners: new Set() };
    entries.set(storeId, entry);
  }
  if (!entry.loaded && typeof window !== 'undefined') {
    entry.loaded = true;
    try {
      entry.basket = parseQuoteBasket(storage()?.getItem(quoteBasketKey(storeId)) ?? null);
    } catch {
      entry.basket = EMPTY;
    }
  }
  return entry;
}

function commit(storeId: string, lines: QuoteBasketLine[]): void {
  const entry = entryOf(storeId);
  entry.basket = lines.length ? { v: 1, lines, updated_at: Date.now() } : EMPTY;
  try {
    const store = storage();
    if (store) {
      if (lines.length) store.setItem(quoteBasketKey(storeId), JSON.stringify(entry.basket));
      else store.removeItem(quoteBasketKey(storeId));
    }
  } catch {
    // Quota or blocked storage: the basket lives on in memory for this tab.
  }
  for (const listener of [...entry.listeners]) listener();
}

/** Another tab changed a basket: reread it and tell the subscribers. */
function onStorage(event: StorageEvent): void {
  // `key === null` is a `clear()` of the whole storage.
  for (const [storeId, entry] of entries) {
    if (event.key !== null && event.key !== quoteBasketKey(storeId)) continue;
    let next: QuoteBasket = EMPTY;
    try {
      next = parseQuoteBasket(event.key === null ? null : event.newValue);
    } catch {
      next = EMPTY;
    }
    if (JSON.stringify(next.lines) === JSON.stringify(entry.basket.lines)) continue;
    entry.basket = next;
    for (const listener of [...entry.listeners]) listener();
  }
}

export const quoteBasket = {
  subscribe(storeId: string, listener: () => void): () => void {
    const entry = entryOf(storeId);
    entry.listeners.add(listener);
    if (!storageBound && typeof window !== 'undefined') {
      storageBound = true;
      window.addEventListener('storage', onStorage);
    }
    return () => {
      entry.listeners.delete(listener);
    };
  },

  /** Stable between changes (required by useSyncExternalStore). */
  getSnapshot(storeId: string): QuoteBasket {
    return entryOf(storeId).basket;
  },

  /** The server and the hydration render always see an empty basket. */
  getServerSnapshot(): QuoteBasket {
    return EMPTY;
  },

  /** Adds a quantity; the same variant twice is one line. */
  add(storeId: string, line: { variant_id: string; product_id: string; quantity: number }): QuoteBasketAddResult {
    const quantity = cleanQuantity(line.quantity);
    if (quantity === null || !ID.test(line.variant_id) || !ID.test(line.product_id)) return { ok: false, reason: 'INVALID' };
    const lines = entryOf(storeId).basket.lines;
    const at = lines.findIndex((l) => l.variant_id === line.variant_id);
    // The API refuses a request above the total limit: nothing is added.
    const added = at >= 0 ? Math.min(lines[at].quantity + quantity, QUOTE_BASKET_MAX_QTY) - lines[at].quantity : quantity;
    if (totalPiecesOf(lines) + added > QUOTE_BASKET_MAX_TOTAL) return { ok: false, reason: 'TOTAL_LIMIT' };
    if (at >= 0) {
      const next = lines.slice();
      next[at] = { ...lines[at], quantity: lines[at].quantity + added };
      commit(storeId, next);
      return { ok: true };
    }
    if (lines.length >= QUOTE_BASKET_MAX_LINES) return { ok: false, reason: 'LINES_LIMIT' };
    commit(storeId, [...lines, { variant_id: line.variant_id, product_id: line.product_id, quantity, added_at: Date.now() }]);
    return { ok: true };
  },

  /**
   * Sets the quantity of a line; an invalid quantity changes nothing. The
   * quantity is cut to what the total limit of the basket still allows.
   */
  setQuantity(storeId: string, variantId: string, raw: number): void {
    const wanted = cleanQuantity(raw);
    if (wanted === null) return;
    const lines = entryOf(storeId).basket.lines;
    const at = lines.findIndex((l) => l.variant_id === variantId);
    if (at < 0) return;
    const others = totalPiecesOf(lines) - lines[at].quantity;
    const quantity = Math.max(1, Math.min(wanted, QUOTE_BASKET_MAX_TOTAL - others));
    if (lines[at].quantity === quantity) return;
    const next = lines.slice();
    next[at] = { ...lines[at], quantity };
    commit(storeId, next);
  },

  remove(storeId: string, variantIds: string | readonly string[]): void {
    const drop = new Set(typeof variantIds === 'string' ? [variantIds] : variantIds);
    const lines = entryOf(storeId).basket.lines;
    const next = lines.filter((l) => !drop.has(l.variant_id));
    if (next.length !== lines.length) commit(storeId, next);
  },

  clear(storeId: string): void {
    if (entryOf(storeId).basket.lines.length) commit(storeId, []);
  },
};

/** Specs only: forget every loaded basket and the storage listener. */
export function resetQuoteBasketsForTest(): void {
  if (storageBound && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  storageBound = false;
  entries.clear();
}

export function totalPiecesOf(lines: readonly QuoteBasketLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}

/** The basket of one store. Empty on the server and while hydrating. */
export function useQuoteBasket(storeId: string) {
  const subscribe = useCallback((listener: () => void) => quoteBasket.subscribe(storeId, listener), [storeId]);
  const getSnapshot = useCallback(() => quoteBasket.getSnapshot(storeId), [storeId]);
  const basket = useSyncExternalStore(subscribe, getSnapshot, quoteBasket.getServerSnapshot);
  return useMemo(
    () => ({
      lines: basket.lines,
      totalPieces: totalPiecesOf(basket.lines),
      add: (line: { variant_id: string; product_id: string; quantity: number }) => quoteBasket.add(storeId, line),
      setQuantity: (variantId: string, quantity: number) => quoteBasket.setQuantity(storeId, variantId, quantity),
      remove: (variantIds: string | readonly string[]) => quoteBasket.remove(storeId, variantIds),
      clear: () => quoteBasket.clear(storeId),
    }),
    [basket, storeId],
  );
}
