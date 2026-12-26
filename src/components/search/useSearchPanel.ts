'use client';

// Smart search panel: the state behind every search surface of the header
// (the inline field of the catalog header, the full-screen sheet of phones,
// the standard header's search icon). No markup and no translation here,
// so the header island stays small; the panel body is a lazy chunk.
//
// Typing asks the suggest endpoint (debounced, the older request aborted,
// answers kept in a small per-page cache). The arrow keys walk the options
// of lib/smartSearch/options.ts; Enter without a chosen option submits the
// text exactly as the header did before (`submitTarget`).

import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMarket } from '@/hooks/useMarket';
import { useProductCardSettings } from '@/hooks/useProductCard';
import { useStoreApps } from '@/hooks/useStoreApps';
import { useStorePrimaryLocale } from '@/hooks/useStorePrimaryLocale';
import { cardQuery } from '@/lib/productCard/settings';
import { productLinkFallbackLocale } from '@/lib/productPaths';
import { buildOptions, listingSearchHref, stepActive, type PanelOption, type PanelView, type SearchShortcut } from '@/lib/smartSearch/options';
import { addRecentSearch, clearRecentSearches, readRecentSearches, removeRecentSearch } from '@/lib/smartSearch/recent';
import {
  fetchSuggest,
  isSuggestOff,
  onSuggestOff,
  SuggestUnavailableError,
  SUGGEST_MAX_CHARS,
  SUGGEST_MIN_CHARS,
  type SuggestResponse,
} from '@/lib/smartSearch/suggest';

/** Pause after the last keystroke before the endpoint is asked. */
export const SUGGEST_DEBOUNCE_MS = 180;
const CACHE_MAX = 40;

export interface SearchPanelConfig {
  storeSlug: string;
  locale: string;
  /** Locale prefix of store links ('' or '/ar'). */
  lp: string;
  /** The product listing (`/products`, with the locale prefix). */
  action: string;
  /** Top-level menu entries offered before typing and when nothing matches. */
  shortcuts: SearchShortcut[];
  /** Shortest text that asks for suggestions (app setting `min_chars`). Default 2. */
  minChars?: number;
  /** Where Enter sends a text (the catalog header keeps its article-code path). Default: the listing search. */
  submitTarget?: (text: string) => string;
}

export type SuggestStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SearchPanelState {
  open: boolean;
  /** The endpoint answered 404 in this session: the host behaves as without the app. */
  off: boolean;
  openPanel: (query?: string) => void;
  close: () => void;
  query: string;
  setQuery: (text: string) => void;
  status: SuggestStatus;
  /** True while a newer answer is on its way and an older one is still shown. */
  stale: boolean;
  view: PanelView;
  data: SuggestResponse | null;
  recents: string[];
  removeRecent: (text: string) => void;
  clearRecents: () => void;
  options: PanelOption[];
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  /** Ids of the listbox and its options (`aria-controls`, `aria-activedescendant`). */
  listId: string;
  optionId: (index: number) => string;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Runs an option (click or Enter). */
  activate: (option: PanelOption) => void;
  /** Called by a link option that navigates by itself. */
  followed: () => void;
  submit: () => void;
  locale: string;
  fallbackLocale: string;
  config: SearchPanelConfig;
}

export function useSearchPanel(config: SearchPanelConfig, focusInput: () => void): SearchPanelState {
  const { storeSlug, locale, lp, action, shortcuts, submitTarget } = config;
  const minChars = Math.max(SUGGEST_MIN_CHARS, config.minChars ?? SUGGEST_MIN_CHARS);
  // The same card payload as the store's listing (`card=2` on a supplier store).
  const card = cardQuery(useProductCardSettings(), useStoreApps()).card;
  const router = useRouter();
  const pathname = usePathname();
  const market = useMarket();
  const marketKey = market?.key;
  const marketPreview = market?.preview === true;
  const primaryLocale = useStorePrimaryLocale();
  const fallbackLocale = productLinkFallbackLocale(primaryLocale, market);
  const baseId = useId();

  // The panel is open on the page it was opened on: a navigation closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [query, setQueryText] = useState('');
  const [answers, setAnswers] = useState<ReadonlyMap<string, SuggestResponse>>(() => new Map());
  // The last answer that arrived: shown, dimmed, while a newer one is on its way.
  const [latest, setLatest] = useState<SuggestResponse | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  // The session switch (sessionStorage): false on the server and while
  // hydrating, so the server markup is the same either way.
  const off = useSyncExternalStore(
    onSuggestOff,
    () => isSuggestOff(storeSlug),
    () => false,
  );
  const open = openOn !== null && openOn === pathname && !off;

  const typed = query.trim();
  const long = typed.length >= minChars;
  const key = typed.toLocaleLowerCase();
  const current = long ? answers.get(key) : undefined;
  const status: SuggestStatus = !long ? 'idle' : current ? 'ready' : failedKey === key ? 'error' : 'loading';

  const close = useCallback(() => {
    setOpenOn(null);
    setActiveIndex(-1);
  }, []);

  const openPanel = useCallback(
    (text?: string) => {
      if (typeof text === 'string') setQueryText(text.slice(0, SUGGEST_MAX_CHARS));
      setRecents(readRecentSearches(storeSlug));
      setActiveIndex(-1);
      setOpenOn(pathname);
    },
    [storeSlug, pathname],
  );

  const setQuery = useCallback((text: string) => {
    setQueryText(text.slice(0, SUGGEST_MAX_CHARS));
    setActiveIndex(-1);
  }, []);

  // The back button closes the panel too.
  useEffect(() => {
    if (!open) return;
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [open, close]);

  // ── Suggestions ───────────────────────────────────────────────────────
  // One request per text, after a pause; a newer text aborts the older
  // request. Answers are kept for the page, so going back is instant.
  const known = current !== undefined || failedKey === key;
  useEffect(() => {
    if (!open || !long || known) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const marketRef = marketKey ? (marketPreview ? { key: marketKey, preview: true as const } : { key: marketKey }) : undefined;
      fetchSuggest(storeSlug, typed, { locale, market: marketRef, card, signal: controller.signal })
        .then((data) => {
          if (controller.signal.aborted) return;
          setAnswers((prev) => {
            const next = new Map(prev);
            if (next.size >= CACHE_MAX) next.delete(next.keys().next().value as string);
            next.set(key, data);
            return next;
          });
          setLatest(data);
          // An earlier failure may be tried again later.
          setFailedKey(null);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          // A 404 (app off or an older API) switched the panel off for the
          // session (`markSuggestOff`): the plain search stays.
          if (err instanceof SuggestUnavailableError) return;
          setFailedKey(key);
        });
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, long, known, typed, key, storeSlug, locale, marketKey, marketPreview, card]);

  const data = !long ? null : (current ?? (status === 'loading' ? latest : null));
  const stale = status === 'loading' && data !== null;
  const view: PanelView = !long
    ? 'start'
    : status === 'error'
      ? 'error'
      : !data
        ? 'loading'
        : data.products.length === 0 && data.collections.length === 0 && !stale
          ? 'empty'
          : 'results';

  const options = useMemo(
    () => buildOptions(view, { typed, data, recents, shortcuts }, { lp, action, locale, fallbackLocale }),
    [view, typed, data, recents, shortcuts, lp, action, locale, fallbackLocale],
  );
  // The list changed under the cursor: nothing is chosen any more.
  const active = activeIndex < options.length ? activeIndex : -1;

  const remember = useCallback(() => {
    if (typed) addRecentSearch(storeSlug, typed);
  }, [storeSlug, typed]);

  const submit = useCallback(() => {
    remember();
    close();
    router.push(submitTarget ? submitTarget(query) : typed ? listingSearchHref(action, typed) : action);
  }, [remember, close, router, submitTarget, query, typed, action]);

  const activate = useCallback(
    (option: PanelOption) => {
      if (option.kind === 'recent' || option.kind === 'completion') {
        // Fills the field and keeps the panel open on the new suggestions.
        setQuery(option.text);
        focusInput();
        return;
      }
      if (option.kind !== 'shortcut') remember();
      close();
      router.push(option.href);
    },
    [setQuery, focusInput, remember, close, router],
  );

  const followed = useCallback(() => {
    remember();
    close();
  }, [remember, close]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      // A composing IME owns its own Enter and arrow keys.
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (off) return;
        event.preventDefault();
        if (!open) {
          openPanel();
          return;
        }
        setActiveIndex(stepActive(active, options.length, event.key));
        return;
      }
      if (event.key === 'Enter' && open && active >= 0 && options[active]) {
        event.preventDefault();
        activate(options[active]);
        return;
      }
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    },
    [off, open, openPanel, active, options, activate, close],
  );

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      submit();
    },
    [submit],
  );

  const removeRecent = useCallback((text: string) => setRecents(removeRecentSearch(storeSlug, text)), [storeSlug]);
  const clearRecents = useCallback(() => setRecents(clearRecentSearches(storeSlug)), [storeSlug]);
  const optionId = useCallback((index: number) => `${baseId}-o${index}`, [baseId]);

  return {
    open,
    off,
    openPanel,
    close,
    query,
    setQuery,
    status,
    stale,
    view,
    data,
    recents,
    removeRecent,
    clearRecents,
    options,
    activeIndex: active,
    setActiveIndex,
    listId: `${baseId}-list`,
    optionId,
    onKeyDown,
    onSubmit,
    activate,
    followed,
    submit,
    locale,
    fallbackLocale,
    config,
  };
}
