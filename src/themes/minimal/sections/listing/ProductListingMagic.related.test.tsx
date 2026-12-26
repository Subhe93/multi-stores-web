import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ListingContext, ListingProduct } from '../../../types';

// product-listing section (the published catalog template) with related
// products of smart search: the divider stands in the grid before the first
// related product, and the grid is the one of before without related ids.

vi.mock('next-intl', () => {
  const translator = (ns?: string) => {
    const t = (k: string, values?: Record<string, unknown>) => {
      const key = ns ? `${ns}.${k}` : k;
      return values ? `${key}[${Object.entries(values).map(([n, v]) => `${n}=${v}`).join(',')}]` : key;
    };
    // The related texts are read raw (their `{query}` slot is filled by markup).
    t.raw = (k: string) => (ns ? `${ns}.${k}` : k);
    return t;
  };
  return { useTranslations: translator };
});

import { productListingMagicSection, PRODUCT_LISTING_DEFAULT_SETTINGS } from './ProductListingMagic';

const ProductListingMagic = productListingMagicSection.Component;

const card = (i: number): ListingProduct => ({
  id: `p${i}`,
  base_price: 10 + i,
  translations: [{ locale: 'sv', title: `Produkt ${i}`, slug: `p-${i}` }],
  images: [],
});

const PAGINATION = { total: 4, pageSize: 60, hasMore: false, request: { locale: 'sv', search: 'mugg' } };

function listing(searchMeta?: ListingContext['searchMeta']): ListingContext {
  return {
    kind: 'catalog',
    products: [1, 2, 3, 4].map(card),
    collections: [],
    query: { search: 'mugg' },
    hero: { enabled: true, show_count: true },
    basePath: '/products',
    isFiltered: true,
    pagination: PAGINATION,
    ...(searchMeta ? { searchMeta } : {}),
  };
}

const html = (l: ListingContext) =>
  renderToStaticMarkup(
    <ProductListingMagic
      settings={{ ...PRODUCT_LISTING_DEFAULT_SETTINGS }}
      content={{}}
      locale="sv"
      primaryLocale="sv"
      storeSlug="namez-se"
      currency="SEK"
      listing={l}
    />,
  );

const DIVIDER = 'data-related-divider=""';

describe('product-listing section with related products', () => {
  it('puts one divider before the first related product, after every matching one', () => {
    const out = html(listing({ mode: 'exact', semantic: true, near_ids: ['p3', 'p4'] }));
    expect(out.split(DIVIDER)).toHaveLength(2);
    const at = out.indexOf(DIVIDER);
    expect(at).toBeGreaterThan(out.indexOf('Produkt 2'));
    expect(at).toBeLessThan(out.indexOf('Produkt 3'));
    expect(out).toContain('smartSearch.relatedHeading');
    expect(out).toContain('smartSearch.relatedHint');
  });

  it('renders the grid of before when the answer has no related product on the page', () => {
    const plain = html(listing({ mode: 'exact' }));
    expect(plain).not.toContain(DIVIDER);
    // `semantic` alone (the related ones are on another page, or hidden) changes nothing.
    expect(html(listing({ mode: 'exact', semantic: true }))).toBe(plain);
  });

  it('a list of related products only has the notice above it and no divider', () => {
    const out = html(listing({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['p1', 'p2', 'p3', 'p4'] }));
    expect(out).not.toContain(DIVIDER);
    expect(out).toContain('smartSearch.nearOnly');
  });
});
