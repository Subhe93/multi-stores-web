import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/messages/en.json';
import type { ExplorerInit } from '@/lib/listingFilters/explorer';
import { resolveListingSettings } from '@/lib/listingFilters/settings';
import { parseFilterState } from '@/lib/listingFilters/query';

// Smart search line inside the filtered listing: server page, browser
// requests, a suggestion picked in the page.

const getProductsPage = vi.fn();
vi.mock('@/lib/api', () => ({
  storefront: { getProductsPage: (...a: unknown[]) => getProductsPage(...a) },
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => ({ key: 'eu' }) }));
vi.mock('next-intl', () => ({
  useTranslations: (ns?: string) => {
    const t = (k: string) => (ns ? `${ns}.${k}` : k);
    // Only the smart search line reads raw texts.
    t.raw = (k: string) => (en as unknown as Record<string, Record<string, string>>)[ns ?? '']?.[k];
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

const line = () => document.querySelector('[data-search-meta]');

beforeEach(() => {
  getProductsPage.mockReset();
  window.history.replaceState(null, '', '/products?search=mgug');
});

describe('ListingExplorer smart search line', () => {
  it('no block: no line (the listing of before)', () => {
    render(<ListingExplorer init={init()} />);
    expect(line()).toBeNull();
  });

  it('shows the line of the server page', () => {
    render(<ListingExplorer init={init({ searchMeta: { mode: 'corrected', corrected: 'mugg' } })} />);
    expect(line()!.textContent).toBe('Showing results for mugg');
  });

  it('a picked suggestion searches for it; the line follows the new answer', async () => {
    getProductsPage.mockResolvedValue(page([3]));
    render(<ListingExplorer init={init({ searchMeta: { mode: 'relaxed', suggestions: ['mugg'] } })} />);
    expect(line()!.textContent).toBe('No product matches all of your words. Showing the closest matches. Did you mean mugg?');
    fireEvent.click(screen.getByRole('button', { name: 'mugg' }));
    await waitFor(() => expect(getProductsPage).toHaveBeenCalledTimes(1));
    expect(getProductsPage.mock.calls[0]![1]).toMatchObject({ search: 'mugg', page: 1 });
    expect(window.location.search).toContain('search=mugg');
    // The new answer has no block: the old line is gone.
    await waitFor(() => expect(line()).toBeNull());
  });

  it('a browser request brings its own block', async () => {
    getProductsPage.mockResolvedValue(page([1], { search_meta: { mode: 'corrected', corrected: 'troja' } }));
    render(<ListingExplorer init={init()} />);
    const field = screen.getAllByRole('searchbox')[0]!;
    fireEvent.change(field, { target: { value: 'trjoa' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(line()?.textContent).toBe('Showing results for troja'), { timeout: 3000 });
  });

  it('empty listing: the suggestion stays above the empty state', () => {
    render(<ListingExplorer init={init({ products: [], total: 0, searchMeta: { mode: 'relaxed', suggestions: ['mugg'] } })} />);
    expect(line()!.textContent).toBe('Did you mean mugg?');
  });
});
