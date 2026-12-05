'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import { useCart } from '@/hooks/useCart';
import { useMarket, usePreferredCountry } from '@/hooks/useMarket';
import { useBuyerType } from '@/hooks/useBuyerType';
import { useStoreTax } from '@/hooks/useStoreTax';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useDefaultQuoteCountry } from '@/hooks/useCartQuote';
import {
  EARLY_SHIPPING_MAX_SCENARIOS,
  buildEarlyShippingBody,
  earlyShippingEligible,
  earlyShippingGroupKey,
  earlyShippingKey,
  normalizeEarlyShippingCosts,
  normalizeEarlyShippingScenario,
  type EarlyShippingScenario,
  type EarlyShippingTarget,
} from '@/lib/earlyShipping';

// ── Early shipping figure (M177 step 2) ──────────────────────────────────────
// POST /shipping/early-cost prices one product for several (quantity, line
// total) scenarios with the checkout formula. Every card and the buy line of
// a product page ask through this hook; requests made within
// EARLY_SHIPPING_BATCH_MS for the same store, market, product and country go
// out as ONE request. Answers are kept for the session; a FAILED request is
// not an answer: it shows nothing and is asked again by the next mount (or
// scenario change) once EARLY_SHIPPING_RETRY_MS has passed. Only mounted when
// the store switch is on (see EarlyShippingLine).

/** Window in which the scenarios of one render are collected. */
export const EARLY_SHIPPING_BATCH_MS = 30;
/** How long a failed request is not repeated (no retry storm). */
export const EARLY_SHIPPING_RETRY_MS = 30_000;

export type EarlyShippingState =
  /** Not eligible, or the answer says "do not show". */
  | { status: 'hidden'; cost: null }
  | { status: 'loading'; cost: null }
  /** `cost` in the shown currency; 0 = free. */
  | { status: 'ready'; cost: number };

interface Batch {
  target: EarlyShippingTarget;
  scenarios: Map<string, EarlyShippingScenario>;
  timer: ReturnType<typeof setTimeout> | null;
}

const cache = new Map<string, number | null>();
/** Failed keys and when they failed; never shown, retried after the delay. */
const failed = new Map<string, number>();
const inFlight = new Set<string>();
const batches = new Map<string, Batch>();
const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const getVersion = (): number => version;
const getServerVersion = (): number => 0;

function flush(groupKey: string): void {
  const batch = batches.get(groupKey);
  if (!batch) return;
  batches.delete(groupKey);
  if (batch.timer) clearTimeout(batch.timer);
  const keys = [...batch.scenarios.keys()];
  const scenarios = [...batch.scenarios.values()];
  const settle = (costs: (number | null)[] | null) => {
    const now = Date.now();
    keys.forEach((key, i) => {
      if (costs) {
        cache.set(key, costs[i] ?? null);
        failed.delete(key);
      } else {
        failed.set(key, now);
      }
      inFlight.delete(key);
    });
    notify();
  };
  api<unknown>('/shipping/early-cost', {
    method: 'POST',
    body: JSON.stringify(buildEarlyShippingBody(batch.target, scenarios)),
  })
    .then((res) => settle(normalizeEarlyShippingCosts(res, scenarios.length)))
    // A failed request shows nothing and is not cached as an answer.
    .catch(() => settle(null));
}

function request(target: EarlyShippingTarget, scenario: EarlyShippingScenario): void {
  const key = earlyShippingKey(target, scenario);
  if (cache.has(key) || inFlight.has(key)) return;
  const failedAt = failed.get(key);
  if (failedAt !== undefined && Date.now() - failedAt < EARLY_SHIPPING_RETRY_MS) return;
  inFlight.add(key);
  const groupKey = earlyShippingGroupKey(target);
  let batch = batches.get(groupKey);
  if (!batch) {
    batch = { target, scenarios: new Map(), timer: null };
    batches.set(groupKey, batch);
    batch.timer = setTimeout(() => flush(groupKey), EARLY_SHIPPING_BATCH_MS);
  }
  batch.scenarios.set(key, scenario);
  if (batch.scenarios.size >= EARLY_SHIPPING_MAX_SCENARIOS) flush(groupKey);
}

/** Test hook: forget every answer and drop queued requests. */
export function resetEarlyShippingCache(): void {
  for (const batch of batches.values()) if (batch.timer) clearTimeout(batch.timer);
  batches.clear();
  cache.clear();
  failed.clear();
  inFlight.clear();
  version = 0;
}

/**
 * Cheapest delivery cost of `scenario` for `productId` in the cart quote's
 * default country, or 'hidden' when no figure may be shown (see
 * `earlyShippingEligible`; also a null scenario and a null answer).
 */
export function useEarlyShippingCost(
  productId: string,
  scenario: EarlyShippingScenario | null,
  needsShipping: boolean,
): EarlyShippingState {
  const settings = useCheckoutSettings();
  const { storeId, marketKey, marketPreview, coupon, items, loading } = useCart();
  const market = useMarket();
  const preferredCountry = usePreferredCountry();
  const storeTax = useStoreTax();
  const { isCompany } = useBuyerType();
  const destination = useDefaultQuoteCountry();
  useSyncExternalStore(subscribe, getVersion, getServerVersion);

  const eligible = earlyShippingEligible({
    enabled: settings.show_shipping_early === true,
    storeId: storeId ?? null,
    country: destination.country,
    countryDone: destination.done,
    preferredCountry,
    pricingMode: storeTax?.pricing_mode ?? null,
    isCompany: isCompany === true,
    couponFreeShipping: coupon?.freeShipping === true,
    needsShipping,
    // Checkout prices the whole cart: no figure once it holds anything.
    cartEmpty: loading !== true && (items?.length ?? 0) === 0,
  });
  const sent = eligible && productId ? normalizeEarlyShippingScenario(scenario) : null;
  const target: EarlyShippingTarget | null =
    sent && storeId && destination.country
      ? {
          storeId,
          // Same market reference as the cart quote (useCart), else the page market.
          marketKey: marketKey ?? market?.key ?? null,
          preview: marketPreview === true,
          productId,
          country: destination.country,
        }
      : null;
  const key = target && sent ? earlyShippingKey(target, sent) : '';

  useEffect(() => {
    if (!key || !target || !sent) return;
    request(target, sent);
    // `key` covers every input of the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!key) return { status: 'hidden', cost: null };
  if (!cache.has(key)) return { status: failed.has(key) && !inFlight.has(key) ? 'hidden' : 'loading', cost: null };
  const cost = cache.get(key);
  return typeof cost === 'number' ? { status: 'ready', cost } : { status: 'hidden', cost: null };
}
