// Google Tag Manager per store (M188, plans/namez-store-apps/M188-GTM-DESIGN.md).
//
// Rules:
// - GTM is ALWAYS gated by the marketing category (its containers carry
//   Google Ads conversions), also when the store turned `consent_required`
//   off: no script and no dataLayer entries before marketing is granted.
// - Consent Mode v2: one shared all-denied `default` per document (whichever
//   Google inline script runs first, GA4 init or GTM init), then the GTM
//   init sends its `update` and pushes `gtm.start` in the same script, so
//   the order in the dataLayer is guaranteed.
// - Mode `preview` loads only in a browser session that opened the store
//   with `?gtm_preview=1` (sessionStorage, survives same-tab redirects to the
//   cart / checkout / confirmation pages); `?gtm_preview=0` clears it.
//   Mode `live` loads for every visitor who granted marketing.
// Pure helpers only; the components wire them up.

export type GtmMode = 'off' | 'preview' | 'live';

export const GTM_ID_RE = /^GTM-[A-Z0-9]{4,12}$/;
export const GTM_PREVIEW_PARAM = 'gtm_preview';
/** Window event fired when the preview flag of this tab changed. */
export const GTM_PREVIEW_EVENT = 'ms:gtm-preview';

declare global {
  interface Window {
    /** Set once the shared Consent Mode default ran in this document. */
    __msGcmDefault?: 1;
    /** Container id loaded in this document (GTM outlives its component). */
    __msGtmId?: string;
    google_tag_manager?: unknown;
  }
}

/** Upper-cased container id, or '' when it is not a valid GTM id. */
export function safeGtmId(id: string | null | undefined): string {
  // Strict: anything outside the pattern is rejected, never repaired, so a
  // tampered id can not reach the inline script.
  const clean = String(id ?? '')
    .trim()
    .toUpperCase();
  return GTM_ID_RE.test(clean) ? clean : '';
}

export function gtmPreviewKey(slug: string): string {
  return `ms:gtm-preview:${slug}`;
}

function previewParam(search: string): string | null {
  try {
    return new URLSearchParams(search).get(GTM_PREVIEW_PARAM);
  } catch {
    return null;
  }
}

/**
 * Applies `?gtm_preview=1|0` of the current URL to this tab's session:
 * 1 sets the flag, 0 removes it, anything else leaves it alone. Returns
 * whether the flag changed (and then fires GTM_PREVIEW_EVENT).
 */
export function syncGtmPreviewFromUrl(slug: string, search: string): boolean {
  if (typeof window === 'undefined') return false;
  const param = previewParam(search);
  if (param !== '1' && param !== '0') return false;
  const key = gtmPreviewKey(slug);
  let changed = false;
  try {
    const before = window.sessionStorage.getItem(key);
    if (param === '1') {
      window.sessionStorage.setItem(key, '1');
      changed = before !== '1';
    } else {
      window.sessionStorage.removeItem(key);
      changed = before !== null;
    }
  } catch {
    // Storage blocked: gtmPreviewActive falls back to the URL param.
    changed = true;
  }
  if (changed) {
    try {
      window.dispatchEvent(new Event(GTM_PREVIEW_EVENT));
    } catch {
      // Ignored: the next render reads the flag anyway.
    }
  }
  return changed;
}

/** Whether this tab is in GTM preview for the store (false on the server). */
export function gtmPreviewActive(slug: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(gtmPreviewKey(slug)) === '1';
  } catch {
    // Storage blocked: only the current URL can turn preview on.
    return previewParam(window.location.search) === '1';
  }
}

/** Subscribes to preview flag changes (for useSyncExternalStore). */
export function subscribeGtmPreview(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(GTM_PREVIEW_EVENT, onChange);
  return () => window.removeEventListener(GTM_PREVIEW_EVENT, onChange);
}

export interface GtmTrackingFields {
  gtm_container_id?: string | null;
  gtm_mode?: GtmMode | string | null;
}

/**
 * The container id that applies to this page view: '' when the mode is off,
 * the id is invalid, or the mode is preview without the session flag.
 */
export function effectiveGtmId(t: GtmTrackingFields | null | undefined, previewActive: boolean): string {
  if (!t) return '';
  const id = safeGtmId(t.gtm_container_id);
  if (!id) return '';
  if (t.gtm_mode === 'live') return id;
  if (t.gtm_mode === 'preview') return previewActive ? id : '';
  return '';
}

export type ConsentState = 'granted' | 'denied';

/** Consent Mode v2 update for GTM: ad_* follow marketing, analytics_storage follows analytics. */
export function gtmConsentUpdate({ analytics, ads }: { analytics: boolean; ads: boolean }): Record<string, ConsentState> {
  const ad: ConsentState = ads ? 'granted' : 'denied';
  return {
    ad_storage: ad,
    ad_user_data: ad,
    ad_personalization: ad,
    analytics_storage: analytics ? 'granted' : 'denied',
  };
}

/**
 * Shared Consent Mode default: defines `gtag` when missing and sends the
 * all-denied default (plus ads data redaction) at most once per document.
 * Used by the GA4 init and the GTM init, whichever runs first.
 */
export const GOOGLE_CONSENT_DEFAULT_JS =
  `window.dataLayer=window.dataLayer||[];` +
  `if(typeof window.gtag!=='function'){window.gtag=function(){window.dataLayer.push(arguments);};}` +
  `if(!window.__msGcmDefault){window.__msGcmDefault=1;` +
  `window.gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'});` +
  `window.gtag('set','ads_data_redaction',true);}`;

/**
 * Inline GTM init for a sanitised id: shared default, consent update,
 * then `gtm.start` and the gtm.js script, loaded at most once per document.
 */
export function gtmLoaderSnippet(id: string, update: Record<string, ConsentState>): string {
  const safe = safeGtmId(id);
  if (!safe) return '';
  return (
    GOOGLE_CONSENT_DEFAULT_JS +
    `\nwindow.gtag('consent','update',${JSON.stringify(update)});` +
    `\nif(window.__msGtmId!=='${safe}'){window.__msGtmId='${safe}';` +
    `window.dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});` +
    `var f=document.getElementsByTagName('script')[0],j=document.createElement('script');` +
    `j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=${safe}';` +
    `if(f&&f.parentNode){f.parentNode.insertBefore(j,f);}else{document.head.appendChild(j);}}`
  );
}

/** True once a GTM container was loaded in this document. */
export function gtmRanInDocument(): boolean {
  return typeof window !== 'undefined' && window.__msGtmId != null;
}

export interface GtmPurchase {
  transaction_id: string;
  value: number;
  currency: string;
}

/**
 * GA4-style ecommerce purchase for GTM: clears the previous ecommerce
 * object first (Google's recommendation), then pushes the event. Only the
 * order id, amount and currency: no personal data, no items.
 */
export function pushGtmPurchase(push: (o: Record<string, unknown>) => void, p: GtmPurchase): void {
  push({ ecommerce: null });
  push({
    event: 'purchase',
    ecommerce: { transaction_id: p.transaction_id, value: p.value, currency: p.currency },
  });
}
