import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AB_EXPOSURE_MAX,
  AB_EXPOSURE_MAX_AGE_MS,
  abCheckoutBody,
  abExposureKey,
  abTrackAddToCart,
  abTrackCheckoutStarted,
  dropAbExposure,
  readAbExposures,
  readAbVisitorId,
  recordAbExposure,
  sendAbEventOnce,
} from './exposure';

// The exposure store and the counting calls of platform code (M181): no
// exposure = no request and unchanged checkout bodies; every event is sent
// once per browser and experiment.

vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api' }));

const SLUG = 'demo';
const VID = 'visitor-00000000000001';
const exp = (n: number) => `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`;
const prod = (n: number) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, '0')}`;

let fetchMock: ReturnType<typeof vi.fn>;
let fetchOk = true;
const bodies = () => fetchMock.mock.calls.map((call) => JSON.parse((call[1] as RequestInit).body as string));
const flushPromises = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

beforeEach(() => {
  window.localStorage.clear();
  for (const part of document.cookie.split('; ')) {
    const name = part.split('=')[0];
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
  document.cookie = `msab_vid=${VID}; Path=/`;
  fetchOk = true;
  fetchMock = vi.fn(async () => ({ ok: fetchOk, status: fetchOk ? 204 : 500 }));
  vi.stubGlobal('fetch', fetchMock);
});

describe('exposure store', () => {
  it('writes the documented shape under msab:<slug>', () => {
    recordAbExposure(SLUG, exp(1), 'B', prod(1), 1000);
    expect(JSON.parse(window.localStorage.getItem('msab:demo')!)).toEqual({
      [exp(1)]: { v: 'B', p: [prod(1)], t: 1000, s: {}, i: VID },
    });
    expect(abExposureKey(SLUG)).toBe('msab:demo');
  });

  it('adds products of the same experiment without duplicates and keeps the sent flags', async () => {
    recordAbExposure(SLUG, exp(1), 'A', prod(1));
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    recordAbExposure(SLUG, exp(1), 'A', prod(2));
    recordAbExposure(SLUG, exp(1), 'A', prod(1));
    const entry = readAbExposures(SLUG)[exp(1)];
    expect(entry.p).toEqual([prod(2), prod(1)]);
    expect(entry.s).toEqual({ visitor: 1 });
  });

  it('keeps at most 10 experiments, dropping the oldest', () => {
    for (let i = 1; i <= AB_EXPOSURE_MAX + 3; i++) recordAbExposure(SLUG, exp(i), 'A', prod(1), 1000 + i);
    const ids = Object.keys(readAbExposures(SLUG, 2000));
    expect(ids).toHaveLength(AB_EXPOSURE_MAX);
    expect(ids).not.toContain(exp(1));
    expect(ids).not.toContain(exp(3));
    expect(ids).toContain(exp(4));
    expect(ids).toContain(exp(13));
  });

  it('drops entries older than 90 days', () => {
    const now = Date.now();
    recordAbExposure(SLUG, exp(1), 'A', prod(1), now - AB_EXPOSURE_MAX_AGE_MS - 1);
    recordAbExposure(SLUG, exp(2), 'B', prod(2), now);
    expect(Object.keys(readAbExposures(SLUG, now))).toEqual([exp(2)]);
    // The next write removes the expired entry from storage too.
    recordAbExposure(SLUG, exp(2), 'B', prod(2), now);
    expect(Object.keys(JSON.parse(window.localStorage.getItem('msab:demo')!))).toEqual([exp(2)]);
  });

  it('ignores malformed storage content', () => {
    for (const value of ['{broken', '[]', '"x"', JSON.stringify({ nope: { v: 'A', p: [], t: Date.now(), s: {} } }), JSON.stringify({ [exp(1)]: { v: 'C', p: [], t: Date.now() } })]) {
      window.localStorage.setItem('msab:demo', value);
      expect(readAbExposures(SLUG)).toEqual({});
    }
  });

  it('is kept per store', () => {
    recordAbExposure('one', exp(1), 'A', prod(1));
    expect(readAbExposures('two')).toEqual({});
    expect(abCheckoutBody('two')).toEqual({});
  });

  it('dropAbExposure removes one experiment, and the key with the last one', () => {
    recordAbExposure(SLUG, exp(1), 'A', prod(1));
    recordAbExposure(SLUG, exp(2), 'A', prod(1));
    dropAbExposure(SLUG, exp(1));
    expect(Object.keys(readAbExposures(SLUG))).toEqual([exp(2)]);
    dropAbExposure(SLUG, exp(2));
    expect(window.localStorage.getItem('msab:demo')).toBeNull();
  });
});

describe('visitor id', () => {
  it('reads a well-formed cookie only', () => {
    expect(readAbVisitorId()).toBe(VID);
    document.cookie = 'msab_vid=short; Path=/';
    expect(readAbVisitorId()).toBeNull();
  });
});

describe('without an exposure (every store without a running experiment)', () => {
  it('sends nothing and adds nothing to a checkout body', () => {
    abTrackAddToCart(SLUG, prod(1));
    abTrackCheckoutStarted(SLUG, [prod(1), prod(2)]);
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    sendAbEventOnce(SLUG, exp(1), 'target_missing');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(abCheckoutBody(SLUG)).toEqual({});
    expect({ notes: 'x', ...abCheckoutBody(SLUG) }).toEqual({ notes: 'x' });
    expect(window.localStorage.length).toBe(0);
  });

  it('tolerates a missing slug or product', () => {
    expect(() => abTrackAddToCart(undefined, prod(1))).not.toThrow();
    expect(() => abTrackAddToCart(SLUG, null)).not.toThrow();
    expect(() => abTrackCheckoutStarted(null, [])).not.toThrow();
    expect(abCheckoutBody(undefined)).toEqual({});
  });
});

describe('beacons', () => {
  beforeEach(() => {
    recordAbExposure(SLUG, exp(1), 'B', prod(1));
  });

  it('visitor: one request with the contract body, to the public route, without credentials', async () => {
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.com/api/storefront/demo/ab/events');
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' } });
    // No variant in the body: the server computes it from the visitor id.
    expect(JSON.parse(init.body as string)).toEqual({ experiment_id: exp(1), vid: VID, event: 'visitor' });
  });

  it('visitor is counted once: later page views send nothing', async () => {
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    recordAbExposure(SLUG, exp(1), 'B', prod(1));
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a visitor request that failed is sent again on the next page view', async () => {
    fetchOk = false;
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(readAbExposures(SLUG)[exp(1)].s.visitor).toBeUndefined();
    fetchOk = true;
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readAbExposures(SLUG)[exp(1)].s.visitor).toBe(1);
  });

  it('a network error never rejects', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('offline');
    });
    expect(() => sendAbEventOnce(SLUG, exp(1), 'visitor')).not.toThrow();
    abTrackAddToCart(SLUG, prod(1));
    await flushPromises();
  });

  it('add to cart: once per experiment, only for a product the visitor was shown', async () => {
    abTrackAddToCart(SLUG, prod(2));
    expect(fetchMock).not.toHaveBeenCalled();
    abTrackAddToCart(SLUG, prod(1));
    abTrackAddToCart(SLUG, prod(1));
    await flushPromises();
    abTrackAddToCart(SLUG, prod(1));
    await flushPromises();
    // The visitor of this browser was not confirmed yet: it goes first.
    expect(bodies()).toEqual([
      { experiment_id: exp(1), vid: VID, event: 'visitor' },
      { experiment_id: exp(1), vid: VID, event: 'add_to_cart', product_id: prod(1) },
    ]);
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({ visitor: 1, add_to_cart: 1 });
  });

  it('checkout started: one request per experiment with the first matching cart product, once', async () => {
    recordAbExposure(SLUG, exp(2), 'A', prod(2));
    recordAbExposure(SLUG, exp(3), 'A', prod(9));
    abTrackCheckoutStarted(SLUG, [prod(5), prod(2), prod(1), undefined]);
    abTrackCheckoutStarted(SLUG, [prod(1), prod(2)]);
    await flushPromises();
    abTrackCheckoutStarted(SLUG, [prod(1), prod(2)]);
    await flushPromises();
    const sent = bodies()
      .filter((b) => b.event !== 'visitor')
      .sort((a, b) => a.experiment_id.localeCompare(b.experiment_id));
    expect(sent).toEqual([
      { experiment_id: exp(1), vid: VID, event: 'checkout_started', product_id: prod(1) },
      { experiment_id: exp(2), vid: VID, event: 'checkout_started', product_id: prod(2) },
    ]);
  });

  it('target_missing and js_error: once each', async () => {
    for (let i = 0; i < 3; i++) {
      sendAbEventOnce(SLUG, exp(1), 'target_missing');
      sendAbEventOnce(SLUG, exp(1), 'js_error');
      await flushPromises();
    }
    expect(bodies().map((b) => b.event)).toEqual(['visitor', 'target_missing', 'js_error']);
  });

  it('an event raised while `visitor` is on its way waits for it (the API drops it otherwise)', async () => {
    let release: (res: { ok: boolean }) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    // What the runtime does when the experiment JS throws at once.
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    sendAbEventOnce(SLUG, exp(1), 'js_error');
    sendAbEventOnce(SLUG, exp(1), 'js_error');
    await flushPromises();
    expect(bodies().map((b) => b.event)).toEqual(['visitor']);
    // Not flagged while it was not sent.
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({});
    release({ ok: true });
    await flushPromises();
    expect(bodies().map((b) => b.event)).toEqual(['visitor', 'js_error']);
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({ visitor: 1, js_error: 1 });
  });

  it('an event whose `visitor` failed is not sent and not flagged: it is sent the next time', async () => {
    fetchOk = false;
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    sendAbEventOnce(SLUG, exp(1), 'js_error');
    await flushPromises();
    expect(bodies().map((b) => b.event)).toEqual(['visitor']);
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({});
    fetchOk = true;
    sendAbEventOnce(SLUG, exp(1), 'js_error');
    await flushPromises();
    expect(bodies().map((b) => b.event)).toEqual(['visitor', 'visitor', 'js_error']);
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({ visitor: 1, js_error: 1 });
  });

  it('an event that the API did not accept is not flagged', async () => {
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    fetchOk = false;
    abTrackAddToCart(SLUG, prod(1));
    await flushPromises();
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({ visitor: 1 });
    fetchOk = true;
    abTrackAddToCart(SLUG, prod(1));
    await flushPromises();
    expect(readAbExposures(SLUG)[exp(1)].s).toEqual({ visitor: 1, add_to_cart: 1 });
  });

  it('with a confirmed visitor an event leaves in the same tick (a click may navigate)', async () => {
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    abTrackAddToCart(SLUG, prod(1));
    expect(bodies().map((b) => b.event)).toEqual(['visitor', 'add_to_cart']);
    await flushPromises();
  });

  it('flags belong to the visitor id: a new id sends nothing until the product page records it again', async () => {
    const OTHER = 'visitor-00000000000002';
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(readAbExposures(SLUG)[exp(1)]).toMatchObject({ i: VID, s: { visitor: 1 } });
    // The cookie is replaced while the storage survives.
    document.cookie = `msab_vid=${OTHER}; Path=/`;
    abTrackAddToCart(SLUG, prod(1));
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(abCheckoutBody(SLUG)).toEqual({});
    // The next product page view records the entry for the new id.
    recordAbExposure(SLUG, exp(1), 'A', prod(3));
    expect(readAbExposures(SLUG)[exp(1)]).toMatchObject({ v: 'A', p: [prod(3)], s: {}, i: OTHER });
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    await flushPromises();
    expect(bodies()[1]).toEqual({ experiment_id: exp(1), vid: OTHER, event: 'visitor' });
    expect(abCheckoutBody(SLUG)).toEqual({ ab: { vid: OTHER, experiments: [exp(1)] } });
  });

  it('nothing is sent without the visitor cookie', () => {
    document.cookie = 'msab_vid=; Max-Age=0; Path=/';
    abTrackAddToCart(SLUG, prod(1));
    sendAbEventOnce(SLUG, exp(1), 'visitor');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(abCheckoutBody(SLUG)).toEqual({});
  });
});

describe('abCheckoutBody', () => {
  it('names the visitor and the exposed experiments (at most 10)', () => {
    recordAbExposure(SLUG, exp(1), 'B', prod(1), Date.now() - 10);
    recordAbExposure(SLUG, exp(2), 'A', prod(2), Date.now());
    expect(abCheckoutBody(SLUG)).toEqual({ ab: { vid: VID, experiments: [exp(2), exp(1)] } });
    // No variant, no product, nothing else: the server decides.
    expect(Object.keys(abCheckoutBody(SLUG).ab!)).toEqual(['vid', 'experiments']);
  });
});
