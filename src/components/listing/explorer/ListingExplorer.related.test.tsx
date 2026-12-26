import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/messages/en.json';
import type { ExplorerInit } from '@/lib/listingFilters/explorer';
import { resolveListingSettings } from '@/lib/listingFilters/settings';
import { parseFilterState } from '@/lib/listingFilters/query';
import { toSearchMeta } from '@/lib/searchMeta';

// Smart search stage 2 in the filtered listing: the "Related products"
// divider before the first related product (`search_meta.near_ids`), over
// the server page and the pages appended by "load more".

const getProductsPage = vi.fn();
vi.mock('@/lib/api', () => ({
  storefront: { getProductsPage: (...a: unknown[]) => getProductsPage(...a) },
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => ({ key: 'eu' }) }));
vi.mock('next-intl', () => ({
  useTranslations: (ns?: string) => {
    const t = (k: string) => (ns ? `${ns}.${k}` : k);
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
    state: parseFilterState({ search: 'umbrella' }),
    products: [1, 2, 3, 4].map(row),
    total: 4,
    hasMore: false,
    facets: null,
    card: false,
    ...over,
  };
}

const grid = () => document.querySelector('.lx-grid')!;
const divider = () => document.querySelector('[data-related-divider]');
/** The grid as a list: product ids, with the divider where it stands. */
const order = () =>
  Array.from(grid().children).map((el) => (el.hasAttribute('data-related-divider') ? '|' : (el.querySelector('a') ?? el).getAttribute('href')!.replace('/products/product-', 'p')));

beforeEach(() => {
  getProductsPage.mockReset();
  window.history.replaceState(null, '', '/products?search=umbrella');
});

describe('ListingExplorer related products', () => {
  it('no related keys: the grid of before (cards only), whatever the block', () => {
    const plain = render(<ListingExplorer init={init()} />);
    const html = plain.container.innerHTML;
    expect(divider()).toBeNull();
    expect(grid().children).toHaveLength(4);
    plain.unmount();
    // `semantic` without related ids on the page changes nothing either.
    const semantic = render(<ListingExplorer init={init({ searchMeta: toSearchMeta({ mode: 'exact', semantic: true }) })} />);
    expect(divider()).toBeNull();
    const exact = semantic.container.innerHTML;
    semantic.unmount();
    const before = render(<ListingExplorer init={init({ searchMeta: { mode: 'exact' } })} />);
    expect(before.container.innerHTML).toBe(exact);
    expect(exact).toBe(html);
  });

  it('the divider stands before the first related product of the server page', () => {
    render(<ListingExplorer init={init({ searchMeta: toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['p3', 'p4'] }) })} />);
    expect(order()).toEqual(['p1', 'p2', '|', 'p3', 'p4']);
    expect(divider()!.textContent).toBe(en.smartSearch.relatedHeading + en.smartSearch.relatedHint);
    expect(document.querySelectorAll('[data-related-divider]')).toHaveLength(1);
  });

  it('related products only: the notice says so and the grid has no divider on top', () => {
    render(
      <ListingExplorer
        init={init({ searchHeading: true, searchMeta: toSearchMeta({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['p1', 'p2', 'p3', 'p4'] }) })}
      />,
    );
    expect(document.querySelector('[data-search-near-only]')!.textContent).toBe('No product contains umbrella. Showing related products.');
    expect(divider()).toBeNull();
    expect(grid().children).toHaveLength(4);
  });

  it('without the results heading the line carries the notice', () => {
    render(<ListingExplorer init={init({ searchMeta: toSearchMeta({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['p1'] }) })} />);
    expect(document.querySelector('p[data-search-near-only]')!.textContent).toBe('No product contains umbrella. Showing related products.');
  });

  it('"load more": related products of the next page get the divider, once', async () => {
    getProductsPage
      .mockResolvedValueOnce({
        items: [5, 6, 7].map(row),
        total: 9,
        page: 2,
        limit: 24,
        has_more: true,
        legacy: false,
        facets: null,
        search_meta: toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['p6', 'p7'] }),
      })
      .mockResolvedValueOnce({
        items: [8, 9].map(row),
        total: 9,
        page: 3,
        limit: 24,
        has_more: false,
        legacy: false,
        facets: null,
        search_meta: toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['p8', 'p9'] }),
      });
    // Page 1 holds matching products only.
    render(<ListingExplorer init={init({ total: 9, hasMore: true, searchMeta: toSearchMeta({ mode: 'exact', semantic: true }) })} />);
    expect(divider()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /loadMore/ }));
    await waitFor(() => expect(order()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', '|', 'p6', 'p7']));
    fireEvent.click(screen.getByRole('button', { name: /loadMore/ }));
    await waitFor(() => expect(order()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', '|', 'p6', 'p7', 'p8', 'p9']));
  });

  it('a new search drops the divider of the old answer', async () => {
    getProductsPage.mockResolvedValue({ items: [1].map(row), total: 1, page: 1, limit: 24, has_more: false, legacy: false, facets: null, search_meta: { mode: 'exact' } });
    render(<ListingExplorer init={init({ searchMeta: toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['p3', 'p4'] }) })} />);
    expect(divider()).not.toBeNull();
    const field = screen.getAllByRole('searchbox')[0]!;
    fireEvent.change(field, { target: { value: 'mug' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(divider()).toBeNull(), { timeout: 3000 });
  });
});
