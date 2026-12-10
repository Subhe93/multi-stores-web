import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: () => (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k),
}));

import { COLLAPSED_VALUES, GroupBody, letterSizeRank, sortSizeOptions, type GroupContext } from './FilterControls';
import type { ListingFacets } from '@/lib/listingFilters/types';

const opt = (label: string) => ({ value: label.toLowerCase(), label, count: 1 });

describe('letterSizeRank', () => {
  it('orders letter sizes and rejects other labels', () => {
    const ranks = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'].map(letterSizeRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a! - b!));
    expect(letterSizeRank('2XL')).toBe(letterSizeRank('XXL'));
    expect(letterSizeRank('s/m')).toBe(letterSizeRank('S'));
    for (const other of ['ONE SIZE', '38', '16 GB', 'XM', 'LITRES', '']) expect(letterSizeRank(other)).toBeNull();
  });
});

describe('sortSizeOptions (X6)', () => {
  it('letter sizes first, then one size, other sizes in facet order, measures last', () => {
    const input = ['16 GB', '0,5 LITRES', 'XL', '38', 'ONE SIZE ADULT', 'S', '30 cm', '4/6', 'M', 'XS', 'L'].map(opt);
    expect(sortSizeOptions(input).map((o) => o.label)).toEqual([
      'XS', 'S', 'M', 'L', 'XL', 'ONE SIZE ADULT', '38', '4/6', '16 GB', '0,5 LITRES', '30 cm',
    ]);
  });
});

describe('sortSizeOptions: bare l/m are not measures', () => {
  it('keeps "3L" and "6-12M" as sizes; a spaced or multi-letter unit is a measure', () => {
    const input = ['30 cm', '3L', '6-12M', '2 l', '5kg', '12 M', '38'].map(opt);
    expect(sortSizeOptions(input).map((o) => o.label)).toEqual(['3L', '6-12M', '38', '30 cm', '2 l', '5kg', '12 M']);
  });
});

function facets(over: Partial<ListingFacets>): ListingFacets {
  return {
    collection: [],
    type: [],
    color: [],
    size: [],
    price: null,
    in_stock: { count: 0 },
    ...over,
  } as unknown as ListingFacets;
}

function ctx(f: ListingFacets, size: string[] = [], color: string[] = []): GroupContext {
  return {
    facets: f,
    state: { collection: [], type: [], color, size, in_stock: false } as unknown as GroupContext['state'],
    onChange: vi.fn(),
    locale: 'sv',
  };
}

describe('colour and size facets collapse at 24 values', () => {
  const many = Array.from({ length: 30 }, (_, i) => opt(`${i + 30}`));

  it('shows 24 sizes and a show-more button, and every value when opened', () => {
    const { container } = render(<GroupBody group="size" ctx={ctx(facets({ size: many }))} />);
    expect(container.querySelectorAll('.lx-size')).toHaveLength(COLLAPSED_VALUES);
    const more = screen.getByRole('button', { name: /showMore/ });
    expect(more.textContent).toBe('showMore:{"count":6}');
    fireEvent.click(more);
    expect(container.querySelectorAll('.lx-size')).toHaveLength(30);
    expect(screen.getByRole('button', { name: 'showLess' })).toBeTruthy();
  });

  it('keeps a selected value visible while collapsed', () => {
    const { container } = render(<GroupBody group="size" ctx={ctx(facets({ size: many }), ['59'])} />);
    expect(container.querySelectorAll('.lx-size')).toHaveLength(COLLAPSED_VALUES + 1);
    // Only the values actually hidden are counted: 30 - 25 = 5.
    expect(screen.getByRole('button', { name: /showMore/ }).textContent).toBe('showMore:{"count":5}');
  });

  it('the toggle points at the list it controls', () => {
    const { container } = render(<GroupBody group="size" ctx={ctx(facets({ size: many }))} />);
    const more = screen.getByRole('button', { name: /showMore/ });
    const id = more.getAttribute('aria-controls');
    expect(id).toBeTruthy();
    expect(container.querySelector('.lx-sizes')?.id).toBe(id);
  });

  it('colours collapse the same way; a short list has no button', () => {
    const colours = Array.from({ length: 26 }, (_, i) => opt(`Colour ${i}`));
    const { container, unmount } = render(<GroupBody group="color" ctx={ctx(facets({ color: colours }))} />);
    expect(container.querySelectorAll('.lx-swatch-opt')).toHaveLength(COLLAPSED_VALUES);
    unmount();
    const few = render(<GroupBody group="color" ctx={ctx(facets({ color: colours.slice(0, 5) }))} />);
    expect(few.container.querySelectorAll('.lx-swatch-opt')).toHaveLength(5);
    expect(few.queryByRole('button')).toBeNull();
  });
});
