import { beforeEach, describe, expect, it, vi } from 'vitest';

// The `/go/<code>` page (store app `supplier_sync`, plans/namez-business/
// PHASE7-DESIGN.md, section 7): it exists only for a store with the app,
// redirects a known code to its product and is "not found" when the API says
// so, except for a miss that came from the header search. When the API gives
// no answer (limit, 5xx, network) the code is never "not found".

const state = {
  store: {} as unknown,
  error: null as unknown,
  pathPrefix: undefined as string | undefined,
};
const fetchMock = vi.fn();

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (href: string) => {
    throw new Error(`REDIRECT ${href}`);
  },
  permanentRedirect: (href: string) => {
    throw new Error(`PERMANENT ${href}`);
  },
}));
vi.mock('@/lib/api', () => ({
  API_URL: 'https://api.example.com/api',
  storeTag: (slug: string) => `store:${slug}`,
  storefront: {
    getStore: async () => {
      if (state.error) throw state.error;
      return state.store;
    },
  },
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestPathPrefix: async () => state.pathPrefix,
}));

import GoPage, { metadata } from './page';
import { StoreUnavailableError } from '@/lib/apiAvailability';

const STORE = { id: 's1', name: 'Demo', language_config: { primary_locale: 'sv' } };
const ON = { ...STORE, apps: { supplier_sync: { enabled: true } } };

const go = (code: string, query: Record<string, string | string[]> = {}) =>
  GoPage({ params: Promise.resolve({ storeSlug: 'demo', code }), searchParams: Promise.resolve(query) });

const answer = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body });
const lastUrl = () => String(fetchMock.mock.calls.at(-1)![0]);

beforeEach(() => {
  state.store = ON;
  state.error = null;
  state.pathPrefix = undefined;
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(answer({ code: 'NOT_AVAILABLE' }, false, 404));
  vi.stubGlobal('fetch', fetchMock);
});

describe('app off: the page does not exist', () => {
  it.each([
    ['no apps block', STORE],
    ['empty apps', { ...STORE, apps: {} }],
    ['the quote app alone', { ...STORE, apps: { catalog_quote: { enabled: true } } }],
    ['disabled entry', { ...STORE, apps: { supplier_sync: { enabled: false } } }],
    ['no store', null],
  ])('%s: not found, and nothing is asked', async (_name, store) => {
    state.store = store;
    await expect(go('CA6502')).rejects.toThrow('NOT_FOUND');
    await expect(go('CA6502', { from: 'search' })).rejects.toThrow('NOT_FOUND');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an unknown store is not found; an API failure of the store read is not a 404', async () => {
    state.error = Object.assign(new Error('Store not found'), { status: 404 });
    await expect(go('CA6502')).rejects.toThrow('NOT_FOUND');
    state.error = Object.assign(new Error('bad gateway'), { status: 502 });
    await expect(go('CA6502')).rejects.toBeInstanceOf(StoreUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is never indexable', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

describe('a known code', () => {
  it('redirects to the product page', async () => {
    fetchMock.mockResolvedValue(answer({ data: { slug: 'polo-star' } }));
    await expect(go('CA6502')).rejects.toThrow('REDIRECT /products/polo-star');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lastUrl()).toBe('https://api.example.com/api/storefront/demo/supplier/go/CA6502?locale=sv');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe('GET');
    expect(JSON.stringify(init)).not.toMatch(/authorization|credentials|cookie/i);
  });

  it('an article code carries its variant; a bare answer body is read as well', async () => {
    fetchMock.mockResolvedValue(answer({ slug: 'polo-star', variant_id: '3f0c1c1e-0b7e-4a57-9a53-000000000001' }));
    await expect(go('CA6502-01-3')).rejects.toThrow('REDIRECT /products/polo-star?variant=3f0c1c1e-0b7e-4a57-9a53-000000000001');
    expect(lastUrl()).toContain('/supplier/go/CA6502-01-3?');
  });

  it('keeps the locale of the URL and the path prefix of a market', async () => {
    fetchMock.mockResolvedValue(answer({ data: { slug: 'polo-star', variant_id: 'v1' } }));
    await expect(go('CA6502', { lang: 'en' })).rejects.toThrow('REDIRECT /en/products/polo-star?variant=v1');
    expect(lastUrl()).toContain('?locale=en');
    state.pathPrefix = '/de-at';
    await expect(go('CA6502', { lang: 'de' })).rejects.toThrow('REDIRECT /de-at/products/polo-star?variant=v1');
    state.pathPrefix = '';
    await expect(go('CA6502')).rejects.toThrow('REDIRECT /products/polo-star?variant=v1');
  });

  it('a slug with other letters is encoded in the address', async () => {
    fetchMock.mockResolvedValue(answer({ data: { slug: 'tröja-blå' } }));
    await expect(go('CA6502')).rejects.toThrow('REDIRECT /products/tr%c3%b6ja-bl%c3%a5');
  });

  it('a malformed answer is a miss (no open redirect through the slug)', async () => {
    for (const data of [{ slug: 'a/b' }, { slug: '//evil.example' }, { slug: 'https://evil.example' }, { slug: '' }, { slug: 5 }, null, 'x', { slug: 'x y' }]) {
      fetchMock.mockResolvedValue(answer({ data }));
      await expect(go('CA6502'), JSON.stringify(data)).rejects.toThrow('NOT_FOUND');
    }
    // A variant id of another shape is dropped, the product is still found.
    fetchMock.mockResolvedValue(answer({ data: { slug: 'polo-star', variant_id: 'x&y=1' } }));
    await expect(go('CA6502')).rejects.toThrow(/^REDIRECT \/products\/polo-star$/);
  });
});

describe('the API gives no answer (request limit, 5xx, network)', () => {
  const failures: [string, () => void][] = [
    ['429', () => fetchMock.mockResolvedValue(answer({}, false, 429))],
    ['408', () => fetchMock.mockResolvedValue(answer({}, false, 408))],
    ['500', () => fetchMock.mockResolvedValue(answer({}, false, 500))],
    ['502', () => fetchMock.mockResolvedValue(answer({}, false, 502))],
    ['503', () => fetchMock.mockResolvedValue(answer({}, false, 503))],
    ['network', () => fetchMock.mockRejectedValue(new TypeError('fetch failed'))],
    [
      'a 200 that is not JSON',
      () =>
        fetchMock.mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token <');
          },
        }),
    ],
  ];

  it.each(failures)('%s on a link: temporarily unavailable, never "not found"', async (_name, fail) => {
    fail();
    const error = await go('CA6502').then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(StoreUnavailableError);
    expect(String((error as Error).message)).not.toContain('NOT_FOUND');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(failures)('%s from the header search: the normal search runs for the typed text', async (_name, fail) => {
    fail();
    await expect(go('CA6502', { from: 'search' })).rejects.toThrow(/^REDIRECT \/products\?search=CA6502$/);
    await expect(go('CA6502', { from: 'search', lang: 'en' })).rejects.toThrow(/^REDIRECT \/en\/products\?search=CA6502$/);
  });

  it('the next read after a failure finds the code again', async () => {
    fetchMock.mockResolvedValueOnce(answer({}, false, 429));
    await expect(go('CA6502')).rejects.toBeInstanceOf(StoreUnavailableError);
    fetchMock.mockResolvedValue(answer({ data: { slug: 'polo-star' } }));
    await expect(go('CA6502')).rejects.toThrow('REDIRECT /products/polo-star');
  });
});

describe('an unknown code', () => {
  it('typed or followed from a link: not found', async () => {
    await expect(go('ZZ9999')).rejects.toThrow('NOT_FOUND');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Any other definitive 4xx is the same answer.
    fetchMock.mockResolvedValue(answer({}, false, 400));
    await expect(go('ZZ9999')).rejects.toThrow('NOT_FOUND');
  });

  it('from the header search: the normal search runs instead', async () => {
    await expect(go('ZZ9999', { from: 'search' })).rejects.toThrow(/^REDIRECT \/products\?search=ZZ9999$/);
    await expect(go('ZZ9999', { from: 'search', lang: 'en' })).rejects.toThrow(/^REDIRECT \/en\/products\?search=ZZ9999$/);
    state.pathPrefix = '/de-at';
    await expect(go('ZZ9999', { from: 'search' })).rejects.toThrow(/^REDIRECT \/de-at\/products\?search=ZZ9999$/);
    // Any other value of `from` is not the search.
    state.pathPrefix = undefined;
    await expect(go('ZZ9999', { from: 'mail' })).rejects.toThrow('NOT_FOUND');
    await expect(go('ZZ9999', { from: ['search', 'x'] })).rejects.toThrow('NOT_FOUND');
  });

  it('a text that cannot be a code never reaches the API', async () => {
    // Even while the API fails: such a text is decided without it.
    fetchMock.mockResolvedValue(answer({}, false, 429));
    for (const code of ['a', 'CA%206502', 'CA%2F6502', '%3Cscript%3E', 'x'.repeat(65), '%20']) {
      await expect(go(code), code).rejects.toThrow('NOT_FOUND');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    // From the search such a text is still searched, encoded and capped.
    await expect(go('hoodie%20svart', { from: 'search' })).rejects.toThrow(/^REDIRECT \/products\?search=hoodie\+svart$/);
    await expect(go('a%26b%3Dc', { from: 'search' })).rejects.toThrow(/^REDIRECT \/products\?search=a%26b%3Dc$/);
    await expect(go('x'.repeat(300), { from: 'search' })).rejects.toThrow(new RegExp(`^REDIRECT /products\\?search=x{100}$`));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
