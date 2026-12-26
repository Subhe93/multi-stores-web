import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import en from '@/i18n/messages/en.json';
import { listingFixtureProducts, type FixtureProduct } from '@/test/fixtures/listingProducts';

// /products with the smart search app: the "showing results for" / "did you
// mean" line above the built-in grid and in its empty state, and the block
// handed to a published catalog template. Without the block: no line.

const state = {
  rows: [] as FixtureProduct[],
  total: 0,
  meta: undefined as unknown,
  template: null as unknown,
};

const page = (params: { page: number; limit: number }) => ({
  items: structuredClone(state.rows.slice(0, params.limit)),
  total: state.total,
  page: params.page,
  limit: params.limit,
  has_more: params.page * params.limit < state.total,
  legacy: false,
  ...(state.meta ? { search_meta: state.meta } : {}),
});

const api = {
  getProducts: vi.fn<(...args: unknown[]) => Promise<FixtureProduct[]>>(async () => structuredClone(state.rows)),
  getProductsPage: vi.fn(async (_slug: string, params: { page: number; limit: number }) => page(params)),
};
const sectionProps = vi.fn();

const raw = (key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);

vi.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (k: string) => (ns ? `${ns}.${k}` : k),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((k: string) => k, { raw }),
}));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async () => ({
      name: 'Namez',
      currency: 'SEK',
      custom_domain: 'namez.se',
      language_config: { primary_locale: 'sv', secondary_locales: ['ar'] },
      theme_key: 'minimal',
    }),
    getProducts: (...a: unknown[]) => api.getProducts(...a),
    getProductsPage: (...a: [string, { page: number; limit: number }]) => api.getProductsPage(...a),
    getCreatorCategories: async () => [],
    getPublishedCatalogTemplate: async () => state.template,
  },
  resolveMediaUrl: (u?: string | null) => (u ? `https://api.example.com${u}` : ''),
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => 'se',
  getRequestNoindex: async () => false,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({ redirectFocusedBrowsing: async () => undefined }));
vi.mock('@/lib/preloadSections', () => ({ preloadSectionData: async () => ({}) }));
vi.mock('@/lib/productLinkCanonical.server', () => ({
  productLinkRewriter: async () => ({ refSlug: undefined, sections: async <T,>(sections: T) => sections }),
}));
vi.mock('@/themes/registry', () => ({ resolveTheme: () => ({ key: 'minimal' }) }));
vi.mock('@/themes/SectionRenderer', () => ({
  SectionRenderer: (p: { listing: unknown }): ReactNode => {
    sectionProps(p);
    return <div data-testid="sections" />;
  },
}));

import StoreProductsPage from './page';

async function renderPage(searchParams: Record<string, string> = {}) {
  const tree = await StoreProductsPage({
    params: Promise.resolve({ storeSlug: 'namez-se' }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderToStaticMarkup(tree);
}

const lineOf = (html: string) => html.match(/<p[^>]*data-search-meta="[^"]*"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? null;
const textOf = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');

beforeEach(() => {
  state.rows = listingFixtureProducts();
  state.total = state.rows.length;
  state.meta = undefined;
  state.template = null;
  api.getProducts.mockClear();
  api.getProductsPage.mockClear();
  sectionProps.mockClear();
});

describe('/products smart search line', () => {
  it('no block in the answer: no line, with or without a search', async () => {
    expect(lineOf(await renderPage())).toBeNull();
    expect(lineOf(await renderPage({ search: 'mugg' }))).toBeNull();
  });

  it('an exact match says nothing', async () => {
    state.meta = { mode: 'exact' };
    expect(lineOf(await renderPage({ search: 'mugg' }))).toBeNull();
  });

  it('legacy mode: the block of the probe drives the line above the grid', async () => {
    state.meta = { mode: 'corrected', corrected: 'mugg' };
    const html = await renderPage({ search: 'mgug' });
    expect(api.getProducts).toHaveBeenCalledTimes(1);
    expect(textOf(lineOf(html)!)).toBe('Showing results for mugg');
  });

  it('server mode: relaxed results with a suggestion link that keeps the other filters', async () => {
    state.total = 61;
    state.meta = { mode: 'relaxed', suggestions: ['svart mugg'] };
    const html = await renderPage({ search: 'svart mugg xyz', creator_category: 'kok', sort: 'price_asc', lang: 'ar' });
    expect(api.getProducts).not.toHaveBeenCalled();
    const line = lineOf(html)!;
    expect(textOf(line)).toBe('No product matches all of your words. Showing the closest matches. Did you mean svart mugg?');
    expect(line.replace(/&amp;/g, '&')).toContain('href="/ar/products?search=svart+mugg&creator_category=kok&lang=ar&sort=price_asc"');
  });

  it('empty listing: the correction is shown with the empty state', async () => {
    state.rows = [];
    state.total = 0;
    state.meta = { mode: 'corrected', corrected: 'mugg' };
    const html = await renderPage({ search: 'mgug', creator_category: 'kok' });
    expect(textOf(lineOf(html)!)).toBe('Showing results for mugg');
    expect(html).toContain('common.noProducts');
  });

  it('a published catalog template gets the block in its listing context', async () => {
    state.template = { snapshot: { sections: [{ id: 's1', type: 'product-listing', settings: {}, content: {} }] } };
    state.meta = { mode: 'corrected', corrected: 'mugg' };
    await renderPage({ search: 'mgug' });
    expect(sectionProps.mock.calls.at(-1)![0].listing).toMatchObject({ searchMeta: { mode: 'corrected', corrected: 'mugg' } });
    state.meta = undefined;
    await renderPage({ search: 'mugg' });
    expect('searchMeta' in sectionProps.mock.calls.at(-1)![0].listing).toBe(false);
  });
});
