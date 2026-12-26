import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/messages/en.json';
import type { ExplorerInit } from '@/lib/listingFilters/explorer';
import { resolveListingSettings } from '@/lib/listingFilters/settings';
import { parseFilterState } from '@/lib/listingFilters/query';
import { SEARCH_HOST_ATTR, onSearchOpen, onSearchTerm } from '@/lib/smartSearch/host';

// The filtered listing of a store with the smart search app: a search gets
// the results heading (term, live count, correction), the header's search
// field is the one search field, and the empty state helps. Without the
// flag the listing is the listing of before.

const getProductsPage = vi.fn();
vi.mock('@/lib/api', () => ({
  storefront: { getProductsPage: (...a: unknown[]) => getProductsPage(...a) },
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => ({ key: 'eu' }) }));
vi.mock('next-intl', () => ({
  useTranslations: (ns?: string) => {
    const t = (k: string, values?: Record<string, unknown>) => `${ns ? `${ns}.${k}` : k}${values && 'count' in values ? `:${values.count}` : ''}`;
    t.raw = (k: string) => `${ns ? `${ns}.` : ''}${k}`.split('.').reduce<unknown>((o, part) => (o as Record<string, unknown> | undefined)?.[part], en);
    return t;
  },
}));

import { ListingExplorer } from './ListingExplorer.client';

const row = (i: number) => ({
  id: `p${i}`,
  base_price: 10 * i,
  translations: [{ locale: 'en', title: `Product ${i}`, slug: `product-${i}` }],
  images: [{ url: `/u/${i}.jpg` }],
});

function init(over: Partial<ExplorerInit> = {}): ExplorerInit {
  return {
    storeSlug: 'shop',
    locale: 'en',
    lp: '',
    fallbackLocale: 'en',
    basePath: '/products',
    kind: 'catalog',
    currency: 'SEK',
    settings: resolveListingSettings({})!,
    state: parseFilterState({ search: 'mgug' }),
    products: [1, 2].map(row),
    total: 2,
    hasMore: false,
    facets: null,
    card: false,
    ...over,
  };
}
const page = (ids: number[], extra: Record<string, unknown> = {}) => ({
  items: ids.map(row),
  total: ids.length,
  page: 1,
  limit: 24,
  has_more: false,
  legacy: false,
  facets: null,
  ...extra,
});

const heading = () => document.querySelector('[data-search-heading]');
const title = () => heading()?.querySelector('h1')?.textContent;
let host: HTMLElement | null = null;
/** A header with a search panel host, as its server markup marks it. */
function withHost() {
  host = document.createElement('form');
  host.setAttribute(SEARCH_HOST_ATTR, '');
  document.body.appendChild(host);
}

beforeEach(() => {
  getProductsPage.mockReset();
  window.history.replaceState(null, '', '/products?search=mgug');
});
afterEach(() => {
  host?.remove();
  host = null;
});

describe('ListingExplorer without the results heading', () => {
  it('a search keeps the listing of before: its search fields, counts and the thin line, no heading', () => {
    withHost();
    render(<ListingExplorer init={init({ searchMeta: { mode: 'corrected', corrected: 'mugg' } })} />);
    expect(heading()).toBeNull();
    expect(screen.getAllByRole('searchbox').length).toBeGreaterThan(0);
    expect(document.querySelector('p.lx-search-meta[data-search-meta="corrected"]')).not.toBeNull();
    expect(document.querySelectorAll('p.lx-count').length).toBe(2);
  });
});

describe('ListingExplorer results heading (smart search app)', () => {
  it('names the term and the count; the correction is in the heading, the thin line and the own search fields are gone', () => {
    withHost();
    render(<ListingExplorer init={init({ searchHeading: true, searchMeta: { mode: 'corrected', corrected: 'mugg' } })} />);
    expect(title()).toBe('Search results for “mugg”');
    expect(heading()!.querySelector('[data-search-count]')!.textContent).toBe('listing.results:2');
    expect(heading()!.querySelector('[data-search-meta="corrected"]')!.textContent).toBe('You searched for mgug. Showing results for mugg');
    expect(document.querySelectorAll('[data-search-meta]').length).toBe(1);
    expect(screen.queryAllByRole('searchbox')).toEqual([]);
    expect(document.querySelectorAll('p.lx-count').length).toBe(0);
    expect(document.querySelectorAll('h1').length).toBe(1);
  });

  it('"change search" opens the header panel on the term', () => {
    withHost();
    const opened = vi.fn(() => true);
    const off = onSearchOpen(opened);
    render(<ListingExplorer init={init({ searchHeading: true })} />);
    fireEvent.click(heading()!.querySelector('[data-search-change]')!);
    expect(opened).toHaveBeenCalledWith('mgug');
    off();
  });

  it('a header without search: the listing keeps its own field, no "change search"', () => {
    render(<ListingExplorer init={init({ searchHeading: true })} />);
    expect(title()).toBe('Search results for “mgug”');
    expect(screen.getAllByRole('searchbox').length).toBeGreaterThan(0);
    expect(heading()!.querySelector('[data-search-change]')).toBeNull();
  });

  it('clearing the search ends the heading, tells the page banner, and the listing is the plain one again', async () => {
    withHost();
    const terms: string[] = [];
    const off = onSearchTerm((term) => terms.push(term));
    getProductsPage.mockResolvedValue(page([1, 2, 3]));
    render(<ListingExplorer init={init({ searchHeading: true })} />);
    expect(terms).toEqual(['mgug']);
    fireEvent.click(screen.getByRole('button', { name: 'listing.clearSearch' }));
    await waitFor(() => expect(heading()).toBeNull());
    expect(terms).toEqual(['mgug', '']);
    expect(window.location.search).not.toContain('search=');
    await waitFor(() => expect(getProductsPage).toHaveBeenCalledTimes(1));
    expect(screen.getAllByRole('searchbox').length).toBeGreaterThan(0);
    off();
  });

  it('a picked suggestion searches for it; the heading follows the new term and answer', async () => {
    withHost();
    getProductsPage.mockResolvedValue(page([3]));
    render(<ListingExplorer init={init({ searchHeading: true, searchMeta: { mode: 'relaxed', suggestions: ['mugg'] } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'mugg' }));
    await waitFor(() => expect(title()).toBe('Search results for “mugg”'));
    await waitFor(() => expect(heading()!.querySelector('[data-search-count]')?.textContent).toBe('listing.results:1'));
    expect(heading()!.querySelector('[data-search-meta]')).toBeNull();
  });

  it('nothing found: no count, the helpful empty state with a way to the whole catalogue', () => {
    withHost();
    render(<ListingExplorer init={init({ searchHeading: true, products: [], total: 0, searchMeta: { mode: 'relaxed', suggestions: ['mugg'] } })} />);
    expect(heading()!.querySelector('[data-search-count]')).toBeNull();
    expect(heading()!.querySelector('[data-search-meta]')!.textContent).toBe('Did you mean mugg?');
    const zero = document.querySelector('[data-search-zero]')!;
    expect(zero.querySelector('h2')!.textContent).toBe('No results for “mgug”');
    expect(zero.textContent).toContain('Check the spelling.');
    expect(zero.querySelector('a')!.getAttribute('href')).toBe('/products');
    expect(document.querySelector('.lx-empty')).toBeNull();
  });

  it('a listing without a search has no heading (the page banner stays)', () => {
    window.history.replaceState(null, '', '/products');
    const terms: string[] = [];
    const off = onSearchTerm((term) => terms.push(term));
    render(<ListingExplorer init={init({ searchHeading: true, state: parseFilterState({}) })} />);
    expect(heading()).toBeNull();
    expect(terms).toEqual(['']);
    expect(screen.getAllByRole('searchbox').length).toBeGreaterThan(0);
    off();
  });
});

describe('ListingExplorer and a navigation to another search of the same listing', () => {
  it('follows the new server page: term, products and count change, without a request', () => {
    withHost();
    const first = init({ searchHeading: true });
    const { rerender } = render(<ListingExplorer init={first} />);
    expect(heading()!.querySelector('[data-search-term]')!.textContent).toBe('“mgug”');
    // The header search navigated: the router keeps the listing mounted and hands it the new page.
    window.history.pushState(null, '', '/products?search=penna');
    rerender(<ListingExplorer init={init({ searchHeading: true, state: parseFilterState({ search: 'penna' }), products: [3, 4, 5].map(row), total: 3 })} />);
    expect(heading()!.querySelector('[data-search-term]')!.textContent).toBe('“penna”');
    expect(screen.getByText('Product 5')).toBeTruthy();
    expect(screen.queryByText('Product 1')).toBeNull();
    expect(heading()!.querySelector('[data-search-count]')!.textContent).toContain('3');
    expect(getProductsPage).not.toHaveBeenCalled();
  });

  it('a new page for the same state (a re-render, a refresh) changes nothing', () => {
    withHost();
    const { rerender } = render(<ListingExplorer init={init({ searchHeading: true })} />);
    rerender(<ListingExplorer init={init({ searchHeading: true })} />);
    expect(heading()!.querySelector('[data-search-term]')!.textContent).toBe('“mgug”');
    expect(getProductsPage).not.toHaveBeenCalled();
  });

  it('nothing found and no filter set: the toolbar (sort, density) leaves the stage to the zero state', () => {
    withHost();
    render(<ListingExplorer init={init({ searchHeading: true, products: [], total: 0 })} />);
    expect(document.querySelector('[data-search-zero]')).not.toBeNull();
    expect(document.querySelector('.lx-toolbar')).toBeNull();
  });

  it('without the heading an empty search keeps its toolbar (the listing of before)', () => {
    render(<ListingExplorer init={init({ products: [], total: 0 })} />);
    expect(document.querySelector('.lx-toolbar')).not.toBeNull();
  });
});
