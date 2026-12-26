'use client';

// Lazy boundary of the smart search panel (store app `smart_search`). The
// hosts in the header are small; the panel itself (markup, icons, price and
// image code) is a chunk of its own, never requested by a store without the
// app. `ssr: false`: the panel only exists after an interaction.

import dynamic from 'next/dynamic';

const load = () => import('./SearchPanel.client');

export const SearchDropdownLazy = dynamic(() => load().then((m) => m.SearchDropdown), { ssr: false });
export const SearchSheetLazy = dynamic(() => load().then((m) => m.SearchSheet), { ssr: false });

/**
 * Fetches the panel chunk ahead of the first opening (when the page is idle,
 * or as the pointer goes down on the search control), so the panel and its
 * field are there with the press instead of a network round trip later.
 */
export function preloadSearchPanel(): void {
  void load().catch(() => undefined);
}

/** Preloads the panel once the browser is idle. Returns the cancel function. */
export function preloadSearchPanelWhenIdle(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(preloadSearchPanel, { timeout: 4000 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = setTimeout(preloadSearchPanel, 2500);
  return () => clearTimeout(timer);
}
