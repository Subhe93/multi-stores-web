'use client';

// Lazy boundary of the catalog header's smart search (store app
// `smart_search`): requested only by a page that renders it. Default
// `ssr: true`: the field and the phone button are server markup.

import dynamic from 'next/dynamic';

export const CatalogSmartSearchLazy = dynamic(() => import('./CatalogSmartSearch.client').then((m) => m.CatalogSmartSearch));
