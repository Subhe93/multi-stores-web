import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import en from '@/i18n/messages/en.json';
import { listingFixtureProducts, type FixtureProduct } from '@/test/fixtures/listingProducts';

// /products of a store with the smart search app: a search request gets the
// results heading instead of the page banner and the thin line, one search
// field, and a helpful empty state. Without the app (or without a search)
// the page is exactly the page of before.

const state = {
  rows: [] as FixtureProduct[],
  total: 0,
  meta: undefined as unknown,
  apps: undefined as unknown,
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
      ...(state.apps === undefined ? {} : { apps: state.apps }),
    }),
    getProducts: async () => structuredClone(state.rows),
    getProductsPage: async (_slug: string, params: { page: number; limit: number }) => page(params),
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

const ON = { smart_search: { enabled: true } };
const textOf = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const headingOf = (html: string) => html.match(/<header[^>]*data-search-heading[\s\S]*?<\/header>/)?.[0] ?? null;
const h1s = (html: string) => [...html.matchAll(/<h1[\s\S]*?<\/h1>/g)].map((m) => textOf(m[0]));

beforeEach(() => {
  state.rows = listingFixtureProducts();
  state.total = state.rows.length;
  state.meta = undefined;
  state.apps = undefined;
  state.template = null;
  sectionProps.mockClear();
});

describe('/products with the smart search app off', () => {
  it('the markup is the same whatever the apps block says, with and without a search', async () => {
    const requests: Record<string, string>[] = [{}, { search: 'mugg' }, { search: 'mgug', creator_category: 'kok', sort: 'price_asc', lang: 'ar' }];
    for (const params of requests) {
      state.meta = params.search ? { mode: 'corrected', corrected: 'mugg' } : undefined;
      state.apps = undefined;
      const before = await renderPage(params);
      for (const apps of [{}, null, { smart_search: { enabled: false } }, { catalog_quote: { enabled: true } }, 'x']) {
        state.apps = apps;
        expect(await renderPage(params), JSON.stringify([params, apps])).toBe(before);
      }
      expect(before).not.toContain('data-search-heading');
      expect(h1s(before)).toEqual(['common.products']);
      // The listing's own search field and the thin line are there as before.
      expect(before).toContain('name="search"');
      if (params.search) expect(before).toContain('data-search-meta="corrected"');
    }
  });
});

describe('/products with the smart search app on', () => {
  beforeEach(() => {
    state.apps = ON;
  });

  it('without a search the page is the page of before (banner, field, no heading)', async () => {
    const on = await renderPage();
    state.apps = undefined;
    expect(on).toBe(await renderPage());
  });

  it('a search: the heading with term and count replaces the banner; one h1; no second search field', async () => {
    state.total = 61;
    state.meta = { mode: 'exact' };
    const html = await renderPage({ search: 'mugg' });
    expect(h1s(html)).toEqual(['Search results for “mugg”']);
    const heading = headingOf(html)!;
    expect(textOf(heading)).toContain('61 store.productsCount');
    expect(heading).not.toContain('data-search-meta');
    // The header's field is the search field: the listing's own one is not sent.
    expect(html).not.toContain('name="search"');
    // A way out of the search that keeps nothing of it.
    expect(heading).toContain('href="/products"');
  });

  it('a correction is part of the heading (the thin line is gone), the corrected text is the title', async () => {
    state.meta = { mode: 'corrected', corrected: 'mugg' };
    const html = await renderPage({ search: 'mgug', creator_category: 'kok', lang: 'ar' });
    expect(h1s(html)).toEqual(['Search results for “mugg”']);
    expect(html.match(/data-search-meta=/g)).toHaveLength(1);
    expect(textOf(headingOf(html)!)).toContain('You searched for mgug. Showing results for mugg');
    // Clearing the search keeps the other filters and the language.
    expect(headingOf(html)!.replace(/&amp;/g, '&')).toContain('href="/ar/products?creator_category=kok&lang=ar"');
  });

  it('closest matches: suggestions link to their own search, filters kept', async () => {
    state.total = 61;
    state.meta = { mode: 'relaxed', suggestions: ['svart mugg'] };
    const html = await renderPage({ search: 'svart mugg xyz', sort: 'price_asc' });
    expect(headingOf(html)!.replace(/&amp;/g, '&')).toContain('href="/products?search=svart+mugg&sort=price_asc"');
  });

  it('nothing found: the heading without a count and the helpful empty state', async () => {
    state.rows = [];
    state.total = 0;
    state.meta = { mode: 'relaxed', suggestions: ['mugg'] };
    const html = await renderPage({ search: 'xyzq' });
    expect(h1s(html)).toEqual(['Search results for “xyzq”']);
    expect(headingOf(html)).not.toContain('data-search-count');
    expect(textOf(headingOf(html)!)).toContain('Did you mean mugg?');
    const zero = html.match(/<div[^>]*data-search-zero[\s\S]*$/)![0];
    expect(textOf(zero)).toContain('No results for “xyzq”');
    expect(textOf(zero)).toContain('Check the spelling.');
    expect(zero).toContain('href="/products"');
    expect(html).not.toContain('common.noProducts');
  });

  it('a published catalog template keeps its own page (no heading from the route)', async () => {
    state.template = { snapshot: { sections: [{ id: 's1', type: 'product-listing', settings: {}, content: {} }] } };
    const html = await renderPage({ search: 'mugg' });
    expect(html).not.toContain('data-search-heading');
    expect(html).toContain('data-testid="sections"');
  });
});
