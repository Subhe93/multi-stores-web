// Typed quantities of one size x quantity grid, and the band a product page
// is in (store app `catalog_quote`, PHASE7-DESIGN.md section 5.3).
//
// A small external store instead of React state on the grid: a row
// subscribes to its own quantity only, so a keystroke re-renders that row and
// the summary, not the other rows. Read with `useSyncExternalStore` through
// selectors that return primitives.

import { useCallback, useSyncExternalStore } from 'react';

export interface GridQuantityStore {
  subscribe(listener: () => void): () => void;
  get(variantId: string): number;
  set(variantId: string, quantity: number): void;
  /** Sets many quantities with one notification. */
  setMany(entries: Readonly<Record<string, number>>): void;
  clear(): void;
  /** Variant ids with a quantity above zero, in the order they were typed. */
  entries(): readonly (readonly [string, number])[];
  total(): number;
  /** Changes on every write: a cheap snapshot for "anything changed". */
  version(): number;
}

export function createGridQuantityStore(): GridQuantityStore {
  const quantities = new Map<string, number>();
  const listeners = new Set<() => void>();
  let total = 0;
  let version = 0;
  let list: readonly (readonly [string, number])[] = [];
  const changed = () => {
    version += 1;
    list = [...quantities.entries()];
    total = list.reduce((sum, [, q]) => sum + q, 0);
    for (const listener of [...listeners]) listener();
  };
  const write = (variantId: string, quantity: number): boolean => {
    const next = Number.isInteger(quantity) && quantity > 0 ? quantity : 0;
    if ((quantities.get(variantId) ?? 0) === next) return false;
    if (next === 0) quantities.delete(variantId);
    else quantities.set(variantId, next);
    return true;
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: (variantId) => quantities.get(variantId) ?? 0,
    set(variantId, quantity) {
      if (write(variantId, quantity)) changed();
    },
    setMany(entries) {
      let any = false;
      for (const [variantId, quantity] of Object.entries(entries)) any = write(variantId, quantity) || any;
      if (any) changed();
    },
    clear() {
      if (quantities.size === 0) return;
      quantities.clear();
      changed();
    },
    entries: () => list,
    total: () => total,
    version: () => version,
  };
}

/** A primitive read of the store; the component re-renders only when it changes. */
export function useGridValue<T extends string | number | boolean | null>(store: GridQuantityStore, select: (store: GridQuantityStore) => T): T {
  const get = useCallback(() => select(store), [store, select]);
  return useSyncExternalStore(store.subscribe, get, get);
}

// ── The band a product page is in, for the tier table ───────────────────────
// The grid publishes the index of its active band under the product id; the
// tier table of the same page highlights that row. No grid on the page: the
// value stays -1 and nothing is highlighted.

const liveBand = new Map<string, number>();
const liveListeners = new Set<() => void>();

export const catalogLiveBand = {
  subscribe(listener: () => void): () => void {
    liveListeners.add(listener);
    return () => {
      liveListeners.delete(listener);
    };
  },
  get: (productId: string): number => liveBand.get(productId) ?? -1,
  set(productId: string, tierIndex: number | null): void {
    const before = liveBand.get(productId) ?? -1;
    const next = tierIndex === null ? -1 : tierIndex;
    if (before === next) return;
    if (tierIndex === null) liveBand.delete(productId);
    else liveBand.set(productId, tierIndex);
    for (const listener of [...liveListeners]) listener();
  },
};

const NO_BAND = () => -1;

/** Index of the band the grid of this product is in; -1 without a grid. */
export function useCatalogLiveBand(productId: string): number {
  const get = useCallback(() => catalogLiveBand.get(productId), [productId]);
  return useSyncExternalStore(catalogLiveBand.subscribe, get, NO_BAND);
}
