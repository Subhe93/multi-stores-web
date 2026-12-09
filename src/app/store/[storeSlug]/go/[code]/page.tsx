import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { storefront } from '@/lib/api';
import { isDefinitiveNotFound, StoreUnavailableError } from '@/lib/apiAvailability';
import { getRequestMarket, getRequestPathPrefix } from '@/lib/market.server';
import { canonicalRedirectHref, decodeRouteParam } from '@/lib/slugRoute';
import { isAppEnabled, type StorefrontApps } from '@/lib/storeApps';
import { fetchSupplierGo, type SupplierGoResult } from '@/lib/supplierGo/go';
import { cleanGoCode } from '@/lib/supplierGo/code';

// `/go/<code>`: from a model or article code to its product page (store app
// `supplier_sync`, plans/namez-business/PHASE7-DESIGN.md, section 7). The
// page exists only for a store with the app; for every other store this path
// answers "not found" as before the app existed. It never renders anything:
// it redirects (temporarily, a code may move to another product) or it is
// not found. Reached from the header search (`?from=search`, where a miss
// becomes a normal search), from printed codes and from the old sites.
//
// "Not found" is said only when the API said so. When the API gave no answer
// (its request limit, a 5xx, a timeout) the code may well exist: the header
// search runs the normal search, a link gets the temporary "unavailable"
// answer (5xx), never a 404.
//
// There is deliberately no page at `/go` itself: that path stays with the
// store's own pages (`[pageSlug]`).

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Longest text handed on to the listing search. */
const SEARCH_MAX = 100;

interface GoPageProps {
  params: Promise<{ storeSlug: string; code: string }>;
  searchParams: Promise<{ lang?: string | string[]; from?: string | string[]; [key: string]: string | string[] | undefined }>;
}

interface GoStore {
  language_config?: { primary_locale?: string } | null;
  apps?: StorefrontApps | null;
}

export default async function GoPage({ params, searchParams }: GoPageProps) {
  const { storeSlug, code: rawCode } = await params;
  const { lang, from } = await searchParams;

  let store: GoStore | null;
  try {
    store = (await storefront.getStore(storeSlug, await getRequestMarket())) as GoStore | null;
  } catch (err) {
    if (isDefinitiveNotFound(err)) notFound();
    throw new StoreUnavailableError();
  }
  // App off: the page does not exist (and the API refuses the read).
  if (!store || !isAppEnabled(store, 'supplier_sync')) notFound();

  const urlLocale = typeof lang === 'string' && lang ? lang : undefined;
  const locale = urlLocale || store.language_config?.primary_locale || 'en';
  const pathPrefix = await getRequestPathPrefix();
  const localeQuery = urlLocale ? { lang: urlLocale } : {};

  const typed = decodeRouteParam(rawCode).trim();
  const code = cleanGoCode(typed);
  // A text that cannot be a code never reaches the API.
  const result: SupplierGoResult = code ? await fetchSupplierGo(storeSlug, code, locale) : { kind: 'miss' };
  if (result.kind === 'found') {
    const { target } = result;
    redirect(
      canonicalRedirectHref(
        `/products/${target.slug}`,
        { ...localeQuery, ...(target.variant_id ? { variant: target.variant_id } : null) },
        pathPrefix,
      ),
    );
  }
  // The header search guessed "code" and was wrong, or the API gave no
  // answer: run the normal search for what was typed.
  if (from === 'search' && typed) {
    redirect(canonicalRedirectHref('/products', { ...localeQuery, search: typed.slice(0, SEARCH_MAX) }, pathPrefix));
  }
  // A link to a code the API could not answer for: temporary, never a 404.
  if (result.kind === 'unavailable') throw new StoreUnavailableError();
  notFound();
}
