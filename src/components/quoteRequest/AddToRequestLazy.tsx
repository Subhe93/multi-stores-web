'use client';

// Lazy boundary of the "add to request" bar (store app `catalog_quote`).
// The product route is shared by every store, so the bar must not travel in
// the JavaScript of a product page: this file holds a dynamic import only.
// The bar, the basket store and the quantity field form their own chunk,
// which is requested only when the slot renders, i.e. for a store with the
// app. The bar is still part of the server markup of such a store.

import dynamic from 'next/dynamic';

export const AddToRequestLazy = dynamic(() => import('./AddToRequestBar').then((m) => m.AddToRequestBar));
