'use client';

// Smart search (store app `smart_search`): the small client parts of a
// results page.
//   - `ChangeSearchButton`: opens the header's search panel on the term;
//   - `OwnSearchField`: the listing's own search field, kept only on a
//     page whose header has no search (one field per page);
//   - `SearchBannerGate`: the generic page banner, away while the filtered
//     listing shows a search (it changes the term without a navigation).
//
// Rendered only for a store with the app on.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { HEADING_ACTION_CLASS, HEADING_ACTION_STYLE } from './SearchResultsHeading';
import { hasSearchHost, onSearchTerm, openSearchPanel } from '@/lib/smartSearch/host';

const subscribeNone = () => () => undefined;

/**
 * True when the header holds a search panel host. The server (and the
 * hydration pass) assume one: a store with the app on almost always has it,
 * and the host marks its server markup, so the answer is known before any
 * island hydrates.
 */
export function useHasSearchHost(): boolean {
  return useSyncExternalStore(subscribeNone, hasSearchHost, () => true);
}

export function ChangeSearchButton({ term, label }: { term: string; label: string }) {
  const host = useHasSearchHost();
  if (!host) return null;
  return (
    <button
      type="button"
      onClick={() => openSearchPanel(term)}
      className={HEADING_ACTION_CLASS}
      style={HEADING_ACTION_STYLE}
      data-search-change=""
    >
      <Pencil className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}

/** The listing's own search field: only where the header offers no search. */
export function OwnSearchField({ children }: { children: ReactNode }) {
  return useHasSearchHost() ? null : <>{children}</>;
}

/**
 * Hides its children (the page banner) while a search is shown. `searching`
 * is the state of the server-rendered URL; the filtered listing reports
 * later changes of its term.
 */
export function SearchBannerGate({ searching, children }: { searching: boolean; children: ReactNode }) {
  // What the listing reported since this page was rendered (a navigation
  // renders the page again, and its own `searching` counts once more).
  const [reported, setReported] = useState<{ under: boolean; active: boolean } | null>(null);
  useEffect(() => onSearchTerm((term) => setReported({ under: searching, active: term !== '' })), [searching]);
  const active = reported && reported.under === searching ? reported.active : searching;
  return active ? null : <>{children}</>;
}
