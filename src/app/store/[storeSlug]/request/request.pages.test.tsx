import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The two routes of the `catalog_quote` store app (plans/namez-business/
// PHASE6-DESIGN.md, section 6.1): they exist only for a store with the app.
// For every other store the paths answer "not found", as before the app.

const state = {
  store: {} as unknown,
  error: null as unknown,
  pathPrefix: undefined as string | undefined,
};
const basketProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('@/lib/api', () => ({
  API_URL: 'https://api.example.com/api',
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
vi.mock('@/components/quoteRequest/RequestBasketPage', () => ({
  RequestBasketPage: (props: Record<string, unknown>) => {
    basketProps.last = props;
    return <div data-testid="basket-page" />;
  },
}));

import BasketRoute, { generateMetadata as basketMetadata } from './basket/page';
import SentRoute, { generateMetadata as sentMetadata } from './sent/page';
import { StoreUnavailableError } from '@/lib/apiAvailability';

const STORE = {
  id: '7a1d3c4e-0000-4000-8000-00000000aaaa',
  name: 'Demo Store',
  language_config: { primary_locale: 'sv' },
  tax: { pricing_mode: 'EXCLUSIVE' },
};
const ON = {
  ...STORE,
  apps: { catalog_quote: { enabled: true, settings: { org_number_required: true, form: { phone: 'required' }, privacy_path: '/integritet' } } },
};
const args = (query: Record<string, string | string[]> = {}) => ({
  params: Promise.resolve({ storeSlug: 'demo' }),
  searchParams: Promise.resolve(query),
});
const basket = async (query: Record<string, string> = {}) => renderToStaticMarkup(await BasketRoute(args(query)));
const sent = async (query: Record<string, string | string[]> = {}) => renderToStaticMarkup(await SentRoute(args(query)));

beforeEach(() => {
  state.store = ON;
  state.error = null;
  state.pathPrefix = undefined;
  basketProps.last = null;
});

describe('app off: the pages do not exist', () => {
  it.each([
    ['no apps block', STORE],
    ['empty apps', { ...STORE, apps: {} }],
    ['other apps', { ...STORE, apps: { b2b: { enabled: true }, supplier_sync: { enabled: true } } }],
    ['disabled entry', { ...STORE, apps: { catalog_quote: { enabled: false } } }],
    ['no store', null],
  ])('%s: not found on both routes', async (_name, store) => {
    state.store = store;
    await expect(basket()).rejects.toThrow('NOT_FOUND');
    await expect(sent({ number: 'OF-2026-0001' })).rejects.toThrow('NOT_FOUND');
    expect(basketProps.last).toBeNull();
  });

  it('an unknown store is not found; an API failure is not a 404', async () => {
    state.error = Object.assign(new Error('Store not found'), { status: 404 });
    await expect(basket()).rejects.toThrow('NOT_FOUND');
    state.error = Object.assign(new Error('bad gateway'), { status: 502 });
    await expect(basket()).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(sent()).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});

describe('app on: the basket page', () => {
  it('hands the store id, the locale, the settings and the texts of the locale to the client page', async () => {
    const html = await basket();
    expect(html).toContain('data-testid="basket-page"');
    expect(html).toContain('dir="ltr"');
    const props = basketProps.last!;
    expect(props.storeId).toBe(STORE.id);
    expect(props.storeSlug).toBe('demo');
    expect(props.locale).toBe('sv');
    expect(props.linkPrefix).toBe('');
    // The phase 7 keys are absent from this store's payload: their defaults.
    expect(props.settings).toEqual({
      org_number_required: true,
      form: { phone: 'required', needed_by: true, print_choice: true },
      privacy_path: '/integritet',
      tiers: [
        { min: 1, max: 7, pct: 0 },
        { min: 8, max: 23, pct: 10 },
        { min: 24, max: 71, pct: 20 },
        { min: 72, max: 143, pct: 25 },
        { min: 144, max: 0, pct: 30 },
      ],
      tier_scope: 'basket',
      from_basis: 'single',
      stock_display: 'exact',
      stock_note: {},
    });
    expect(props.vatNote).toBe('exkl. moms');
    const labels = props.labels as Record<string, Record<string, string>>;
    expect(Object.keys(labels).sort()).toEqual(['basket', 'errors', 'form']);
    expect(labels.basket.title).toBe('Offertförfrågan');
  });

  it('follows the locale of the URL, right to left for Arabic', async () => {
    const html = await basket({ lang: 'ar' });
    expect(html).toContain('dir="rtl"');
    expect(basketProps.last!.locale).toBe('ar');
    expect(basketProps.last!.linkPrefix).toBe('/ar');
    expect((basketProps.last!.labels as { basket: { title: string } }).basket.title).toBe('طلب عرض سعر');
  });

  it('uses the path prefix of a locale-path market', async () => {
    state.pathPrefix = '/de-at';
    await basket({ lang: 'de' });
    expect(basketProps.last!.linkPrefix).toBe('/de-at');
  });

  it('the VAT note follows the store tax setting; none without one', async () => {
    state.store = { ...ON, tax: { pricing_mode: 'INCLUSIVE' } };
    await basket();
    expect(basketProps.last!.vatNote).toBe('inkl. moms');
    state.store = { ...ON, tax: undefined };
    await basket();
    expect(basketProps.last!.vatNote).toBeNull();
  });

  it('falls back to the slug as basket key when the payload has no id', async () => {
    state.store = { ...ON, id: undefined };
    await basket();
    expect(basketProps.last!.storeId).toBe('demo');
  });
});

describe('app on: the sent page', () => {
  it('shows the number only in the format the API issues', async () => {
    const html = await sent({ number: 'OF-2026-0001' });
    expect(html).toContain('Tack, vi har tagit emot din förfrågan');
    expect(html).toContain('Ditt förfrågningsnummer är OF-2026-0001.');
    expect(html).toContain('href="/products"');
    for (const number of ['<script>alert(1)</script>', 'of-1', '', ['OF-2026-0001', 'OF-2026-0002']]) {
      const other = await sent({ number });
      expect(other).not.toContain('data-quote-number');
      expect(other).not.toContain('script');
      expect(other).toContain('Tack, vi har tagit emot din förfrågan');
    }
  });

  it('links stay in the visitor locale', async () => {
    expect(await sent({ lang: 'en', number: 'OF-2026-0001' })).toContain('href="/en/products"');
  });
});

describe('metadata', () => {
  it('both pages are never indexable and carry a title in the page locale', async () => {
    expect(await basketMetadata(args())).toEqual({ title: 'Offertförfrågan | Demo Store', robots: { index: false, follow: false } });
    expect(await sentMetadata(args({ lang: 'en' }))).toEqual({
      title: 'Thank you, we have received your request | Demo Store',
      robots: { index: false, follow: false },
    });
  });

  it('app off or API down: still noindex, no title of the app', async () => {
    state.store = STORE;
    expect(await basketMetadata(args())).toEqual({ robots: { index: false, follow: false } });
    state.error = new Error('down');
    expect(await sentMetadata(args())).toEqual({ robots: { index: false, follow: false } });
  });
});
