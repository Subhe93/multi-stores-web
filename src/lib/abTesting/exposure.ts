// A/B experiments (M181): what this browser was shown, and the counting
// calls of platform code (cart, checkout).
//
// One localStorage entry per store, `msab:<storeSlug>` (contract 4.2):
// `{ <experiment id>: { v, p: [product ids], t: ms, s: { <event>: 1 }, i } }`
// (`i` = the visitor id the entry was recorded for).
// An entry exists only for a COUNTED visitor (not a bot, consent given when
// the store requires it, never a preview). Without an entry every function
// here is a no-op: no request, and the checkout bodies stay exactly as they
// are for a store without experiments.

import { AB_MAX_CHECKOUT_EXPERIMENTS, AB_VID_RE } from '@multi-stores/core/ab-testing';
import { sendAbEvent, type AbEvent } from './beacon';

export const AB_VID_COOKIE = 'msab_vid';
/** Most experiments remembered per store. */
export const AB_EXPOSURE_MAX = 10;
/** Entries not refreshed for this long are dropped. */
export const AB_EXPOSURE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
/** Most product ids remembered per experiment (the API allows 50 products). */
const AB_EXPOSURE_MAX_PRODUCTS = 50;

const EVENTS: readonly AbEvent[] = ['visitor', 'add_to_cart', 'checkout_started', 'target_missing', 'js_error'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AbExposureEntry {
  v: 'A' | 'B';
  p: string[];
  t: number;
  s: Partial<Record<AbEvent, 1>>;
  /**
   * The visitor id (`msab_vid`) this entry was recorded for. The variant,
   * the products and the "sent" flags all belong to that id: with another
   * id in the cookie the entry counts for nothing until the product page is
   * seen again.
   */
  i?: string;
}

export type AbExposureStore = Record<string, AbExposureEntry>;

export function abExposureKey(storeSlug: string): string {
  return `msab:${storeSlug}`;
}

function parseEntry(raw: unknown, now: number): AbExposureEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 'A' && r.v !== 'B') return null;
  if (typeof r.t !== 'number' || !Number.isFinite(r.t) || now - r.t >= AB_EXPOSURE_MAX_AGE_MS) return null;
  const p = Array.isArray(r.p) ? r.p.filter((x): x is string => typeof x === 'string' && UUID_RE.test(x)) : [];
  const s: AbExposureEntry['s'] = {};
  if (r.s && typeof r.s === 'object' && !Array.isArray(r.s)) {
    for (const event of EVENTS) if ((r.s as Record<string, unknown>)[event] === 1) s[event] = 1;
  }
  const i = typeof r.i === 'string' && AB_VID_RE.test(r.i) ? r.i : null;
  return { v: r.v, p: p.slice(0, AB_EXPOSURE_MAX_PRODUCTS), t: r.t, s, ...(i ? { i } : null) };
}

/** The valid, unexpired entries of a store; `{}` when there are none. */
export function readAbExposures(storeSlug: string, now: number = Date.now()): AbExposureStore {
  const store: AbExposureStore = {};
  if (typeof window === 'undefined' || !storeSlug) return store;
  let parsed: unknown;
  try {
    const raw = window.localStorage.getItem(abExposureKey(storeSlug));
    if (!raw) return store;
    parsed = JSON.parse(raw);
  } catch {
    return store;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return store;
  const entries: Array<[string, AbExposureEntry]> = [];
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!UUID_RE.test(id)) continue;
    const entry = parseEntry(value, now);
    if (entry) entries.push([id, entry]);
  }
  // Newest first; the cap drops the oldest.
  entries.sort((a, b) => b[1].t - a[1].t);
  for (const [id, entry] of entries.slice(0, AB_EXPOSURE_MAX)) store[id] = entry;
  return store;
}

function writeAbExposures(storeSlug: string, store: AbExposureStore): void {
  try {
    const key = abExposureKey(storeSlug);
    if (Object.keys(store).length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(store));
  } catch {
    // Storage blocked or full: this visit is simply not followed further.
  }
}

/** Remembers that this (counted) visitor saw `productId` in the experiment. */
export function recordAbExposure(
  storeSlug: string,
  experimentId: string,
  variant: 'A' | 'B',
  productId: string,
  now: number = Date.now(),
): void {
  if (typeof window === 'undefined' || !storeSlug) return;
  const store = readAbExposures(storeSlug, now);
  const vid = readAbVisitorId();
  // An entry of another visitor id (the cookie was lost or replaced while
  // the storage survived) starts over: its flags were sent for the old id.
  const prev = store[experimentId] && ownsEntry(store[experimentId], vid) ? store[experimentId] : undefined;
  const products = prev ? prev.p.filter((id) => id !== productId) : [];
  products.push(productId);
  const owner = vid ?? prev?.i;
  store[experimentId] = {
    v: variant,
    p: products.slice(-AB_EXPOSURE_MAX_PRODUCTS),
    t: now,
    s: prev ? prev.s : {},
    ...(owner ? { i: owner } : null),
  };
  const kept = Object.entries(store)
    .sort((a, b) => b[1].t - a[1].t)
    .slice(0, AB_EXPOSURE_MAX);
  writeAbExposures(storeSlug, Object.fromEntries(kept));
}

/** Forgets one experiment (a visitor who no longer consents to statistics). */
export function dropAbExposure(storeSlug: string, experimentId: string): void {
  if (typeof window === 'undefined' || !storeSlug) return;
  const store = readAbExposures(storeSlug);
  if (!store[experimentId]) return;
  delete store[experimentId];
  writeAbExposures(storeSlug, store);
}

/**
 * Sets the "sent" flag of an event. True when it was not set before (the
 * caller then sends); false without an exposure entry or when already sent.
 */
export function markAbEvent(storeSlug: string, experimentId: string, event: AbEvent): boolean {
  if (typeof window === 'undefined' || !storeSlug) return false;
  const store = readAbExposures(storeSlug);
  const entry = store[experimentId];
  if (!entry || entry.s[event] === 1) return false;
  entry.s[event] = 1;
  writeAbExposures(storeSlug, store);
  return true;
}

/** The visitor id of the `msab_vid` cookie, or null. */
export function readAbVisitorId(): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const parts = `; ${document.cookie}`.split(`; ${AB_VID_COOKIE}=`);
    if (parts.length < 2) return null;
    const value = (parts.pop() as string).split(';')[0];
    return AB_VID_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Whether an entry belongs to the visitor id of the cookie. */
function ownsEntry(entry: AbExposureEntry, vid: string | null): boolean {
  return !entry.i || !vid || entry.i === vid;
}

/** `visitor` requests in flight, per store, experiment and visitor id. */
const pendingVisitor = new Map<string, Promise<boolean>>();
/** Other events in flight (or waiting for their `visitor`). */
const inFlight = new Set<string>();

/**
 * Resolves true once the API accepted the `visitor` event of this visitor
 * (now, or on an earlier page view). One request at a time per experiment:
 * every caller waits on the same promise.
 */
function confirmVisitor(storeSlug: string, experimentId: string, vid: string): Promise<boolean> {
  const key = `${storeSlug}|${experimentId}|${vid}`;
  let pending = pendingVisitor.get(key);
  if (!pending) {
    pending = sendAbEvent(storeSlug, { experiment_id: experimentId, vid, event: 'visitor' }).then((ok) => {
      pendingVisitor.delete(key);
      if (ok && readAbVisitorId() === vid) markAbEvent(storeSlug, experimentId, 'visitor');
      return ok;
    });
    pendingVisitor.set(key, pending);
  }
  return pending;
}

/**
 * Sends an event once per browser, visitor id and experiment.
 *
 * The API counts every other event only after the `visitor` of the same
 * visitor (contract 4.3), and answers 204 either way. So an event raised
 * while `visitor` is still on its way (experiment JS that throws at once, a
 * fast add to cart) waits for that request instead of racing it, and is
 * dropped, unflagged, when `visitor` fails: it is then sent again the next
 * time it happens. A flag is set only after the API accepted the request.
 */
export function sendAbEventOnce(
  storeSlug: string,
  experimentId: string,
  event: AbEvent,
  productId?: string,
): void {
  const vid = readAbVisitorId();
  if (!vid) return;
  const entry = readAbExposures(storeSlug)[experimentId];
  if (!entry || !ownsEntry(entry, vid) || entry.s[event] === 1) return;
  if (event === 'visitor') {
    void confirmVisitor(storeSlug, experimentId, vid);
    return;
  }
  const key = `${storeSlug}|${experimentId}|${vid}|${event}`;
  if (inFlight.has(key)) return;
  inFlight.add(key);
  const body = { experiment_id: experimentId, vid, event, ...(productId ? { product_id: productId } : null) };
  const done = (ok: boolean) => {
    inFlight.delete(key);
    if (ok && readAbVisitorId() === vid) markAbEvent(storeSlug, experimentId, event);
  };
  if (entry.s.visitor === 1) {
    // Synchronous on purpose: the click that raised the event may navigate.
    void sendAbEvent(storeSlug, body).then(done);
    return;
  }
  void confirmVisitor(storeSlug, experimentId, vid)
    .then((visitorOk) => (visitorOk ? sendAbEvent(storeSlug, body) : false))
    .then(done, () => done(false));
}

/** Cart: `productId` was added. One event per experiment that showed it. */
export function abTrackAddToCart(storeSlug: string | null | undefined, productId: string | null | undefined): void {
  try {
    if (!storeSlug || !productId) return;
    const store = readAbExposures(storeSlug);
    for (const [id, entry] of Object.entries(store)) {
      if (entry.p.includes(productId)) sendAbEventOnce(storeSlug, id, 'add_to_cart', productId);
    }
  } catch {
    // Counting never breaks the cart.
  }
}

/** Checkout opened with these cart products: one event per exposed experiment. */
export function abTrackCheckoutStarted(
  storeSlug: string | null | undefined,
  productIds: ReadonlyArray<string | null | undefined>,
): void {
  try {
    if (!storeSlug) return;
    const store = readAbExposures(storeSlug);
    for (const [id, entry] of Object.entries(store)) {
      const match = productIds.find((productId) => typeof productId === 'string' && entry.p.includes(productId));
      if (match) sendAbEventOnce(storeSlug, id, 'checkout_started', match);
    }
  } catch {
    // Counting never breaks the checkout.
  }
}

/**
 * `{ ab }` fragment of the order / Kustom session body (contract 4.4), or
 * `{}` when this browser has no exposure for the store: the body is then
 * exactly the body of a store without experiments.
 */
export function abCheckoutBody(storeSlug: string | null | undefined): { ab?: { vid: string; experiments: string[] } } {
  try {
    if (!storeSlug) return {};
    const vid = readAbVisitorId();
    if (!vid) return {};
    // Only what THIS visitor id was shown: an entry of another id names a
    // variant the server could not confirm for it.
    const experiments = Object.entries(readAbExposures(storeSlug))
      .filter(([, entry]) => ownsEntry(entry, vid))
      .map(([id]) => id)
      .slice(0, AB_MAX_CHECKOUT_EXPERIMENTS);
    return experiments.length ? { ab: { vid, experiments } } : {};
  } catch {
    return {};
  }
}
