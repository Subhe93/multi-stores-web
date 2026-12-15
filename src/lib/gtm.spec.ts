// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GOOGLE_CONSENT_DEFAULT_JS,
  GTM_PREVIEW_EVENT,
  effectiveGtmId,
  gtmConsentUpdate,
  gtmLoaderSnippet,
  gtmPreviewActive,
  gtmPreviewKey,
  gtmRanInDocument,
  pushGtmPurchase,
  safeGtmId,
  syncGtmPreviewFromUrl,
} from './gtm';

const SLUG = 'namez-se';
type W = Window & { __msGcmDefault?: 1; __msGtmId?: string };
const w = window as W;

function resetDoc() {
  delete w.dataLayer;
  delete w.gtag;
  delete w.__msGcmDefault;
  delete w.__msGtmId;
  document.head.innerHTML = '';
  document.body.innerHTML = '';
}

beforeEach(() => {
  window.sessionStorage.clear();
  resetDoc();
});
afterEach(() => {
  vi.restoreAllMocks();
  resetDoc();
});

describe('safeGtmId', () => {
  it('accepts and upper-cases valid ids', () => {
    expect(safeGtmId('GTM-WH48P24B')).toBe('GTM-WH48P24B');
    expect(safeGtmId(' gtm-abc1 ')).toBe('GTM-ABC1');
  });
  it('rejects anything else', () => {
    for (const bad of ['', null, undefined, 'GTM-AB', 'GTM-ABCDEFGHIJKLM', 'G-ABC123', 'WH48P24B', 'GTM_ABCD']) {
      expect(safeGtmId(bad)).toBe('');
    }
  });
  it('rejects characters that could break out of the inline script', () => {
    expect(safeGtmId("GTM-AB'CD")).toBe('');
  });
});

describe('effectiveGtmId', () => {
  const id = 'GTM-WH48P24B';
  it('off or missing mode never loads', () => {
    expect(effectiveGtmId({ gtm_container_id: id, gtm_mode: 'off' }, true)).toBe('');
    expect(effectiveGtmId({ gtm_container_id: id }, true)).toBe('');
    expect(effectiveGtmId(null, true)).toBe('');
  });
  it('preview loads only with the session flag', () => {
    expect(effectiveGtmId({ gtm_container_id: id, gtm_mode: 'preview' }, false)).toBe('');
    expect(effectiveGtmId({ gtm_container_id: id, gtm_mode: 'preview' }, true)).toBe(id);
  });
  it('live loads regardless of the flag', () => {
    expect(effectiveGtmId({ gtm_container_id: id, gtm_mode: 'live' }, false)).toBe(id);
  });
  it('an invalid id never loads', () => {
    expect(effectiveGtmId({ gtm_container_id: 'G-123', gtm_mode: 'live' }, true)).toBe('');
  });
});

describe('preview flag', () => {
  it('gtm_preview=1 sets it, gtm_preview=0 clears it, other values keep it', () => {
    const onChange = vi.fn();
    window.addEventListener(GTM_PREVIEW_EVENT, onChange);
    expect(gtmPreviewActive(SLUG)).toBe(false);
    expect(syncGtmPreviewFromUrl(SLUG, '?gtm_preview=1&x=2')).toBe(true);
    expect(window.sessionStorage.getItem(gtmPreviewKey(SLUG))).toBe('1');
    expect(gtmPreviewActive(SLUG)).toBe(true);
    // Navigation without the param keeps the flag (cart / checkout / confirmation).
    expect(syncGtmPreviewFromUrl(SLUG, '?payment_intent=pi_1')).toBe(false);
    expect(syncGtmPreviewFromUrl(SLUG, '?gtm_preview=yes')).toBe(false);
    expect(gtmPreviewActive(SLUG)).toBe(true);
    // Setting it again is not a change.
    expect(syncGtmPreviewFromUrl(SLUG, '?gtm_preview=1')).toBe(false);
    expect(syncGtmPreviewFromUrl(SLUG, '?gtm_preview=0')).toBe(true);
    expect(gtmPreviewActive(SLUG)).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
    window.removeEventListener(GTM_PREVIEW_EVENT, onChange);
  });
  it('is per store', () => {
    syncGtmPreviewFromUrl(SLUG, '?gtm_preview=1');
    expect(gtmPreviewActive('other-store')).toBe(false);
  });
  it('blocked storage falls back to the current URL and never throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => syncGtmPreviewFromUrl(SLUG, '?gtm_preview=1')).not.toThrow();
    window.history.replaceState(null, '', '/?gtm_preview=1');
    expect(gtmPreviewActive(SLUG)).toBe(true);
    window.history.replaceState(null, '', '/');
    expect(gtmPreviewActive(SLUG)).toBe(false);
  });
});

describe('gtmConsentUpdate', () => {
  it('ad_* follow marketing, analytics_storage follows analytics', () => {
    expect(gtmConsentUpdate({ analytics: false, ads: true })).toEqual({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'denied',
    });
    expect(gtmConsentUpdate({ analytics: true, ads: false })).toEqual({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
  });
});

describe('gtmLoaderSnippet', () => {
  const update = gtmConsentUpdate({ analytics: false, ads: true });

  it('orders default, update, gtm.start and the script insert', () => {
    const js = gtmLoaderSnippet('GTM-WH48P24B', update);
    const iDefault = js.indexOf("'consent','default'");
    const iUpdate = js.indexOf("'consent','update'");
    const iStart = js.indexOf("'gtm.start'");
    const iSrc = js.indexOf('gtm.js?id=GTM-WH48P24B');
    expect(js.startsWith(GOOGLE_CONSENT_DEFAULT_JS)).toBe(true);
    expect(iDefault).toBeGreaterThan(-1);
    expect(iDefault).toBeLessThan(iUpdate);
    expect(iUpdate).toBeLessThan(iStart);
    expect(iStart).toBeLessThan(iSrc);
  });

  it('returns nothing for an invalid id', () => {
    expect(gtmLoaderSnippet("GTM-1'};alert(1)//", update)).toBe('');
  });

  it('running twice loads one container and one default (exact dataLayer order)', () => {
    document.head.appendChild(document.createElement('script'));
    const js = gtmLoaderSnippet('GTM-WH48P24B', update);
    new Function(js)();
    new Function(js)();
    const scripts = Array.from(document.querySelectorAll('script')).filter((s) => s.src.includes('gtm.js'));
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-WH48P24B');
    expect(scripts[0].async).toBe(true);
    expect(gtmRanInDocument()).toBe(true);
    const dl = (window.dataLayer ?? []).map((e) =>
      e && typeof e === 'object' && 'length' in (e as object) ? Array.from(e as ArrayLike<unknown>) : e,
    );
    expect(dl[0]).toEqual([
      'consent',
      'default',
      { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' },
    ]);
    expect(dl[1]).toEqual(['set', 'ads_data_redaction', true]);
    expect(dl[2]).toEqual(['consent', 'update', update]);
    expect(dl[3]).toMatchObject({ event: 'gtm.js' });
    // The second run only repeats the update.
    expect(dl[4]).toEqual(['consent', 'update', update]);
    expect(dl).toHaveLength(5);
    expect(dl.filter((e) => Array.isArray(e) && e[1] === 'default')).toHaveLength(1);
  });

  it('shares the default with a GA4 init that ran first', () => {
    new Function(GOOGLE_CONSENT_DEFAULT_JS)();
    new Function(gtmLoaderSnippet('GTM-WH48P24B', update))();
    const defaults = (window.dataLayer ?? []).filter((e) => Array.from(e as ArrayLike<unknown>)[1] === 'default');
    expect(defaults).toHaveLength(1);
  });

  it('nothing is in the dataLayer before the snippet runs', () => {
    expect(gtmRanInDocument()).toBe(false);
    expect(window.dataLayer).toBeUndefined();
  });
});

describe('pushGtmPurchase', () => {
  it('clears ecommerce, then pushes the purchase without personal data', () => {
    const push = vi.fn();
    pushGtmPurchase(push, { transaction_id: 'o1', value: 12.5, currency: 'SEK' });
    expect(push.mock.calls).toEqual([
      [{ ecommerce: null }],
      [{ event: 'purchase', ecommerce: { transaction_id: 'o1', value: 12.5, currency: 'SEK' } }],
    ]);
  });
});
