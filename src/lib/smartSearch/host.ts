// Smart search: the link between the search panel of the header (the
// "host") and other parts of a page that want to open it (the results
// heading's "change search" button).
//
// A host marks its server markup with `data-smart-search-host`, so its
// presence is known before any island hydrates, and listens for the open
// event on the window. A page without a host keeps its own search field.

export const SEARCH_HOST_ATTR = 'data-smart-search-host';
export const SEARCH_OPEN_EVENT = 'store-search:open';

export interface SearchOpenDetail {
  /** Text to start the panel with. */
  query?: string;
  /** Set by the host that opened: later hosts leave the event alone. */
  handled?: boolean;
}

/** True when the page holds a search panel host. Browser only. */
export function hasSearchHost(): boolean {
  return typeof document !== 'undefined' && document.querySelector(`[${SEARCH_HOST_ATTR}]`) !== null;
}

/** Asks the header to open its search panel. Returns false when no host took it. */
export function openSearchPanel(query?: string): boolean {
  if (typeof window === 'undefined') return false;
  const detail: SearchOpenDetail = { query };
  window.dispatchEvent(new CustomEvent<SearchOpenDetail>(SEARCH_OPEN_EVENT, { detail }));
  return detail.handled === true;
}

/** Subscribes a host; `open` returns false when this host is not the visible one. */
export function onSearchOpen(open: (query?: string) => boolean): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<SearchOpenDetail>).detail;
    if (!detail || detail.handled) return;
    if (open(detail.query)) detail.handled = true;
  };
  window.addEventListener(SEARCH_OPEN_EVENT, listener);
  return () => window.removeEventListener(SEARCH_OPEN_EVENT, listener);
}

// ── The search term of a listing that changes without a navigation ──────
// The filtered listing rewrites the URL itself (pushState); it tells the
// rest of the page (the page banner, the header field) which term it shows.

export const SEARCH_TERM_EVENT = 'store-search:term';

export function announceSearchTerm(term: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string>(SEARCH_TERM_EVENT, { detail: term }));
}

export function onSearchTerm(listener: (term: string) => void): () => void {
  const handler = (event: Event) => {
    const term = (event as CustomEvent<string>).detail;
    listener(typeof term === 'string' ? term : '');
  };
  window.addEventListener(SEARCH_TERM_EVENT, handler);
  return () => window.removeEventListener(SEARCH_TERM_EVENT, handler);
}
