import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The code lookup behind `/go/<code>`: three outcomes (found, a definitive
// miss, no answer), and in production a short store-tagged cache so that a
// repeated unknown code does not reach the API, whose request budget all
// visitors share through the web server's address.
//
// `next/cache` is replaced by a stand-in with the contract the lookup relies
// on: one entry per key, kept for `revalidate` seconds, dropped by a tag, and
// nothing kept when the read throws. The real cache is exercised by Next, not
// by this spec.

const cache = vi.hoisted(() => ({
  entries: new Map<string, { value: unknown; until: number; tags: string[] }>(),
  calls: [] as { key: string[]; tags: string[]; revalidate: number }[],
  now: 0,
}));

vi.mock('next/cache', () => ({
  unstable_cache:
    <T,>(read: () => Promise<T>, key: string[], options: { tags: string[]; revalidate: number }) =>
    async (): Promise<T> => {
      cache.calls.push({ key, tags: options.tags, revalidate: options.revalidate });
      const id = JSON.stringify(key);
      const hit = cache.entries.get(id);
      if (hit && hit.until > cache.now) return hit.value as T;
      const value = await read();
      cache.entries.set(id, { value, until: cache.now + options.revalidate, tags: options.tags });
      return value;
    },
}));

import { fetchSupplierGo, parseSupplierGo, SUPPLIER_GO_MISS_SECONDS, SUPPLIER_GO_REVALIDATE_SECONDS } from './go';

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const revalidateTag = (tag: string) => {
  for (const [id, entry] of cache.entries) if (entry.tags.includes(tag)) cache.entries.delete(id);
};

beforeEach(() => {
  cache.entries.clear();
  cache.calls = [];
  cache.now = 0;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('parseSupplierGo', () => {
  it('a slug that may stand in a link, an optional variant id, nothing else', () => {
    expect(parseSupplierGo({ slug: 'polo-star', variant_id: 'v-1', cost: 5 })).toEqual({ slug: 'polo-star', variant_id: 'v-1' });
    expect(parseSupplierGo({ slug: 'polo-star', variant_id: 'x&y=1' })).toEqual({ slug: 'polo-star' });
    for (const raw of [null, 'x', {}, { slug: '' }, { slug: 'a/b' }, { slug: '//evil.example' }, { slug: 'x y' }, { slug: 5 }]) expect(parseSupplierGo(raw)).toBeNull();
  });
});

describe('the three outcomes (outside production: every read asks the API)', () => {
  it('found: one GET of the public route, without credentials', async () => {
    fetchMock.mockResolvedValue(answer({ data: { slug: 'polo-star', variant_id: 'v1' } }));
    expect(await fetchSupplierGo('namez business', ' ca6502 ', 'sv')).toEqual({ kind: 'found', target: { slug: 'polo-star', variant_id: 'v1' } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/storefront\/namez%20business\/supplier\/go\/[^/?]+\?locale=sv$/);
    expect(init).toEqual({ method: 'GET', cache: 'no-store' });
    // No cache outside production.
    expect(cache.calls).toEqual([]);
  });

  it('a definitive 4xx, or a 200 without a usable slug, is a miss', async () => {
    for (const status of [404, 400, 410, 422]) {
      fetchMock.mockResolvedValue(answer({ code: 'NOT_AVAILABLE' }, status));
      expect(await fetchSupplierGo('demo', 'ZZ9999'), String(status)).toEqual({ kind: 'miss' });
    }
    fetchMock.mockResolvedValue(answer({ data: { slug: 'a/b' } }));
    expect(await fetchSupplierGo('demo', 'ZZ9999')).toEqual({ kind: 'miss' });
  });

  it('the request limit, a timeout, a 5xx, a broken body and a network failure are "no answer", never a miss', async () => {
    for (const status of [429, 408, 500, 502, 503, 504]) {
      fetchMock.mockResolvedValue(answer({ message: 'x' }, status));
      expect(await fetchSupplierGo('demo', 'CA6502'), String(status)).toEqual({ kind: 'unavailable' });
    }
    fetchMock.mockResolvedValue(new Response('<html>502</html>', { status: 200 }));
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'unavailable' });
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'unavailable' });
  });

  it('a text that cannot be a code is a miss without a request', async () => {
    for (const code of ['', ' ', 'a', 'CA 6502', 'x'.repeat(65), '<script>']) expect(await fetchSupplierGo('demo', code), code).toEqual({ kind: 'miss' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('production: the short cache', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));

  it('a repeated unknown code reaches the API once a minute', async () => {
    fetchMock.mockImplementation(async () => answer({ code: 'NOT_AVAILABLE' }, 404));
    for (let n = 0; n < 50; n += 1) expect(await fetchSupplierGo('demo', 'ZZ9999', 'sv')).toEqual({ kind: 'miss' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(SUPPLIER_GO_MISS_SECONDS).toBe(60);
    cache.now = SUPPLIER_GO_MISS_SECONDS - 1;
    await fetchSupplierGo('demo', 'ZZ9999', 'sv');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    cache.now = SUPPLIER_GO_MISS_SECONDS;
    await fetchSupplierGo('demo', 'ZZ9999', 'sv');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('the entry is store-tagged and keyed by store, code and locale', async () => {
    fetchMock.mockImplementation(async () => answer({}, 404));
    // The key is the cleaned code, so spaces around it do not make a second entry.
    await fetchSupplierGo('demo', ' ZZ9999 ', 'sv');
    await fetchSupplierGo('demo', 'ZZ9999', 'sv');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.calls[0].tags).toEqual(['store:demo']);
    expect(cache.calls[0].revalidate).toBe(60);
    expect(cache.calls[0].key).toEqual(cache.calls[1].key);
    // Another code, another locale and another store are other entries.
    await fetchSupplierGo('demo', 'ZZ9998', 'sv');
    await fetchSupplierGo('demo', 'ZZ9999', 'en');
    await fetchSupplierGo('other', 'ZZ9999', 'sv');
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(new Set(cache.calls.map((c) => JSON.stringify(c.key))).size).toBe(4);
    // A change in the store drops its entries (a newly imported code is found at once), not the other store's.
    revalidateTag('store:demo');
    fetchMock.mockImplementation(async () => answer({ data: { slug: 'new-model' } }));
    expect(await fetchSupplierGo('demo', 'ZZ9999', 'sv')).toEqual({ kind: 'found', target: { slug: 'new-model' } });
    expect(await fetchSupplierGo('other', 'ZZ9999', 'sv')).toEqual({ kind: 'miss' });
  });

  it('a temporary failure is never kept: the next read asks again and finds the code', async () => {
    fetchMock.mockImplementation(async () => answer({}, 429));
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'unavailable' });
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'unavailable' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(cache.entries.size).toBe(0);
    fetchMock.mockImplementation(async () => answer({ data: { slug: 'polo-star' } }));
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'found', target: { slug: 'polo-star' } });
    expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'found', target: { slug: 'polo-star' } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('the read itself keeps a found code for five minutes, store-tagged', async () => {
    fetchMock.mockImplementation(async () => answer({ data: { slug: 'polo-star' } }));
    await fetchSupplierGo('demo', 'CA6502');
    expect(fetchMock.mock.calls[0][1]).toEqual({ method: 'GET', next: { tags: ['store:demo'], revalidate: SUPPLIER_GO_REVALIDATE_SECONDS } });
    expect(SUPPLIER_GO_REVALIDATE_SECONDS).toBe(300);
  });

  it('a failure of the cache itself is "no answer", not a 404', async () => {
    fetchMock.mockImplementation(async () => answer({ data: { slug: 'polo-star' } }));
    cache.entries.set = () => {
      throw new Error('cache store down');
    };
    try {
      expect(await fetchSupplierGo('demo', 'CA6502')).toEqual({ kind: 'unavailable' });
    } finally {
      delete (cache.entries as { set?: unknown }).set;
    }
  });
});
