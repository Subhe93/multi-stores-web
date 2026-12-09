'use client';

// Server prices of the request basket (store app `catalog_quote`): one
// preview call per change of the lines, debounced, the previous call
// aborted. Names and prices are never computed in the browser.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { previewQuote, QuoteApiError, type QuotePreview } from '@/lib/quoteRequest/api';
import type { QuoteBasketLine } from '@/lib/quoteRequest/basketStore';

export const QUOTE_PREVIEW_DEBOUNCE_MS = 350;

export interface QuotePreviewState {
  /** The answer for the current lines; null while empty or not loaded yet. */
  data: QuotePreview | null;
  loading: boolean;
  failed: boolean;
  /** The failure is the API's "request too large" answer: a retry cannot help. */
  tooLarge: boolean;
  retry: () => void;
}

export function useQuotePreview(
  storeSlug: string,
  lines: readonly QuoteBasketLine[],
  options: { locale?: string; marketKey?: string; enabled?: boolean },
): QuotePreviewState {
  const { locale, marketKey } = options;
  const enabled = options.enabled !== false;
  // One string per basket content: the effect reruns only on a real change.
  const key = useMemo(() => JSON.stringify(lines.map((l) => [l.variant_id, l.quantity])), [lines]);
  const [state, setState] = useState<{ key: string; data: QuotePreview | null; failed: boolean; tooLarge?: boolean }>({
    key: '',
    data: null,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const body = (JSON.parse(key) as [string, number][]).map(([variant_id, quantity]) => ({ variant_id, quantity }));
    if (body.length === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      previewQuote(
        storeSlug,
        { lines: body, ...(locale ? { locale } : {}), ...(marketKey ? { market_key: marketKey } : {}) },
        controller.signal,
      )
        .then((data) => {
          if (!controller.signal.aborted) setState({ key, data, failed: false });
        })
        .catch((err: unknown) => {
          // The last good answer stays visible; the caller shows a retry.
          const tooLarge = err instanceof QuoteApiError && err.code === 'QUOTE_LIMIT_EXCEEDED';
          if (!controller.signal.aborted) setState((prev) => ({ key, data: prev.data, failed: true, tooLarge }));
        });
    }, QUOTE_PREVIEW_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, key, storeSlug, locale, marketKey, attempt]);

  const retry = useCallback(() => {
    setState((prev) => ({ ...prev, key: '' }));
    setAttempt((n) => n + 1);
  }, []);
  const empty = lines.length === 0;
  return {
    data: empty ? null : state.data,
    loading: enabled && !empty && state.key !== key,
    failed: !empty && state.key === key && state.failed,
    tooLarge: !empty && state.key === key && state.failed && state.tooLarge === true,
    retry,
  };
}
