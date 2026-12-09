'use client';

// One supplier-facts read per product and locale, shared by every block of
// the page that needs it (facts, other versions, the article numbers of the
// grid). In-memory only: the first caller starts the request, the others get
// the same promise. Off (`enabled: false`, i.e. the store has no supplier
// app) nothing is requested at all.

import { useEffect, useState } from 'react';
import { fetchSupplierFacts, type SupplierFacts } from './api';

const cache = new Map<string, Promise<SupplierFacts | null>>();

const keyOf = (storeSlug: string, productId: string, locale: string) => `${storeSlug}\n${productId}\n${locale}`;

function load(storeSlug: string, productId: string, locale: string): Promise<SupplierFacts | null> {
  const key = keyOf(storeSlug, productId, locale);
  let pending = cache.get(key);
  if (!pending) {
    pending = fetchSupplierFacts(storeSlug, productId, locale);
    cache.set(key, pending);
  }
  return pending;
}

/** The facts of the product, or null while loading, when off, or when there are none. */
export function useSupplierFacts(storeSlug: string, productId: string | null | undefined, locale: string, enabled: boolean): SupplierFacts | null {
  const key = enabled && productId ? keyOf(storeSlug, productId, locale) : '';
  const [state, setState] = useState<{ key: string; facts: SupplierFacts | null }>({ key: '', facts: null });

  useEffect(() => {
    if (!key || !productId) return;
    let alive = true;
    void load(storeSlug, productId, locale).then((facts) => {
      if (alive) setState({ key, facts });
    });
    return () => {
      alive = false;
    };
  }, [key, storeSlug, productId, locale]);

  // Never read during render from the cache: the first client render must
  // equal the server markup, which has no facts.
  return key && state.key === key ? state.facts : null;
}

/** Specs only. */
export function resetSupplierFactsForTest(): void {
  cache.clear();
}
