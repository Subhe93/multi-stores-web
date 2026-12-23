'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { previewViewerHeaders } from '@/lib/storePreview';
import {
  buildCartFieldsBody,
  cartFieldsKey,
  readCartFieldsAnswer,
  type CartFieldsEntry,
} from '@/lib/cartLineFields';
import type { CartItem } from '@/hooks/useCart';

/** Field definitions of one incomplete line, as the cart form needs them. */
export type LineFieldsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; entry: CartFieldsEntry | null };

/**
 * QShot hand-off: the personalization fields of the cart lines that still
 * lack required values (`personalizationIncomplete`), read once per product
 * from `POST /storefront/:slug/cart-fields`. Carts without such a line make
 * no request. Returns the state per line id and a retry.
 */
export function useCartLineFields(
  items: readonly CartItem[],
  storeSlug: string | undefined,
  locale: string,
): { byLine: Record<string, LineFieldsState>; retry: () => void } {
  const flagged = useMemo(() => items.filter((i) => i.personalizationIncomplete === true), [items]);
  const wanted = useMemo(
    () => Array.from(new Set(flagged.map(cartFieldsKey))).sort().join(','),
    [flagged],
  );
  const [entries, setEntries] = useState<Record<string, CartFieldsEntry | null>>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!storeSlug || !wanted) return;
    const missing = flagged.filter((l) => {
      const key = cartFieldsKey(l);
      return !(key in entries) && !failed[key];
    });
    if (missing.length === 0) return;
    let cancelled = false;
    const body = buildCartFieldsBody(missing, locale);
    api<unknown>(`/storefront/${encodeURIComponent(storeSlug)}/cart-fields`, {
      method: 'POST',
      headers: previewViewerHeaders(storeSlug),
      body: JSON.stringify({ ...(body.locale ? { locale: body.locale } : {}), lines: body.lines }),
    })
      .then((raw) => {
        if (cancelled) return;
        const answer = readCartFieldsAnswer(raw, body.keys);
        setEntries((prev) => ({ ...prev, ...answer }));
      })
      .catch(() => {
        if (cancelled) return;
        setFailed((prev) => {
          const next = { ...prev };
          for (const key of body.keys) next[key] = true;
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
    // `wanted` stands for the flagged products; `attempt` re-runs after a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSlug, locale, wanted, attempt]);

  const retry = useCallback(() => {
    setFailed({});
    // A product that answered null (e.g. briefly unpublished) is asked again.
    setEntries((prev) => {
      const next: Record<string, CartFieldsEntry | null> = {};
      for (const [key, entry] of Object.entries(prev)) if (entry) next[key] = entry;
      return next;
    });
    setAttempt((n) => n + 1);
  }, []);

  const byLine = useMemo(() => {
    const out: Record<string, LineFieldsState> = {};
    for (const line of flagged) {
      const key = cartFieldsKey(line);
      out[line.id] = key in entries
        ? { status: 'ready', entry: entries[key] ?? null }
        : failed[key]
          ? { status: 'error' }
          : { status: 'loading' };
    }
    return out;
  }, [flagged, entries, failed]);

  return { byLine, retry };
}
