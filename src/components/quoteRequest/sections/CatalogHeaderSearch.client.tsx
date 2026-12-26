'use client';

// Search of the catalog header (store app `catalog_quote`). A plain GET form
// to the product listing, so it works without JavaScript. With JavaScript,
// and only for a store with the supplier app, a text that reads as a model
// or article code is asked from `/go/<code>` first; that page falls back to
// the same listing search when the code names no product.
//
// Two modes of the one component: `field` is the inline field of wide
// screens, `toggle` is the phone button that opens the field as a full-width
// row under the bar (before hydration it is a plain link to the listing).

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { useStoreApp } from '@/hooks/useStoreApps';
import type { QuoteLabels } from '@/lib/quoteRequest/text';
import { looksLikeArticleCode } from '@/lib/supplierGo/code';
import type { SearchShortcut } from '@/lib/smartSearch/options';
import { CatalogSmartSearchLazy } from './lazyCatalogSmartSearch';

/** Longest search text sent on. */
const SEARCH_MAX = 100;

export interface CatalogHeaderSearchProps {
  mode: 'field' | 'toggle';
  /** The product listing of the store (`/products`, with the locale prefix). */
  action: string;
  /** Base of the code page (`/go`, with the locale prefix). */
  goBase: string;
  labels: QuoteLabels['header'];
  fg: string;
  bg: string;
  borderColor: string;
  /**
   * Store app `smart_search` only (absent otherwise): what the instant
   * search panel needs beside the props above.
   */
  smart?: CatalogSmartSearch;
}

export interface CatalogSmartSearch {
  storeSlug: string;
  locale: string;
  /** Locale prefix of store links ('' or '/ar'). */
  lp: string;
  dir: 'ltr' | 'rtl';
  /** Top-level entries of the header menu. */
  shortcuts: SearchShortcut[];
  /** Shortest text that asks for suggestions (app setting). */
  minChars?: number;
  accent: string;
  onAccent: string;
}

/** Where a submitted text goes: the code page for a code (supplier store only), else the listing search. */
export function searchTarget(text: string, opts: { action: string; goBase: string; codes: boolean }): string {
  const query = text.trim().slice(0, SEARCH_MAX);
  if (!query) return opts.action;
  if (opts.codes && looksLikeArticleCode(query)) return `${opts.goBase}/${encodeURIComponent(query)}?from=search`;
  return `${opts.action}?search=${encodeURIComponent(query)}`;
}

const noopSubscribe = () => () => undefined;
/** False on the server and during hydration, true afterwards. */
const useHydrated = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

export function CatalogHeaderSearch(props: CatalogHeaderSearchProps) {
  const app = useStoreApp('catalog_quote');
  const smart = useStoreApp('smart_search');
  if (!app) return null;
  // Store app `smart_search`: the same field and button open the instant search panel.
  if (smart && props.smart) return <CatalogSmartSearchLazy {...props} smart={props.smart} />;
  return props.mode === 'toggle' ? <SearchToggle {...props} /> : <SearchForm {...props} className="hidden md:flex w-full max-w-xs" />;
}

function SearchForm({
  action,
  goBase,
  labels,
  borderColor,
  className,
  autoFocus,
  onDone,
}: CatalogHeaderSearchProps & { className: string; autoFocus?: boolean; onDone?: () => void }) {
  const id = useId();
  const router = useRouter();
  const codes = Boolean(useStoreApp('supplier_sync'));
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.current?.value ?? '';
    onDone?.();
    router.push(searchTarget(text, { action, goBase, codes }));
  }

  return (
    <form
      role="search"
      method="get"
      action={action}
      onSubmit={onSubmit}
      data-catalog-search=""
      className={`${className} items-center h-11 rounded-md border`}
      style={{ borderColor }}
    >
      <label htmlFor={id} className="sr-only">
        {labels.searchLabel}
      </label>
      <input
        ref={input}
        id={id}
        type="search"
        name="search"
        maxLength={SEARCH_MAX}
        placeholder={labels.searchPlaceholder}
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        // 16 px on phones: a smaller field makes iOS zoom the page on focus.
        className="min-w-0 flex-1 h-full bg-transparent ps-3 text-base md:text-sm"
      />
      <button
        type="submit"
        aria-label={labels.search}
        className="size-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition"
      >
        <Search className="size-5" aria-hidden="true" />
      </button>
    </form>
  );
}

export function SearchToggle(props: CatalogHeaderSearchProps) {
  const { action, labels, bg, borderColor } = props;
  const panelId = useId();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  // Escape closes the row and gives the focus back to the button.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const buttonClass = 'md:hidden size-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition';

  if (!hydrated) {
    // Without JavaScript the button is a link to the listing, which has its own search.
    return (
      <a href={action} aria-label={labels.search} className={buttonClass} data-catalog-search-toggle="">
        <Search className="size-5" aria-hidden="true" />
      </a>
    );
  }

  return (
    <>
      <button
        ref={toggle}
        type="button"
        aria-label={open ? labels.closeSearch : labels.openSearch}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
        className={buttonClass}
        data-catalog-search-toggle=""
      >
        {open ? <X className="size-5" aria-hidden="true" /> : <Search className="size-5" aria-hidden="true" />}
      </button>
      {/* A full-width row under the bar: positioned against the header. */}
      <div
        id={panelId}
        hidden={!open}
        className="md:hidden absolute inset-x-0 top-full z-40 border-b px-4 py-2 shadow-md"
        style={{ backgroundColor: bg, borderColor }}
      >
        {open ? <SearchForm {...props} className="flex w-full" autoFocus onDone={() => setOpen(false)} /> : null}
      </div>
    </>
  );
}
