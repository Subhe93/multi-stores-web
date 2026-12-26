'use client';

// Search of the catalog header for a store with the `smart_search` app: the
// same field and phone button, now opening the instant search panel. A
// module of its own, loaded on demand by ./CatalogHeaderSearch.client, so a
// catalog store without the app never downloads the panel hosts.

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { useStoreApp } from '@/hooks/useStoreApps';
import { SmartSearchField, SmartSearchLink } from '@/components/search/SmartSearchHosts.client';
import type { SearchPanelConfig } from '@/components/search/useSearchPanel';
import { searchTarget, SearchToggle, type CatalogHeaderSearchProps, type CatalogSmartSearch as SmartProps } from './CatalogHeaderSearch.client';

const TOGGLE_CLASS = 'md:hidden size-11 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition';

export function CatalogSmartSearch(props: CatalogHeaderSearchProps & { smart: SmartProps }) {
  const { mode, action, goBase, labels, fg, bg, borderColor, smart } = props;
  const t = useTranslations('smartSearch');
  const codes = Boolean(useStoreApp('supplier_sync'));
  // Enter keeps the header's own rule: a code goes to the code page.
  const config = useMemo<SearchPanelConfig>(
    () => ({
      storeSlug: smart.storeSlug,
      locale: smart.locale,
      lp: smart.lp,
      action,
      shortcuts: smart.shortcuts,
      minChars: smart.minChars,
      submitTarget: (text) => searchTarget(text, { action, goBase, codes }),
    }),
    [smart.storeSlug, smart.locale, smart.lp, smart.shortcuts, smart.minChars, action, goBase, codes],
  );
  const look = { bg, fg, borderColor, accent: smart.accent, onAccent: smart.onAccent };
  if (mode === 'field') {
    return (
      <SmartSearchField
        config={config}
        look={look}
        dir={smart.dir}
        labels={{ ...labels, clear: t('clearInput') }}
        borderColor={borderColor}
        className="hidden md:flex w-full"
      />
    );
  }
  return (
    <SmartSearchLink
      config={config}
      look={look}
      dir={smart.dir}
      label={labels.openSearch}
      placeholder={labels.searchPlaceholder}
      inputLabel={labels.searchLabel}
      className={TOGGLE_CLASS}
      linkAttrs={{ 'data-catalog-search-toggle': '' }}
      // The suggest endpoint is gone for this session: the row of before.
      fallback={<SearchToggle {...props} />}
    >
      <Search className="size-5" aria-hidden="true" />
    </SmartSearchLink>
  );
}
