'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { trackingBody } from '@/lib/trackEvents';
import { abCheckoutBody } from '@/lib/abTesting/exposure';
import { readUnavailableError, unavailableRefKey, type UnavailableRef } from '@/lib/cartUnavailable';
import { kustomRefusalReason, type KustomRefusalReason } from '@/lib/kustomRefusal';
import { apiErrorCode } from '@/lib/checkoutPayment';
import type { CartItem } from '@/hooks/useCart';
import {
  normalizeB2bNetTotals,
  normalizeTaxExemptReason,
  normalizeTaxLines,
  normalizeTaxPricingMode,
  type B2bNetTotals,
  type TaxExemptReason,
  type TaxLine,
  type TaxPricingMode,
} from '@/lib/tax';
import { normalizeQuoteTaxExemption, type QuoteTaxExemption } from '@/lib/taxExemption';
import { readRequiresShippingFlag } from '@/lib/requiresShipping';

// ── Kustom-first checkout session ─────────────────────────────────────────────
// Talks to /payments/kustom/checkout/session (plans/kustom-integration/
// API-CONTRACT-B.md). The session mirrors the cart: it is created once per
// store visit, remembered in sessionStorage so a reload resumes it, and every
// change of lines / coupon / notes is pushed with a debounced PUT while the
// Kustom iframe is suspended.

/** Same shape POST /cart/items accepts (see API-CONTRACT-B `CartLine`). */
export interface KustomCartLine {
  product_id?: string;
  custom_product_id?: string;
  variant_id?: string;
  bundle_offer_id?: string;
  quantity: number;
  custom_fields?: Record<string, unknown>;
  /** Designer app (M4.2): the line's design; replaces `custom_fields`. */
  design_id?: string;
  /** Guest designer lines: the design's access token (a logged-in owner
   *  is identified by the JWT instead). Only ever sent in request bodies. */
  design_token?: string;
}

/** `totals` of a session response (API-CONTRACT-TAX §3): what the iframe
 *  will charge, so the summary next to it shows the same figures. */
export interface KustomSessionTotals {
  subtotal: number;
  shipping_cost: number;
  /** True when shipping was priced for a destination (0 = free shipping).
   *  Absent from older APIs: then 0 is treated as not yet known. */
  shipping_quoted?: boolean;
  discount_amount: number;
  tax_lines: TaxLine[];
  tax_total: number;
  /** Grand total incl. tax (Kustom prices are tax inclusive by definition). */
  total: number;
  pricing_mode: TaxPricingMode;
  /** ISO 4217 code the session is priced in; absent on older API builds. */
  currency?: string;
  /** b2b app, company session: net figures (M2-DESIGN D3); null otherwise. */
  b2b?: B2bNetTotals | null;
  /** b2b app M2.5: the session is tax exempt (reverse charge / customer
   *  exemption); present only when the API reported an exemption block. */
  tax_exempt_reason?: TaxExemptReason | null;
  tax_exemption?: QuoteTaxExemption | null;
  /** Per-line amounts when the API sends them (quote-shaped `items`). */
  items?: unknown;
  /** Present (false) only when no line of the session needs shipping
   *  (services / digital products); read through `lib/requiresShipping`. */
  requires_shipping?: false;
}

/** Company prefill sent with the session (M2-DESIGN §3.5 / §6); Kustom
 *  re-collects organisation data in its iframe, this is only a hint. */
export interface KustomCompanyPrefill {
  company_name: string;
  org_number: string;
  vat_number?: string;
  buyer_reference?: string;
}

export interface KustomCheckoutSessionResponse {
  session_id: string;
  token: string;
  kustom_order_id: string;
  html_snippet: string;
  status: string;
  /** Optional on older API builds. */
  totals?: (Partial<Omit<KustomSessionTotals, 'b2b' | 'tax_exempt_reason' | 'tax_exemption' | 'items' | 'requires_shipping'>> & {
    items?: unknown;
    requires_shipping?: unknown;
    tax_lines?: unknown;
    pricing_mode?: string;
    b2b?: unknown;
    tax_exempt_reason?: unknown;
    tax_exemption?: unknown;
  }) | null;
}

/** Coerce the raw `totals` block; null when the API did not send one. */
export function normalizeKustomTotals(raw: KustomCheckoutSessionResponse['totals']): KustomSessionTotals | null {
  if (!raw || typeof raw !== 'object') return null;
  const lines = normalizeTaxLines(raw.tax_lines);
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  return {
    subtotal: num(raw.subtotal),
    shipping_cost: num(raw.shipping_cost),
    // Kept only when true: absent means "0 may still be unknown" (older API).
    ...(raw.shipping_quoted === true ? { shipping_quoted: true } : {}),
    discount_amount: num(raw.discount_amount),
    tax_lines: lines,
    tax_total: raw.tax_total !== undefined ? num(raw.tax_total) : lines.reduce((s, l) => s + l.tax_amount, 0),
    total: num(raw.total),
    pricing_mode: normalizeTaxPricingMode(raw.pricing_mode) ?? 'INCLUSIVE',
    ...(typeof raw.currency === 'string' && raw.currency.trim()
      ? { currency: raw.currency.trim().toUpperCase() }
      : {}),
    b2b: normalizeB2bNetTotals(raw.b2b),
    ...exemptionOfTotals(raw, lines),
    ...(Array.isArray(raw.items) ? { items: raw.items } : {}),
    // Kept only when false, so every other session normalises as before.
    ...(readRequiresShippingFlag(raw.requires_shipping) ? {} : { requires_shipping: false as const }),
  };
}

// M2.5: exemption of a session; keys only when the API sent an exemption
// block or an exempt tax row, so other sessions normalise as before.
function exemptionOfTotals(
  raw: NonNullable<KustomCheckoutSessionResponse['totals']>,
  lines: TaxLine[],
): Pick<KustomSessionTotals, 'tax_exempt_reason' | 'tax_exemption'> {
  const exemption = normalizeQuoteTaxExemption(raw.tax_exemption);
  const reason =
    normalizeTaxExemptReason(raw.tax_exempt_reason) ??
    exemption?.reason ??
    lines.find((l) => l.exempt_reason)?.exempt_reason ??
    null;
  if (!exemption && !reason && raw.tax_exempt_reason === undefined) return {};
  return { tax_exempt_reason: reason, tax_exemption: exemption };
}

export interface StoredKustomSession {
  session_id: string;
  token: string;
  kustom_order_id: string;
}

// Kustom (ex-Klarna) checkout JS API: `window._kustomCheckout(cb)` (or the
// legacy `window._klarnaCheckout`) hands the api object to the callback once
// the iframe is ready. Only the two methods we use are typed.
interface KustomJsApi {
  suspend: () => void;
  resume: () => void;
}
type KustomJsLoader = (callback: (checkoutApi: KustomJsApi) => void) => void;

declare global {
  interface Window {
    _kustomCheckout?: KustomJsLoader;
    _klarnaCheckout?: KustomJsLoader;
  }
}

const STORAGE_PREFIX = 'kustom_checkout_session:';
const SYNC_DEBOUNCE_MS = 400;
// How long to wait for the Kustom JS API before syncing without suspend/resume
// (the loader queues the callback until the iframe is ready; if the snippet
// never booted the callback never fires).
const JS_API_WAIT_MS = 3000;
// A PUT answered with one of these means the stored session is gone or can no
// longer be edited (expired / already ordered) — start a fresh one.
const STALE_SESSION_STATUSES = new Set([404, 409, 410]);

export function kustomSessionStorageKey(storeSlug: string): string {
  return `${STORAGE_PREFIX}${storeSlug}`;
}

function readStoredSession(storeSlug: string): StoredKustomSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(kustomSessionStorageKey(storeSlug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredKustomSession>;
    if (!parsed.session_id || !parsed.token) return null;
    return {
      session_id: parsed.session_id,
      token: parsed.token,
      kustom_order_id: parsed.kustom_order_id || '',
    };
  } catch {
    return null;
  }
}

function writeStoredSession(storeSlug: string, session: StoredKustomSession) {
  try {
    sessionStorage.setItem(kustomSessionStorageKey(storeSlug), JSON.stringify(session));
  } catch {
    /* storage may be unavailable (private mode) — the session still works for this page load */
  }
}

/** Forget the remembered session, e.g. once the order is confirmed. */
export function clearKustomCheckoutSession(storeSlug: string) {
  try {
    sessionStorage.removeItem(kustomSessionStorageKey(storeSlug));
  } catch {
    /* ignore */
  }
}

/** Map cart-hook items to the `CartLine[]` snapshot the session API expects. */
export function toKustomCartLines(items: CartItem[]): KustomCartLine[] {
  return items.map((item) => {
    const line: KustomCartLine = { quantity: item.quantity };
    // Guest custom-product lines carry the custom product id in both
    // `productId` and `customProductId`; server lines only in the latter.
    if (item.customProductId) line.custom_product_id = item.customProductId;
    else if (item.productId) line.product_id = item.productId;
    if (item.variantId) line.variant_id = item.variantId;
    if (item.bundleOfferId) line.bundle_offer_id = item.bundleOfferId;
    if (item.designId) {
      // Designer lines carry the design instead of field values; the API
      // requires the guest token (server-cart lines only have the JWT owner).
      line.design_id = item.designId;
      if (item.designToken) line.design_token = item.designToken;
    } else if (item.customFields && Object.keys(item.customFields).length > 0) {
      line.custom_fields = item.customFields;
    }
    return line;
  });
}

// ── b2b app: session body fragments (pure) ───────────────────────────────────
// create: `buyer_type` + `company` only for a company buyer (M2-DESIGN §6);
// update: the fragment is sent while the buyer is a company, and exactly once
// more (`buyer_type:'PERSON', company:null`) after a company session is
// toggled back to person so the API re-syncs; person sessions that were
// never company keep the M1 body byte-identical.
type KustomBuyer = 'person' | 'company' | null | undefined;
export function b2bCreateBody(buyer: KustomBuyer, company: KustomCompanyPrefill | null | undefined) {
  return buyer === 'company' ? { buyer_type: 'COMPANY', ...(company ? { company } : {}) } : {};
}
export function b2bUpdateBody(buyer: KustomBuyer, company: KustomCompanyPrefill | null | undefined, wasCompany: boolean) {
  if (buyer === 'company') return { buyer_type: 'COMPANY', company: company ?? null };
  if (wasCompany) return { buyer_type: 'PERSON', company: null };
  return {};
}

function isStaleSessionError(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return typeof status === 'number' && STALE_SESSION_STATUSES.has(status);
}

function isUnauthorizedError(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 401;
}

function getKustomLoader(): KustomJsLoader | undefined {
  if (typeof window === 'undefined') return undefined;
  return window._kustomCheckout || window._klarnaCheckout;
}

// Run `work` with the Kustom JS API when it is available (`(api) => …`
// callback form), or with `null` when the snippet exposes no API / never
// answers. The returned promise settles when `work` does.
function withKustomApi(work: (checkoutApi: KustomJsApi | null) => Promise<void>): Promise<void> {
  const loader = getKustomLoader();
  if (!loader) return work(null);
  return new Promise<void>((resolve) => {
    let started = false;
    const start = (checkoutApi: KustomJsApi | null) => {
      if (started) return;
      started = true;
      work(checkoutApi).finally(resolve);
    };
    const fallback = setTimeout(() => start(null), JS_API_WAIT_MS);
    try {
      loader((checkoutApi) => {
        clearTimeout(fallback);
        start(checkoutApi);
      });
    } catch {
      clearTimeout(fallback);
      start(null);
    }
  });
}

export interface UseKustomCheckoutOptions {
  storeSlug: string;
  /** Storefront locale sent to Kustom for the iframe language. */
  locale: string;
  /** Markets app (M1-DESIGN §3.5): market of the request host. When set,
   *  the session is created with `market_key` + `hostname` so Kustom prices
   *  in the market currency and the merchant URLs use its domain. */
  marketKey?: string | null;
  /** False while auth / cart are still resolving — nothing is requested until true. */
  enabled: boolean;
  authToken: string | null;
  /**
   * `useAuth().refresh` — asked for a new access token when a request that
   * carried `authToken` is answered 401. Optional: without it (or when it
   * resolves null) the request is retried once as a guest.
   */
  refreshAuth?: () => Promise<string | null>;
  items: CartItem[];
  couponCode: string | null;
  notes: string;
  /** b2b app (M2-DESIGN §4.4): the current buyer type, or null/undefined for
   *  stores without the app. `company` is the account-default prefill, sent
   *  only for a company buyer. A change of either re-syncs the session. */
  buyer?: 'person' | 'company' | null;
  company?: KustomCompanyPrefill | null;
  /**
   * The session refused the cart because a product is gone
   * (409 CART_ITEMS_UNAVAILABLE): the page drops those lines and resolves
   * true when they are gone. A failed create is then retried; an update
   * re-syncs on its own (the lines changed).
   */
  onUnavailable?: (refs: UnavailableRef[]) => Promise<boolean>;
}

export interface UseKustomCheckoutResult {
  /** Kustom `html_snippet` to mount, null until the session exists. */
  html: string | null;
  /** True while the session is being created / resumed on mount. */
  loading: boolean;
  /** True while a change is being pushed to the session. */
  updating: boolean;
  /** The session could not be created or resumed. */
  failed: boolean;
  /** The create failed on unavailable products that could not be dropped
   *  (or the one automatic retry failed the same way): send to the cart. */
  unavailableBlocked: boolean;
  /** A change could not be pushed (the iframe may show stale totals). */
  syncFailed: boolean;
  /** Why the last create / update was refused when the cart can fix it
   *  (per-order limit, invalid participant number); null otherwise. */
  refusal: KustomRefusalReason | null;
  /** API error `code` of the last failed create / update (M157: e.g.
   *  MARKET_PAYMENT_METHOD_NOT_ALLOWED, KUSTOM_CURRENCY_NOT_ENABLED); null
   *  after a success or when the error had no code. */
  failedCode: string | null;
  /** Totals of the last successful POST / PUT — what the iframe charges. */
  totals: KustomSessionTotals | null;
  /** Buyer type `totals` were priced for (b2b app); lets the page ignore an
   *  exemption of the previous buyer type until the re-sync lands. */
  totalsBuyer: 'person' | 'company' | null;
  session: StoredKustomSession | null;
  retry: () => void;
}

export function useKustomCheckout({
  storeSlug,
  locale,
  marketKey,
  enabled,
  authToken,
  refreshAuth,
  items,
  couponCode,
  notes,
  buyer = null,
  company = null,
  onUnavailable,
}: UseKustomCheckoutOptions): UseKustomCheckoutResult {
  const [html, setHtml] = useState<string | null>(null);
  const [session, setSession] = useState<StoredKustomSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [failed, setFailed] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  // Why the last create / update was refused, when the cart can fix it
  // (B4: over the per-order limit, invalid participant number); else null.
  const [refusal, setRefusal] = useState<KustomRefusalReason | null>(null);
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const [totals, setTotals] = useState<KustomSessionTotals | null>(null);
  const [totalsBuyer, setTotalsBuyer] = useState<'person' | 'company' | null>(null);
  // Buyer type of the last create / update sent.
  const sentBuyerRef = useRef<'person' | 'company' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [resyncTick, setResyncTick] = useState(0);

  const lines = useMemo(() => toKustomCartLines(items), [items]);
  // Everything the session mirrors, serialised; a change schedules a resync.
  const companyKey = buyer === 'company' && company ? JSON.stringify(company) : null;
  const changeKey = useMemo(
    () => JSON.stringify({ lines, coupon: couponCode ?? null, notes: notes || null, buyer: buyer ?? null, company: companyKey }),
    [lines, couponCode, notes, buyer, companyKey],
  );

  // Latest inputs for the async callbacks (avoids stale closures without
  // re-creating the callbacks on every keystroke). Written in a layout
  // effect, not during render (M5 D11), so a discarded render never leaks
  // its inputs into the ref.
  const latest = useRef({ lines, couponCode, notes, authToken, refreshAuth, locale, changeKey, buyer, company, onUnavailable });
  useLayoutEffect(() => {
    latest.current = { lines, couponCode, notes, authToken, refreshAuth, locale, changeKey, buyer, company, onUnavailable };
  });
  // Hands a CART_ITEMS_UNAVAILABLE answer to the page. Resolves 'retry' when
  // the named lines are gone and this set of entries has not been retried
  // automatically yet, 'blocked' when it cannot be resolved (or was retried
  // once already: no create loop), null for any other error.
  const autoRetriedRef = useRef<Set<string>>(new Set());
  const [unavailableBlocked, setUnavailableBlocked] = useState(false);
  const handleUnavailable = useCallback(async (err: unknown): Promise<'retry' | 'blocked' | null> => {
    const refs = readUnavailableError(err);
    if (!refs) return null;
    const handler = latest.current.onUnavailable;
    let resolved = false;
    if (handler) {
      try { resolved = await handler(refs); } catch { resolved = false; }
    }
    const key = refs.map(unavailableRefKey).sort().join(',');
    if (resolved && !autoRetriedRef.current.has(key)) {
      autoRetriedRef.current.add(key);
      return 'retry';
    }
    return 'blocked';
  }, []);
  // True once a create / update of this session was sent as a company, so
  // the next person update re-syncs once (see b2bUpdateBody).
  const sentAsCompanyRef = useRef(false);

  const sessionRef = useRef<StoredKustomSession | null>(null);
  // `changeKey` the session currently reflects.
  const syncedKeyRef = useRef<string | null>(null);
  // Shared create/resume request so React strict-mode double effects (or a
  // fast re-render) never open two Kustom sessions.
  const establishRef = useRef<Promise<KustomCheckoutSessionResponse> | null>(null);
  const establishedRef = useRef(false);
  const syncingRef = useRef(false);

  // Send a session request with the current JWT, recovering from a 401.
  //
  // The session endpoints use an optional-JWT guard: no Bearer header means
  // "guest", but a Bearer header that is expired or invalid is rejected with
  // 401 rather than ignored. The storefront keeps the access token in
  // localStorage across visits, so a shopper who comes back after it expired
  // would otherwise be stuck with a checkout that never loads. Recovery order:
  //   1. ask `refreshAuth` (useAuth().refresh) for a new access token and
  //      resend with it;
  //   2. if there is no refresh mechanism, it fails, or the refreshed token is
  //      rejected too, resend once as a guest (no token, guest cart lines in
  //      `items`) so the session still gets created / updated.
  // Each step runs at most once — no loop. Local auth state is not touched
  // here; only `useAuth().refresh` clears it, and only on a failed refresh.
  const sendWithAuthFallback = useCallback(
    async (send: (jwt: string | undefined) => Promise<KustomCheckoutSessionResponse>) => {
      const { authToken: jwt, refreshAuth: tryRefresh } = latest.current;
      try {
        return await send(jwt ?? undefined);
      } catch (err) {
        if (!jwt || !isUnauthorizedError(err)) throw err;
      }
      let fresh: string | null = null;
      if (tryRefresh) {
        try { fresh = await tryRefresh(); } catch { fresh = null; }
      }
      if (fresh) {
        try {
          return await send(fresh);
        } catch (err) {
          if (!isUnauthorizedError(err)) throw err;
        }
      }
      // Guest retry (once).
      return send(undefined);
    },
    [],
  );

  const createSession = useCallback(async (): Promise<KustomCheckoutSessionResponse> => {
    const { lines: currentLines, couponCode: code, notes: text, locale: lang, buyer: b, company: c } = latest.current;
    const res = await sendWithAuthFallback((jwt) =>
      api<KustomCheckoutSessionResponse>('/payments/kustom/checkout/session', {
        method: 'POST',
        token: jwt,
        body: JSON.stringify({
          store_slug: storeSlug,
          locale: lang,
          ...(marketKey ? { market_key: marketKey, hostname: window.location.hostname } : {}),
          // Logged-in shoppers omit `items`: the API reads their server cart.
          // A guest (or the guest fallback after a 401) sends the local lines.
          ...(jwt ? {} : { items: currentLines }),
          ...(code ? { coupon_code: code } : {}),
          ...(text ? { notes: text } : {}),
          ...b2bCreateBody(b, c),
          // Meta browser ids for the server-side purchase event; the key is
          // omitted without consent / without a Meta pixel.
          ...trackingBody(),
          // A/B experiments (M181): present only for a browser that was
          // shown an experiment of this store; otherwise the body is unchanged.
          ...abCheckoutBody(storeSlug),
        }),
      }),
    );
    sentAsCompanyRef.current = b === 'company';
    sentBuyerRef.current = b ?? null;
    const stored: StoredKustomSession = {
      session_id: res.session_id,
      token: res.token,
      kustom_order_id: res.kustom_order_id,
    };
    writeStoredSession(storeSlug, stored);
    sessionRef.current = stored;
    setSession(stored);
    return res;
  }, [storeSlug, marketKey, sendWithAuthFallback]);

  const updateSession = useCallback(async (stored: StoredKustomSession): Promise<KustomCheckoutSessionResponse> => {
    const { lines: currentLines, couponCode: code, notes: text, buyer: b, company: c } = latest.current;
    const b2bFragment = b2bUpdateBody(b, c, sentAsCompanyRef.current);
    const res = await sendWithAuthFallback((jwt) =>
      api<KustomCheckoutSessionResponse>(
        `/payments/kustom/checkout/session/${encodeURIComponent(stored.session_id)}`,
        {
          method: 'PUT',
          token: jwt,
          body: JSON.stringify({
            token: stored.token,
            // Always send the lines: for a logged-in shopper they equal the
            // server cart, and it keeps the PUT self-contained (which is also
            // what makes the guest fallback after a 401 work unchanged).
            items: currentLines,
            coupon_code: code ?? null,
            notes: text || null,
            ...b2bFragment,
          }),
        },
      ),
    );
    sentAsCompanyRef.current = b === 'company';
    sentBuyerRef.current = b ?? null;
    return res;
  }, [sendWithAuthFallback]);

  // Resume the remembered session with a PUT (resync), or create a new one
  // when there is none / it is gone.
  const establish = useCallback(async (): Promise<KustomCheckoutSessionResponse> => {
    const key = latest.current.changeKey;
    const stored = readStoredSession(storeSlug);
    let res: KustomCheckoutSessionResponse | null = null;
    if (stored) {
      try {
        res = await updateSession(stored);
        sessionRef.current = stored;
        setSession(stored);
      } catch (err) {
        if (!isStaleSessionError(err)) throw err;
        clearKustomCheckoutSession(storeSlug);
      }
    }
    if (!res) res = await createSession();
    syncedKeyRef.current = key;
    establishedRef.current = true;
    return res;
  }, [storeSlug, updateSession, createSession]);

  const hasLines = lines.length > 0;

  // ── Mount: create or resume ────────────────────────────────────────────────
  useEffect(() => {
    if (!enabled || !storeSlug || !hasLines) return;
    if (establishedRef.current) return;
    let cancelled = false;
    let promise = establishRef.current;
    if (!promise) {
      promise = establish().finally(() => { establishRef.current = null; });
      establishRef.current = promise;
    }
    setLoading(true);
    setFailed(false);
    setRefusal(null);
    setFailedCode(null);
    setUnavailableBlocked(false);
    promise
      .then((res) => {
        if (cancelled) return;
        setHtml(res.html_snippet);
        setTotals(normalizeKustomTotals(res.totals));
        setTotalsBuyer(sentBuyerRef.current);
        setSyncFailed(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFailed(true);
        setRefusal(kustomRefusalReason(err));
        setFailedCode(apiErrorCode(err));
        // A deleted product blocked the session: once its lines are gone,
        // create the session again with the remaining cart.
        void handleUnavailable(err).then((outcome) => {
          if (cancelled) return;
          if (outcome === 'retry') {
            establishedRef.current = false;
            setAttempt((n) => n + 1);
          } else if (outcome === 'blocked') {
            setUnavailableBlocked(true);
          }
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [enabled, storeSlug, hasLines, attempt, establish, handleUnavailable]);

  // ── Push a change: suspend → PUT → resume ─────────────────────────────────
  const runSync = useCallback(async () => {
    const stored = sessionRef.current;
    if (!stored || syncingRef.current) return;
    const key = latest.current.changeKey;
    syncingRef.current = true;
    setUpdating(true);

    // PUT the session; when it is gone, open a new one with the same content.
    const push = async (): Promise<{ res: KustomCheckoutSessionResponse; recreated: boolean }> => {
      try {
        const res = await updateSession(stored);
        return { res, recreated: false };
      } catch (err) {
        if (!isStaleSessionError(err)) throw err;
        clearKustomCheckoutSession(storeSlug);
        const res = await createSession();
        return { res, recreated: true };
      }
    };

    try {
      await withKustomApi(async (checkoutApi) => {
        if (checkoutApi) {
          try { checkoutApi.suspend(); } catch { /* iframe not ready — the PUT still applies */ }
        }
        try {
          const { res, recreated } = await push();
          syncedKeyRef.current = key;
          setTotals(normalizeKustomTotals(res.totals));
          setTotalsBuyer(sentBuyerRef.current);
          setSyncFailed(false);
          setRefusal(null);
          setFailedCode(null);
          // With the JS API the iframe reloads the order itself on resume; a
          // new session (or no API) needs the fresh snippet mounted instead.
          if (recreated || !checkoutApi) setHtml(res.html_snippet);
        } catch (err) {
          setSyncFailed(true);
          setRefusal(kustomRefusalReason(err));
          setFailedCode(apiErrorCode(err));
          // Dropping the lines changes `changeKey`, which re-syncs.
          void handleUnavailable(err);
        } finally {
          if (checkoutApi) {
            try { checkoutApi.resume(); } catch { /* ignore */ }
          }
        }
      });
    } finally {
      syncingRef.current = false;
      setUpdating(false);
      // Inputs changed while the request was in flight: go again.
      if (latest.current.changeKey !== syncedKeyRef.current) setResyncTick((n) => n + 1);
    }
  }, [storeSlug, updateSession, createSession]);

  useEffect(() => {
    if (!session || !establishedRef.current) return;
    if (!hasLines) return;
    if (changeKey === syncedKeyRef.current) return;
    const timer = setTimeout(() => { void runSync(); }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [session, hasLines, changeKey, resyncTick, runSync]);

  const retry = useCallback(() => {
    establishedRef.current = false;
    setAttempt((n) => n + 1);
  }, []);

  return { html, loading, updating, failed, unavailableBlocked, syncFailed, refusal, failedCode, totals, totalsBuyer, session, retry };
}
