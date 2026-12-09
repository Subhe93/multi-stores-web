'use client';

// Lazy boundary of the catalog sections (store app `catalog_quote`).
// The theme registry is shared by every store, so nothing of the sections may
// travel with it: this file holds dynamic imports only. The four product
// blocks resolve to one module (./catalogSections.client), the two islands of
// the catalog header to another (./catalogHeader.client): two chunk groups,
// each requested only by a page that renders one of its parts. Default
// `ssr: true`: they are part of the server markup of such a page.

import dynamic from 'next/dynamic';

export const CatalogGridLazy = dynamic(() => import('./catalogSections.client').then((m) => m.CatalogGrid));
export const CatalogTiersLazy = dynamic(() => import('./catalogSections.client').then((m) => m.CatalogTierTable));
export const CatalogFactsLazy = dynamic(() => import('./catalogSections.client').then((m) => m.CatalogFacts));
export const CatalogVersionsLazy = dynamic(() => import('./catalogSections.client').then((m) => m.CatalogVersions));
export const CatalogHeaderSearchLazy = dynamic(() => import('./catalogHeader.client').then((m) => m.CatalogHeaderSearch));
export const CatalogBasketButtonLazy = dynamic(() => import('./catalogHeader.client').then((m) => m.CatalogBasketButton));
