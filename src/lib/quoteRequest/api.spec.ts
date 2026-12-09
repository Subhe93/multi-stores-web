import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuoteApiError, previewQuote, submitQuote } from './api';
import { CATALOG_QUOTE_DEFAULTS, isStorePath, normalizeCatalogQuoteSettings } from './settings';

// Browser calls of the `catalog_quote` app and its public settings.

const VARIANT = '3f0c1c1e-0b7e-4a57-9a53-0000000000a1';

function answer(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('previewQuote / submitQuote', () => {
  it('posts to the two public routes of the store and unwraps the answer', async () => {
    const fetchMock = vi.fn(async () => answer(200, { success: true, data: { currency: 'SEK', lines: [], unavailable: [], total_pieces: 0, estimated_total: 0 } }));
    vi.stubGlobal('fetch', fetchMock);
    const preview = await previewQuote('demo store', { lines: [{ variant_id: VARIANT, quantity: 5 }], locale: 'sv' });
    expect(preview.currency).toBe('SEK');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith('/storefront/demo%20store/quote-requests/preview')).toBe(true);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ lines: [{ variant_id: VARIANT, quantity: 5 }], locale: 'sv' });

    fetchMock.mockResolvedValueOnce(answer(201, { success: true, data: { ok: true, number: 'OF-2026-0001' } }));
    const sent = await submitQuote('demo', {
      idempotency_key: 'k'.repeat(32),
      lines: [{ variant_id: VARIANT, quantity: 5 }],
      contact: { name: 'A', company: 'B', email: 'a@b.se' },
    });
    expect(sent).toEqual({ ok: true, number: 'OF-2026-0001' });
    expect((fetchMock.mock.calls[1] as unknown as [string])[0].endsWith('/storefront/demo/quote-requests')).toBe(true);
  });

  it('sends no credentials and no authorization header', async () => {
    const fetchMock = vi.fn(async () => answer(200, { data: {} }));
    vi.stubGlobal('fetch', fetchMock);
    await previewQuote('demo', { lines: [{ variant_id: VARIANT, quantity: 1 }] });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.credentials).toBeUndefined();
    expect(Object.keys(init.headers as object)).toEqual(['Content-Type']);
  });

  it('a refusal becomes a QuoteApiError with status, code and coded extras; the server text is not the message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        answer(422, {
          success: false,
          code: 'QUOTE_CONTACT_INVALID',
          message: 'Some contact fields are missing or not valid.',
          fields: { email: 'FORMAT', name: 'REQUIRED', odd: 7 },
        }),
      ),
    );
    const err = await submitQuote('demo', { idempotency_key: 'k'.repeat(32), lines: [], contact: { name: '', company: '', email: '' } }).catch((e) => e);
    expect(err).toBeInstanceOf(QuoteApiError);
    expect(err.status).toBe(422);
    expect(err.code).toBe('QUOTE_CONTACT_INVALID');
    expect(err.fields).toEqual({ email: 'FORMAT', name: 'REQUIRED' });
    expect(err.message).toBe('QUOTE_CONTACT_INVALID');
  });

  it('carries the unavailable ids and the limit name', async () => {
    const fetchMock = vi.fn(async () => answer(422, { code: 'QUOTE_LINES_UNAVAILABLE', unavailable: [VARIANT, 5] }));
    vi.stubGlobal('fetch', fetchMock);
    const a = await previewQuote('demo', { lines: [] }).catch((e) => e);
    expect(a.unavailable).toEqual([VARIANT]);
    fetchMock.mockResolvedValueOnce(answer(422, { code: 'QUOTE_LIMIT_EXCEEDED', limit: 'lines' }));
    const b = await previewQuote('demo', { lines: [] }).catch((e) => e);
    expect(b.limit).toBe('lines');
  });

  it('an error answer without a JSON body keeps its HTTP status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 429, json: async () => { throw new Error('not json'); } }) as unknown as Response),
    );
    const err = await previewQuote('demo', { lines: [] }).catch((e) => e);
    expect(err).toBeInstanceOf(QuoteApiError);
    expect(err.status).toBe(429);
    expect(err.code).toBeUndefined();
  });

  it('passes the abort signal of the preview', async () => {
    const fetchMock = vi.fn(async () => answer(200, { data: {} }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    await previewQuote('demo', { lines: [] }, controller.signal);
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBe(controller.signal);
  });
});

describe('normalizeCatalogQuoteSettings', () => {
  it('anything odd is the default', () => {
    for (const raw of [undefined, null, 'x', [], 5, {}]) expect(normalizeCatalogQuoteSettings(raw)).toEqual(CATALOG_QUOTE_DEFAULTS);
    expect(normalizeCatalogQuoteSettings({ org_number_required: 'yes', form: { phone: 'maybe', needed_by: 1, print_choice: null }, privacy_path: 5 })).toEqual(
      CATALOG_QUOTE_DEFAULTS,
    );
  });

  it('reads the public keys of the storefront payload', () => {
    expect(
      normalizeCatalogQuoteSettings({
        mode: 'catalog',
        price_visibility: 'public',
        org_number_required: true,
        form: { phone: 'required', needed_by: false, print_choice: false },
        privacy_path: '/integritet',
      }),
    ).toEqual({
      org_number_required: true,
      form: { phone: 'required', needed_by: false, print_choice: false },
      privacy_path: '/integritet',
      // Phase 7 keys absent from the payload: their defaults.
      tiers: CATALOG_QUOTE_DEFAULTS.tiers,
      tier_scope: 'basket',
      from_basis: 'single',
      stock_display: 'exact',
      stock_note: {},
    });
  });

  it('the privacy link is always a path of the store itself', () => {
    for (const bad of ['https://evil.example/', '//evil.example', 'javascript:alert(1)', 'legal/privacy', '/a b', '/a\\b', `/${'a'.repeat(200)}`, '/a\nb']) {
      expect(isStorePath(bad), bad).toBe(false);
      expect(normalizeCatalogQuoteSettings({ privacy_path: bad }).privacy_path).toBe('/legal/privacy');
    }
    expect(isStorePath('/legal/privacy')).toBe(true);
    expect(isStorePath('/integritetspolicy?x=1')).toBe(true);
  });
});
