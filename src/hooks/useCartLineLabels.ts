'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { previewViewerHeaders } from '@/lib/storePreview';
import {
  buildCartFieldsBody,
  cartFieldsKey,
  readCartFieldsAnswer,
  unlabelledLineDisplay,
  type CartFieldsEntry,
} from '@/lib/cartLineFields';
import type { CartItem } from '@/hooks/useCart';

/** A line that carries personalization values but no resolved labels. */
function needsLabels(item: CartItem): boolean {
  return (
    (!item.customFieldDisplay || item.customFieldDisplay.length === 0) &&
    !!item.customFields &&
    Object.keys(item.customFields).length > 0
  );
}

/**
 * Hand-off lines (`?c=`) arrive with values keyed by field id and no labels,
 * so the cart could only print the bare value. Reads the field definitions
 * once per product from `POST /storefront/:slug/cart-fields` and lays
 * "label: value" lines over those items (display only, nothing is stored).
 * Carts without such a line make no request; any failure keeps the items as
 * they are.
 */
export function useCartLineLabels<T extends CartItem>(
  items: readonly T[],
  storeSlug: string | undefined,
  locale: string,
  primaryLocale: string,
): T[] {
  const wantedLines = useMemo(() => items.filter(needsLabels), [items]);
  const wanted = useMemo(
    () => Array.from(new Set(wantedLines.map(cartFieldsKey))).sort().join(','),
    [wantedLines],
  );
  const [entries, setEntries] = useState<Record<string, CartFieldsEntry | null>>({});

  useEffect(() => {
    if (!storeSlug || !wanted) return;
    const missing = wantedLines.filter((l) => !(cartFieldsKey(l) in entries));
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
        setEntries((prev) => ({ ...prev, ...readCartFieldsAnswer(raw, body.keys) }));
      })
      // No labels on failure: the bare values stay, as before.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // `wanted` stands for the products that need labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSlug, locale, wanted]);

  return useMemo(() => {
    if (wantedLines.length === 0) return items as T[];
    return items.map((item) => {
      if (!needsLabels(item)) return item;
      const entry = entries[cartFieldsKey(item)];
      if (!entry) return item;
      const display = unlabelledLineDisplay(entry, item.customFields ?? {}, locale, primaryLocale);
      return display.length > 0 ? { ...item, customFieldDisplay: display } : item;
    });
  }, [items, wantedLines, entries, locale, primaryLocale]);
}
