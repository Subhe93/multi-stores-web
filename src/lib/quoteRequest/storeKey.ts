'use client';

// Key of the request basket on a page that has no store payload at hand (the
// product blocks get no store context): the store id the storefront
// providers already hold, else the slug. It is the same id the basket page
// and the phase 6 bar key the basket with.
//
// This is the ONE place of the app that reads the cart context, and it reads
// a single value of it: the store id. Nothing of the cart is read or
// written, and `useCart.ts` is not edited.

import { useCart } from '@/hooks/useCart';

export function useQuoteStoreKey(storeSlug: string): string {
  const { storeId } = useCart();
  return storeId || storeSlug;
}
