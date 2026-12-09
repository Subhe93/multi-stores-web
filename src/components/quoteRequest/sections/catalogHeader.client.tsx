'use client';

// One client module for the two islands of the catalog header, so they share
// one chunk group. Kept apart from the product blocks' module on purpose:
// the header is on every page of a catalog store, the grid is not.

export { CatalogHeaderSearch } from './CatalogHeaderSearch.client';
export { CatalogBasketButton } from './CatalogBasketButton.client';
