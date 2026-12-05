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
import {
  classifyPreviewError,
  couponPreviewKey,
  notePreviewShipping,
  parsePreviewStatic,
  previewShippingVerdict,
  shippingVerdictOf,
  subscribePreviewShipping,
} from '@/lib/couponPreview';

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

// ── Shipping verdict of a pending link code (M182) ───────────────────────────
// The product page's coupon banner records whether a pending code makes
// shipping free (notePreviewShipping). The banner is not always mounted (a
// product layout without the price block, or with its coupon banner off), so
// the hook asks the same endpoint itself when no verdict arrived in time.

/** How long a mounted coupon banner is given to answer before the hook asks. */
export const EARLY_SHIPPING_VERDICT_WAIT_MS = 1_200;

interface VerdictTarget {
  storeId: string;
  marketKey?: string;
  preview: boolean;
  code: string;
  productId: string;
}

const verdictTimers = new Map<string, ReturnType<typeof setTimeout>>();
const verdictInFlight = new Set<string>();
/** Keys whose own request failed and when; asked again after the retry delay. */
const verdictFailed = new Map<string, number>();

function requestVerdict(key: string, target: VerdictTarget): void {
  if (previewShippingVerdict(key) || verdictTimers.has(key) || verdictInFlight.has(key)) return;
  const failedAt = verdictFailed.get(key);
  if (failedAt !== undefined && Date.now() - failedAt < EARLY_SHIPPING_RETRY_MS) return;
  verdictTimers.set(key, setTimeout(() => {
    verdictTimers.delete(key);
    // The banner answered meanwhile: nothing to ask.
    if (previewShippingVerdict(key)) return;
    verdictInFlight.add(key);
    // Promise.resolve().then: a synchronous throw is a failed request too.
    Promise.resolve()
      .then(() => api<unknown>('/promotions/coupon-preview', {
        method: 'POST',
        body: JSON.stringify({
          coupon_code: target.code,
          store_id: target.storeId,
          product_id: target.productId,
          ...(target.marketKey ? { market: target.marketKey, ...(target.preview ? { preview: true } : {}) } : {}),
        }),
      }))
      .then((res) => {
        const s = parsePreviewStatic(res);
        if (!s) throw new Error('unreadable coupon preview');
        verdictFailed.delete(key);
        verdictInFlight.delete(key);
        notePreviewShipping(key, shippingVerdictOf(s));
      })
      .catch((err: unknown) => {
        verdictInFlight.delete(key);
        if (classifyPreviewError(err) === 'invalid') {
          // An unusable code changes nothing about shipping.
          verdictFailed.delete(key);
          notePreviewShipping(key, 'paid');
          return;
        }
        // Unknown stays unknown (no paid figure next to a possibly free
        // code); the next mount asks again after the retry delay.
        verdictFailed.set(key, Date.now());
      });
  }, EARLY_SHIPPING_VERDICT_WAIT_MS));
}

/** Test hook: forget every answer and drop queued requests. */
export function resetEarlyShippingCache(): void {
  for (const batch of batches.values()) if (batch.timer) clearTimeout(batch.timer);
  for (const timer of verdictTimers.values()) clearTimeout(timer);
  verdictTimers.clear();
  verdictInFlight.clear();
  verdictFailed.clear();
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
  const { storeId, marketKey, marketPreview, coupon, items, loading, pendingCouponCode } = useCart();
  const market = useMarket();
  const preferredCountry = usePreferredCountry();
  const storeTax = useStoreTax();
  const { isCompany } = useBuyerType();
  const destination = useDefaultQuoteCountry();
  useSyncExternalStore(subscribe, getVersion, getServerVersion);
  // A campaign-link code still waiting for the first cart line (M182): no
  // figure until the coupon preview answered that the code does not make
  // shipping free for this product. Unknown counts as free, so a paid figure
  // is never shown next to a free-shipping link code. The answer comes from
  // the product page's coupon banner, or from the hook's own request when no
  // banner is mounted (requestVerdict).
  const verdictKey = pendingCouponCode && storeId && productId
    ? couponPreviewKey(storeId, marketKey, pendingCouponCode, productId)
    : '';
  const pendingVerdict = useSyncExternalStore(
    subscribePreviewShipping,
    () => (verdictKey ? previewShippingVerdict(verdictKey) : 'paid'),
    () => null,
  );
  // Asked only where a figure could be shown at all once the verdict is in.
  const wantsVerdict =
    Boolean(verdictKey) && pendingVerdict === null && settings.show_shipping_early === true && needsShipping &&
    scenario !== null && coupon?.freeShipping !== true && loading !== true && (items?.length ?? 0) === 0;
  useEffect(() => {
    if (!wantsVerdict || !verdictKey || !storeId || !pendingCouponCode) return;
    requestVerdict(verdictKey, {
      storeId, marketKey, preview: marketPreview === true, code: pendingCouponCode, productId,
    });
    // `verdictKey` covers the store, market, code and product.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsVerdict, verdictKey]);

  const eligible = earlyShippingEligible({
    enabled: settings.show_shipping_early === true,
    storeId: storeId ?? null,
    country: destination.country,
    countryDone: destination.done,
    preferredCountry,
    pricingMode: storeTax?.pricing_mode ?? null,
    isCompany: isCompany === true,
    couponFreeShipping: coupon?.freeShipping === true || pendingVerdict !== 'paid',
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
