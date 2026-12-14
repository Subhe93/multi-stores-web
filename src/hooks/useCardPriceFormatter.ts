'use client';

// M185 D7 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 6.2): one price format
// for product cards outside the product grids (the blog's inline product
// card), so it prints exactly what the store's product cards print next to
// it: the classic card formats in 'en' ("SEK 299.00"), the enhanced card
// (store card settings) in the page locale ("299,00 kr"). Tax display
// (b2b net view) as both cards. An invalid currency code never throws.

import { useCallback } from 'react';
import { useLocale } from 'next-intl';
import { useProductCardSettings } from '@/hooks/useProductCard';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { formatPrice } from '@/lib/format';

/** Formats a price exactly like the store's product cards (StoreProductCard): classic card 'en', enhanced card page locale. */
export function useCardPriceFormatter(): (amount: number, currency: string, taxRateBp?: number | null) => string {
  const settings = useProductCardSettings();
  const locale = useLocale();
  const display = useDisplayPrice();
  const enhanced = Boolean(settings);
  return useCallback(
    (amount: number, currency: string, taxRateBp?: number | null) => {
      try {
        const value = display(amount, taxRateBp, currency).amount;
        return enhanced ? formatPrice(value, currency, locale) : new Intl.NumberFormat('en', { style: 'currency', currency }).format(value);
      } catch {
        return `${amount.toFixed(2)} ${currency}`;
      }
    },
    [display, enhanced, locale],
  );
}
