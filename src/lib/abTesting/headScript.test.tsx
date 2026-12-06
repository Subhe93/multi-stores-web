import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { abBucket, abVariant } from '@multi-stores/core/ab-testing';
import { encodeConsentCookie, CONSENT_PURPOSE_VERSION, type ConsentRecord } from '@/lib/consent';
import { AB_HEAD_FN, AB_HEAD_SOURCE, runAbHead } from './headScript';
import type { AbStorefrontPayload, AbWindowState } from './payload';

// The variant script (M181): bucket by cookie, bots and non-consenting
// visitors get A and are not counted, a preview gets B and is not counted,
// the style element exists for B only, and nothing ever throws.

const ID = '11111111-2222-4333-8444-555555555555';
const PRODUCT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CSS = '[data-section-key="product-buy"]{--store-primary:#E11D48}';

const payload = (extra: Partial<AbStorefrontPayload> = {}): AbStorefrontPayload => ({
  v: 1,
  id: ID,
  product_id: PRODUCT_ID,
  split_b: 50,
  css: CSS,
  js: '',
  targets: [],
  consent: 'none',
  consent_pv: 0,
  slug: 'demo',
  ...extra,
});

/** A valid visitor id that lands in `variant` for a 50 % split. */
function vidFor(variant: 'A' | 'B', split = 50): string {
  for (let i = 0; i < 5000; i++) {
    const vid = `visitor-${String(i).padStart(14, '0')}`;
    if (abVariant(vid, ID, split) === variant) return vid;
  }
  throw new Error('no id found');
}

const state = () => (window as unknown as { __msab?: AbWindowState }).__msab;
const style = () => document.getElementById('msab-css');
const cookie = (name: string) => {
  const parts = `; ${document.cookie}`.split(`; ${name}=`);
  return parts.length > 1 ? (parts.pop() as string).split(';')[0] : '';
};
const setCookie = (name: string, value: string) => {
  document.cookie = `${name}=${value}; Path=/`;
};
const clearCookies = () => {
  for (const part of document.cookie.split('; ')) {
    const name = part.split('=')[0];
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
};
const setNavigator = (key: 'userAgent' | 'webdriver', value: unknown) =>
  Object.defineProperty(window.navigator, key, { value, configurable: true });

const consentRecord = (tracking: Partial<NonNullable<ConsentRecord['tracking']>> | null): ConsentRecord => ({
  schema: 3,
  id: '0b0b0b0b-1c1c-4d1d-8e1e-2f2f2f2f2f2f',
  tracking: tracking
    ? { pv: CONSENT_PURPOSE_VERSION, at: Date.now(), analytics: true, marketing: false, vendors: [], ...tracking }
    : null,
  external: null,
});

beforeEach(() => {
  clearCookies();
  window.localStorage.clear();
  delete (window as unknown as { __msab?: unknown }).__msab;
  style()?.remove();
  document.getElementById('msab-data')?.remove();
});

afterEach(() => {
  delete (window.navigator as unknown as Record<string, unknown>).userAgent;
  delete (window.navigator as unknown as Record<string, unknown>).webdriver;
  delete (document as unknown as Record<string, unknown>).cookie;
});

describe('source', () => {
  it('stays within the size budget and has no dependency on the page', () => {
    expect(new TextEncoder().encode(AB_HEAD_SOURCE).length).toBeLessThanOrEqual(1800);
    expect(AB_HEAD_SOURCE.toLowerCase()).not.toContain('</script');
    expect(AB_HEAD_SOURCE).not.toContain('<!--');
    // ES5: no arrow functions, no let / const, no template strings.
    expect(AB_HEAD_FN).not.toMatch(/=>|\blet\b|\bconst\b|`/);
  });

  it('the inline form reads the JSON element and gives the same result', () => {
    setCookie('msab_vid', vidFor('B'));
    const el = document.createElement('script');
    el.id = 'msab-data';
    el.type = 'application/json';
    el.textContent = JSON.stringify(payload());
    document.body.appendChild(el);
    new Function(AB_HEAD_SOURCE)();
    expect(state()).toMatchObject({ id: ID, v: 'B', c: 1 });
    expect(style()?.textContent).toBe(CSS);
  });

  it('a missing or malformed JSON element throws nothing and leaves no state', () => {
    expect(() => new Function(AB_HEAD_SOURCE)()).not.toThrow();
    const el = document.createElement('script');
    el.id = 'msab-data';
    el.type = 'application/json';
    el.textContent = '{not json';
    document.body.appendChild(el);
    expect(() => new Function(AB_HEAD_SOURCE)()).not.toThrow();
    expect(state()).toBeUndefined();
    expect(style()).toBeNull();
    expect(document.cookie).toBe('');
  });
});

describe('assignment', () => {
  it('variant B for a B cookie: counted, style in <head>', () => {
    const vid = vidFor('B');
    setCookie('msab_vid', vid);
    runAbHead(payload());
    expect(state()).toEqual({ id: ID, v: 'B', c: 1, vid });
    expect(style()?.parentNode).toBe(document.head);
    expect(style()?.getAttribute('data-msab')).toBe(ID);
    expect(style()?.textContent).toBe(CSS);
  });

  it('variant A for an A cookie: counted, no style', () => {
    const vid = vidFor('A');
    setCookie('msab_vid', vid);
    runAbHead(payload());
    expect(state()).toEqual({ id: ID, v: 'A', c: 1, vid });
    expect(style()).toBeNull();
  });

  it('is the shared bucket function: same variant as the server for 300 ids and three splits', () => {
    for (const split of [1, 50, 99]) {
      for (let i = 0; i < 100; i++) {
        const vid = `det-${split}-${String(i).padStart(14, '0')}`;
        clearCookies();
        delete (window as unknown as { __msab?: unknown }).__msab;
        setCookie('msab_vid', vid);
        runAbHead(payload({ split_b: split }));
        expect(state()?.v).toBe(abBucket(vid, ID) < split * 100 ? 'B' : 'A');
      }
    }
  });

  it('is deterministic per (visitor, experiment) and differs between experiments', () => {
    const vid = vidFor('B');
    const other = '99999999-2222-4333-8444-555555555555';
    const seenVariants = new Set<string>();
    for (const id of [ID, other, ID]) {
      delete (window as unknown as { __msab?: unknown }).__msab;
      clearCookies();
      setCookie('msab_vid', vid);
      runAbHead(payload({ id }));
      seenVariants.add(`${id}:${state()?.v}`);
      expect(state()?.v).toBe(abVariant(vid, id, 50));
    }
    expect(seenVariants.size).toBe(2);
  });

  it('splits about 50 / 50 and follows another split', () => {
    const share = (split: number) => {
      let b = 0;
      for (let i = 0; i < 2000; i++) if (abVariant(`share-${String(i).padStart(14, '0')}`, ID, split) === 'B') b++;
      return b / 2000;
    };
    expect(share(50)).toBeGreaterThan(0.45);
    expect(share(50)).toBeLessThan(0.55);
    expect(share(10)).toBeGreaterThan(0.07);
    expect(share(10)).toBeLessThan(0.13);
  });

  it('creates the visitor cookie for a new visitor (22 characters, one year, Lax)', () => {
    const writes: string[] = [];
    const proto = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => proto.get!.call(document),
      set: (value: string) => {
        writes.push(value);
        proto.set!.call(document, value);
      },
    });
    runAbHead(payload());
    const vid = cookie('msab_vid');
    expect(vid).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(writes).toEqual([`msab_vid=${vid}; Max-Age=31536000; Path=/; SameSite=Lax`]);
    expect(state()).toEqual({ id: ID, v: abVariant(vid, ID, 50), c: 1, vid });
  });

  it('replaces a malformed cookie value', () => {
    setCookie('msab_vid', 'short');
    runAbHead(payload());
    expect(cookie('msab_vid')).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(state()?.c).toBe(1);
  });

  it('a second run for the same experiment changes nothing', () => {
    setCookie('msab_vid', vidFor('B'));
    runAbHead(payload());
    const first = state();
    runAbHead(payload({ css: 'body{color:red}' }));
    expect(state()).toBe(first);
    expect(document.querySelectorAll('#msab-css')).toHaveLength(1);
    expect(style()?.textContent).toBe(CSS);
  });

  it('another experiment replaces the state and the style of the previous one', () => {
    const vid = vidFor('B');
    setCookie('msab_vid', vid);
    runAbHead(payload());
    const other = '99999999-2222-4333-8444-555555555555';
    runAbHead(payload({ id: other, split_b: 99, css: 'p{margin:0}' }));
    expect(state()?.id).toBe(other);
    const styles = document.querySelectorAll('#msab-css');
    expect(styles.length).toBe(abVariant(vid, other, 99) === 'B' ? 1 : 0);
    if (styles.length) expect(styles[0].getAttribute('data-msab')).toBe(other);
  });
});

describe('bots', () => {
  it.each(['Mozilla/5.0 (compatible; Googlebot/2.1)', 'facebookexternalhit/1.1', 'Chrome-Lighthouse', 'SomeCrawler'])(
    'user agent %s: variant A, not counted, no cookie, no style',
    (ua) => {
      setNavigator('userAgent', ua);
      runAbHead(payload({ split_b: 99 }));
      expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
      expect(document.cookie).toBe('');
      expect(style()).toBeNull();
    },
  );

  it('a bot keeps A even with a B cookie', () => {
    setCookie('msab_vid', vidFor('B'));
    setNavigator('userAgent', 'bingbot');
    runAbHead(payload());
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
    expect(style()).toBeNull();
  });

  it('navigator.webdriver: variant A, not counted, no cookie', () => {
    setNavigator('webdriver', true);
    runAbHead(payload({ split_b: 99 }));
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
    expect(document.cookie).toBe('');
  });
});

describe('preview', () => {
  it('forces B and is never counted: no cookie, no visitor id', () => {
    runAbHead(payload({ preview: true, split_b: 1 }));
    expect(state()).toEqual({ id: ID, v: 'B', c: 0 });
    expect(style()?.textContent).toBe(CSS);
    expect(document.cookie).toBe('');
  });

  it('ignores an existing A cookie and works for an automated browser', () => {
    setCookie('msab_vid', vidFor('A'));
    setNavigator('webdriver', true);
    runAbHead(payload({ preview: true }));
    expect(state()).toEqual({ id: ID, v: 'B', c: 0 });
  });
});

describe('statistics consent required (store setting)', () => {
  const required = (extra: Partial<AbStorefrontPayload> = {}) =>
    payload({ consent: 'analytics', consent_pv: CONSENT_PURPOSE_VERSION, split_b: 99, ...extra });
  const expectNotCounted = () => {
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
    expect(cookie('msab_vid')).toBe('');
    expect(style()).toBeNull();
  };

  it('no stored choice: variant A, no cookie, not counted', () => {
    runAbHead(required());
    expectNotCounted();
  });

  it('an existing visitor cookie does not count without consent', () => {
    const vid = vidFor('B');
    setCookie('msab_vid', vid);
    runAbHead(required());
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
    expect(style()).toBeNull();
  });

  it('analytics granted in localStorage: assigned and counted', () => {
    window.localStorage.setItem('consent:demo', JSON.stringify(consentRecord({})));
    runAbHead(required());
    expect(state()?.c).toBe(1);
    expect(cookie('msab_vid')).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it.each([
    ['analytics refused', consentRecord({ analytics: false })],
    ['only marketing granted', consentRecord({ analytics: false, marketing: true })],
    ['an older purpose version', consentRecord({ pv: CONSENT_PURPOSE_VERSION - 1 })],
    ['a decision older than 12 months', consentRecord({ at: Date.now() - 366 * 24 * 60 * 60 * 1000 })],
    ['no tracking decision', consentRecord(null)],
  ])('%s in localStorage: not counted', (_name, record) => {
    window.localStorage.setItem('consent:demo', JSON.stringify(record));
    runAbHead(required());
    expectNotCounted();
  });

  it('an unreadable localStorage value counts as no consent (the cookie is not consulted)', () => {
    window.localStorage.setItem('consent:demo', '{broken');
    setCookie('consent_demo', encodeConsentCookie(consentRecord({})));
    runAbHead(required());
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
  });

  it('the consent of another store does not count', () => {
    window.localStorage.setItem('consent:other', JSON.stringify(consentRecord({})));
    runAbHead(required());
    expectNotCounted();
  });

  it('analytics granted in the consent cookie (storage empty): counted', () => {
    setCookie('consent_demo', encodeConsentCookie(consentRecord({})));
    runAbHead(required());
    expect(state()?.c).toBe(1);
  });

  it.each([
    ['refused', consentRecord({ analytics: false })],
    ['expired', consentRecord({ at: Date.now() - 366 * 24 * 60 * 60 * 1000 })],
    ['older purpose version', consentRecord({ pv: CONSENT_PURPOSE_VERSION - 1 })],
  ])('consent cookie %s: not counted', (_name, record) => {
    setCookie('consent_demo', encodeConsentCookie(record));
    runAbHead(required());
    expectNotCounted();
  });

  it('a malformed consent cookie throws nothing', () => {
    setCookie('consent_demo', '3.%%%');
    expect(() => runAbHead(required())).not.toThrow();
    expectNotCounted();
  });

  it('with the setting off the stored refusal is not read at all', () => {
    window.localStorage.setItem('consent:demo', JSON.stringify(consentRecord({ analytics: false })));
    runAbHead(payload());
    expect(state()?.c).toBe(1);
  });
});

describe('failures', () => {
  it('cookies blocked: variant A, not counted', () => {
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => undefined });
    runAbHead(payload({ split_b: 99 }));
    expect(state()).toEqual({ id: ID, v: 'A', c: 0 });
    expect(style()).toBeNull();
  });

  it('a throwing cookie API throws nothing out of the script', () => {
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    expect(() => runAbHead(payload())).not.toThrow();
    expect(style()).toBeNull();
    expect(state()?.c).toBe(0);
  });

  it('B without css adds no style element', () => {
    setCookie('msab_vid', vidFor('B'));
    runAbHead(payload({ css: '', js: 'void 0' }));
    expect(state()?.v).toBe('B');
    expect(style()).toBeNull();
  });
});
