import { beforeEach, describe, expect, it, vi } from 'vitest';

// X11: the store 404 has a store-scoped head (title, description, Open Graph
// and Twitter) instead of the platform blocks inherited from the root layout,
// and its body carries the request language.

const state = {
  store: {} as Record<string, unknown>,
  cookieLocale: undefined as string | undefined,
  headers: {} as Record<string, string>,
  throwStore: false,
};

vi.mock('next/headers', () => ({
  headers: async () => ({ get: (k: string) => state.headers[k] ?? null }),
  cookies: async () => ({
    get: (k: string) => (k === 'x-store-locale' && state.cookieLocale ? { value: state.cookieLocale } : undefined),
  }),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (k: string) =>
    ({ notFoundTitle: 'Sidan hittades inte', notFoundDescription: 'Sidan finns inte.' })[k] ?? k,
}));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async () => {
      if (state.throwStore) throw new Error('down');
      return state.store;
    },
  },
  resolveMediaUrl: (u: string) => `https://api.example${u}`,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestPathPrefix: async () => undefined,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({ focusedBackToSite: async () => null }));
vi.mock('@/components/layout/ProductPreview', () => ({ ProductPreviewUnlock: () => null }));
vi.mock('@/components/layout/StoreNotFoundView', () => ({ StoreNotFoundView: () => <p>view</p> }));

import StoreNotFound, { generateMetadata } from './not-found';

const params = Promise.resolve({ storeSlug: 'namez-business' });

beforeEach(() => {
  state.store = {
    name: 'Namez Business – Profilkläder',
    logo_url: '/uploads/logo.png',
    language_config: { primary_locale: 'sv' },
    market: { countries: ['se'] },
  };
  state.cookieLocale = undefined;
  state.headers = {};
  state.throwStore = false;
});

describe('store not-found metadata', () => {
  it('uses the store brand, the 404 copy, the store logo and the store locale', async () => {
    const md = await generateMetadata({ params });
    expect(md.title).toBe('Sidan hittades inte | Namez Business');
    expect(md.description).toBe('Sidan finns inte.');
    expect(md.openGraph).toEqual({
      title: 'Sidan hittades inte | Namez Business',
      description: 'Sidan finns inte.',
      images: ['https://api.example/uploads/logo.png'],
      locale: 'sv_SE',
      type: 'website',
      siteName: 'Namez Business',
    });
    expect(md.twitter).toEqual({
      card: 'summary',
      title: 'Sidan hittades inte | Namez Business',
      description: 'Sidan finns inte.',
      images: ['https://api.example/uploads/logo.png'],
    });
    // Nothing of the platform brand survives in the store-scoped blocks.
    expect(JSON.stringify(md)).not.toContain('ShopsDoor');
  });

  it('a secondary locale from the cookie wins over the primary locale', async () => {
    state.cookieLocale = 'en';
    const md = await generateMetadata({ params });
    expect((md.openGraph as { locale?: string }).locale).toBe('en_SE');
  });

  it('an SVG logo gives no share image', async () => {
    state.store = { ...state.store, logo_url: '/uploads/logo.svg' };
    const md = await generateMetadata({ params });
    expect((md.openGraph as { images?: unknown }).images).toBeUndefined();
    expect(md.twitter && 'images' in md.twitter ? md.twitter.images : undefined).toBeUndefined();
  });

  it('an unreachable store gives no metadata (the layout values stay)', async () => {
    state.throwStore = true;
    expect(await generateMetadata({ params })).toEqual({});
  });
});

describe('store not-found body', () => {
  it('carries the request language', async () => {
    state.headers = { 'x-locale': 'en' };
    const el = (await StoreNotFound()) as React.ReactElement<{ lang?: string }>;
    expect(el.props.lang).toBe('en');
  });

  it('adds no lang when the request has none (the store root sets the primary)', async () => {
    const el = (await StoreNotFound()) as React.ReactElement<{ lang?: string }>;
    expect(el.props.lang).toBeUndefined();
  });
});
