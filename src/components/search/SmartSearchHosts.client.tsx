'use client';

// Smart search (store app `smart_search`): the two ways a header opens the
// search panel.
//   - `SmartSearchField`: an inline search field (catalog header, from md).
//     The same GET form as before, so it works without JavaScript; with it
//     the field is a combobox and the wide panel opens under the header.
//   - `SmartSearchLink`: a search link or icon (the catalog header on
//     phones, the standard header). Still a link to the listing; with
//     JavaScript it opens the search dialog instead.
//
// Both keep the plain behaviour once the suggest endpoint answered 404 in
// this session (`panel.off`): the field submits as before, the link either
// navigates or renders the fallback its header had before.
//
// Rendered only for a store with the app on: a store without it never
// loads this module's state or the panel.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { onSearchOpen, onSearchTerm, SEARCH_HOST_ATTR } from '@/lib/smartSearch/host';
import { preloadSearchPanel, preloadSearchPanelWhenIdle, SearchDropdownLazy, SearchSheetLazy } from './lazySearch';
import type { SearchPanelLook } from './SearchPanel.client';
import { useSearchPanel, type SearchPanelConfig } from './useSearchPanel';

const SEARCH_MAX = 100;

const isShown = (el: Element | null) => Boolean(el && el.getClientRects().length > 0);

/** The search text of the address bar while the listing is shown, else ''. */
function listingSearchOfLocation(action: string): string {
  if (typeof window === 'undefined') return '';
  const path = window.location.pathname.replace(/\/+$/, '');
  if (!path.endsWith(action.replace(/\/+$/, '')) && !path.endsWith('/products')) return '';
  return (new URLSearchParams(window.location.search).get('search') ?? '').trim().slice(0, SEARCH_MAX);
}

export interface SmartSearchFieldProps {
  config: SearchPanelConfig;
  look?: SearchPanelLook;
  dir: 'ltr' | 'rtl';
  labels: { search: string; searchLabel: string; searchPlaceholder: string; /** Name of the button that empties the field. */ clear?: string };
  borderColor: string;
  className: string;
}

/** Width of the field: compact in the bar, wide while the panel is open. */
const FIELD_REST = 'max-w-xs';
const FIELD_OPEN = 'max-w-[30rem]';

export function SmartSearchField({ config, look, dir, labels, borderColor, className }: SmartSearchFieldProps) {
  const id = useId();
  const pathname = usePathname();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusInput = useCallback(() => input.current?.focus(), []);
  const panel = useSearchPanel(config, focusInput);
  const { setQuery, openPanel, off } = panel;

  // The field shows the term of the results page it stands above, and is
  // empty on every other page. (On the first page a text typed before the
  // page hydrated is kept.)
  const mounted = useRef(false);
  useEffect(() => {
    const term = listingSearchOfLocation(config.action);
    if (!mounted.current) {
      mounted.current = true;
      const typedEarly = term || input.current?.value || '';
      if (typedEarly) setQuery(typedEarly);
      return;
    }
    setQuery(term);
    // On a navigation only: later changes come from the shopper.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // The listing changes its term without a navigation (clear search, a
  // picked suggestion, back and forward): the field follows while closed.
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = panel.open;
  }, [panel.open]);
  useEffect(() => {
    const follow = (term: string) => {
      if (!openRef.current) setQuery(term);
    };
    const offTerm = onSearchTerm(follow);
    const onPop = () => follow(listingSearchOfLocation(config.action));
    window.addEventListener('popstate', onPop);
    return () => {
      offTerm();
      window.removeEventListener('popstate', onPop);
    };
  }, [setQuery, config.action]);

  // The panel chunk is fetched ahead of the first focus.
  useEffect(() => (off ? undefined : preloadSearchPanelWhenIdle()), [off]);

  // Another part of the page asks for the search (results heading).
  useEffect(
    () =>
      onSearchOpen((query) => {
        if (off || !isShown(form.current)) return false;
        openPanel(query);
        input.current?.focus();
        input.current?.select();
        return true;
      }),
    [off, openPanel],
  );

  const expanded = panel.open;
  // The border tells the focus (the field has no outline of its own).
  const [focused, setFocused] = useState(false);

  return (
    <>
      <form
        ref={form}
        role="search"
        method="get"
        action={config.action}
        onSubmit={panel.onSubmit}
        data-catalog-search=""
        {...{ [SEARCH_HOST_ATTR]: '' }}
        data-open={expanded ? 'true' : undefined}
        className={`${className} ${expanded ? FIELD_OPEN : FIELD_REST} items-center h-11 rounded-md border transition-[max-width,border-color,box-shadow] duration-200 ease-out motion-reduce:transition-none`}
        style={{
          borderColor: expanded || focused ? 'currentColor' : borderColor,
          // The brand colour rings the field that has the focus.
          boxShadow: expanded || focused ? `0 0 0 3px color-mix(in srgb, ${look?.accent || 'currentColor'} 65%, transparent)` : undefined,
        }}
      >
        <label htmlFor={id} className="sr-only">
          {labels.searchLabel}
        </label>
        <input
          ref={input}
          id={id}
          type="search"
          name="search"
          value={panel.query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (!expanded && !off) openPanel();
          }}
          onFocus={() => {
            setFocused(true);
            if (!expanded && !off) openPanel();
          }}
          onBlur={() => setFocused(false)}
          onClick={() => {
            if (!expanded && !off) openPanel();
          }}
          onKeyDown={panel.onKeyDown}
          maxLength={SEARCH_MAX}
          placeholder={labels.searchPlaceholder}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? panel.listId : undefined}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-activedescendant={expanded && panel.activeIndex >= 0 ? panel.optionId(panel.activeIndex) : undefined}
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          // 16 px on phones: a smaller field makes iOS zoom the page on focus.
          className={`min-w-0 flex-1 h-full bg-transparent ps-3.5 text-base outline-none [&::-webkit-search-cancel-button]:hidden ${expanded ? '' : 'md:text-sm'}`}
        />
        {expanded && panel.query ? (
          <button
            type="button"
            aria-label={labels.clear || 'Clear'}
            data-search-clear=""
            // The field keeps the focus (and the panel stays open).
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setQuery('');
              input.current?.focus();
            }}
            className="size-9 shrink-0 inline-flex items-center justify-center rounded-full opacity-60 hover:opacity-100 hover:bg-black/5 transition"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="submit"
          aria-label={labels.search}
          className="size-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition"
        >
          <Search className="size-5" aria-hidden="true" />
        </button>
      </form>
      {expanded ? <SearchDropdownLazy panel={panel} look={look} formRef={form} dir={dir} /> : null}
    </>
  );
}

export interface SmartSearchLinkProps {
  config: SearchPanelConfig;
  look?: SearchPanelLook;
  dir: 'ltr' | 'rtl';
  /** Accessible name of the link. */
  label: string;
  placeholder: string;
  inputLabel: string;
  className: string;
  children: ReactNode;
  /** Rendered instead of the link once the panel is off for the session. */
  fallback?: ReactNode;
  /** Extra attributes of the link (the catalog header's own marker). */
  linkAttrs?: Record<string, string>;
}

export function SmartSearchLink({
  config,
  look,
  dir,
  label,
  placeholder,
  inputLabel,
  className,
  children,
  fallback,
  linkAttrs,
}: SmartSearchLinkProps) {
  const link = useRef<HTMLAnchorElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusInput = useCallback(() => input.current?.focus(), []);
  const panel = useSearchPanel(config, focusInput);
  const { openPanel, off } = panel;

  // The dialog chunk is fetched ahead of the first press, so the dialog and
  // its field appear with the press.
  useEffect(() => (off ? undefined : preloadSearchPanelWhenIdle()), [off]);

  useEffect(
    () =>
      onSearchOpen((query) => {
        if (off || !isShown(link.current)) return false;
        openPanel(query);
        return true;
      }),
    [off, openPanel],
  );

  if (off && fallback !== undefined) return <>{fallback}</>;

  return (
    <>
      {/* A real link: without JavaScript (and with the panel off) it leads to the listing. */}
      <Link
        ref={link}
        prefetch={false}
        href={config.action}
        aria-label={label}
        aria-haspopup={off ? undefined : 'dialog'}
        aria-expanded={off ? undefined : panel.open}
        className={className}
        {...(off ? null : { [SEARCH_HOST_ATTR]: '' })}
        {...linkAttrs}
        onPointerDown={off ? undefined : preloadSearchPanel}
        onClick={(event) => {
          // A new tab or window is the browser's business.
          if (off || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          openPanel(listingSearchOfLocation(config.action) || undefined);
        }}
      >
        {children}
      </Link>
      {panel.open ? (
        <SearchSheetLazy
          panel={panel}
          look={look}
          inputRef={input}
          action={config.action}
          placeholder={placeholder}
          inputLabel={inputLabel}
          dir={dir}
          returnFocus={link}
        />
      ) : null}
    </>
  );
}
