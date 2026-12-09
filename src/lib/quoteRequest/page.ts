// Shared read of the two request pages (store app `catalog_quote`): the
// store payload, the app gate and the page locale. Server side only.

import { notFound } from 'next/navigation';
import { storefront } from '@/lib/api';
import { isDefinitiveNotFound, StoreUnavailableError } from '@/lib/apiAvailability';
import { pageLinkPrefix } from '@/lib/localePaths';
import { getRequestMarket, getRequestPathPrefix } from '@/lib/market.server';
import { getStoreApp, type StorefrontApps } from '@/lib/storeApps';
import { normalizeCatalogQuoteSettings, type CatalogQuoteSettings } from './settings';

export interface QuotePageStore {
  id?: string;
  name?: string;
  tax?: unknown;
  language_config?: { primary_locale?: string } | null;
  theme?: { translations?: Record<string, { name?: string }> } | null;
  apps?: StorefrontApps | null;
}

export interface QuotePageContext {
  store: QuotePageStore;
  /** Key of the browser basket: the store id (the slug when the payload has none). */
  storeId: string;
  storeName: string;
  locale: string;
  /** Locale / path prefix of the store's links. */
  linkPrefix: string;
  settings: CatalogQuoteSettings;
}

/**
 * The context of a request page. App off (or unknown store): the page does
 * not exist, exactly like a path no route matches. An API failure is not a
 * 404 (same rule as the other store pages).
 */
export async function loadQuotePage(storeSlug: string, lang: string | string[] | undefined): Promise<QuotePageContext> {
  let store: QuotePageStore | null;
  try {
    store = (await storefront.getStore(storeSlug, await getRequestMarket())) as QuotePageStore | null;
  } catch (err) {
    if (isDefinitiveNotFound(err)) notFound();
    throw new StoreUnavailableError();
  }
  const app = getStoreApp(store, 'catalog_quote');
  if (!store || !app) notFound();
  const urlLocale = typeof lang === 'string' && lang ? lang : undefined;
  const locale = urlLocale || store.language_config?.primary_locale || 'en';
  return {
    store,
    storeId: store.id || storeSlug,
    storeName: store.theme?.translations?.[locale]?.name || store.name || storeSlug,
    locale,
    linkPrefix: pageLinkPrefix(await getRequestPathPrefix(), urlLocale),
    settings: normalizeCatalogQuoteSettings(app.settings),
  };
}
