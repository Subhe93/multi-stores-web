'use client';

// One client module for the catalog product blocks, so they share one chunk
// group (and one copy of the band maths, the basket store and the styles).

export { CatalogGrid } from './CatalogGrid.client';
export { CatalogTierTable } from './CatalogTierTable.client';
export { CatalogFacts } from './CatalogFacts.client';
export { CatalogVersions } from './CatalogVersions.client';
