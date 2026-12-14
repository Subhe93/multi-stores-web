import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useLocale: () => 'sv' }));

import { useCardPriceFormatter } from './useCardPriceFormatter';
import { ProductCardProvider } from './useProductCard';
import { formatPrice } from '@/lib/format';
import type { ProductCardSettings } from '@/lib/productCard/settings';

// M185 D7: the blog product card prints the same price string as the store's
// product cards (classic card: 'en'; enhanced card: page locale).

describe('useCardPriceFormatter', () => {
  it('classic card (no card settings): en currency format', () => {
    const { result } = renderHook(() => useCardPriceFormatter());
    expect(result.current(299, 'SEK')).toBe(new Intl.NumberFormat('en', { style: 'currency', currency: 'SEK' }).format(299));
    expect(result.current(299, 'SEK')).toContain('299.00');
  });

  it('enhanced card (store card settings): page locale, like formatPrice', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ProductCardProvider settings={{} as ProductCardSettings}>{children}</ProductCardProvider>
    );
    const { result } = renderHook(() => useCardPriceFormatter(), { wrapper });
    expect(result.current(299, 'SEK')).toBe(formatPrice(299, 'SEK', 'sv'));
    expect(result.current(299, 'SEK')).toMatch(/299,00\s*kr/);
  });

  it('an invalid currency code never throws', () => {
    const { result } = renderHook(() => useCardPriceFormatter());
    expect(result.current(5, 'NOPE!')).toBe('5.00 NOPE!');
  });
});
