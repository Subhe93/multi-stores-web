import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { StoreNotFoundView } from '@/components/layout/StoreNotFoundView';
import { requestPathPrefix } from '@/lib/market';
import { pageLinkPrefix } from '@/lib/localePaths';
import { ProductPreviewUnlock } from '@/components/layout/ProductPreview';
import { focusedBackToSite } from '@/lib/focusedStorefront.server';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { getRequestMarket, getRequestPathPrefix } from '@/lib/market.server';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import { storeBrandName, type StoreBrandInput } from '@/lib/storeBrand';
import { buildTwitterMeta } from '@/lib/jsonld';
import type { MarketRoute } from '@/lib/market';

type NotFoundStore = StoreBrandInput & {
  logo_url?: string | null;
  language_config?: { primary_locale?: string } | null;
  market?: MarketRoute | null;
};

/**
 * Language of the request, resolved the same way as the store layout: the
 * locale cookie, else the proxy's `x-locale` header, else the primary locale.
 */
async function requestLocale(store?: NotFoundStore | null): Promise<string | undefined> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  return (
    cookieStore.get('x-store-locale')?.value ||
    h.get('x-locale') ||
    store?.language_config?.primary_locale ||
    undefined
  );
}

// Store-scoped head of the 404 page. Without it the not-found render inherits
// the platform (ShopsDoor) Open Graph and Twitter blocks from the root layout,
// because every other storefront route sets its own and this one set none.
// Next reads `generateMetadata` from the not-found module as the last
// metadata item of the error tree; it also adds `robots: noindex` itself.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeSlug: string }>;
}): Promise<Metadata> {
  try {
    const { storeSlug } = await params;
    const store = (await storefront.getStore(storeSlug, await getRequestMarket())) as NotFoundStore;
    const t = await getTranslations('errors');
    const brand = storeBrandName(store);
    const title = brand ? `${t('notFoundTitle')} | ${brand}` : t('notFoundTitle');
    const description = t('notFoundDescription');
    const openGraph = buildStoreOpenGraph({
      title,
      description,
      fallbackImage: ogFallbackImage(store, resolveMediaUrl),
      locale: await requestLocale(store),
      country: requestCountry(store.market, await getRequestPathPrefix()),
    });
    return {
      title,
      description,
      openGraph: brand ? { ...openGraph, siteName: brand } : openGraph,
      twitter: buildTwitterMeta({
        // The logo is no large banner: the small card fits it better.
        card: 'summary',
        title,
        description,
        image: openGraph.images?.[0],
      }),
    };
  } catch {
    return {};
  }
}

// Store 404: rendered inside the store layout (header/footer chrome stays)
// whenever a storefront route calls `notFound()` — unknown product,
// collection, static page or slug. Next sends it with a 404 status.
export default async function StoreNotFound() {
  // The proxy forwards `x-locale` only when the URL carries a locale prefix
  // (secondary locales); the primary locale has clean paths, same as the
  // server pages that build links from `?lang`.
  const h = await headers();
  const urlLocale = h.get('x-locale');
  // M156: the proxy's path prefix on a locale-path market (`/de-at`).
  const lp = pageLinkPrefix(requestPathPrefix(h), urlLocale);
  // The proxy forwards the store slug of the host; the owner's draft-product
  // preview unlock needs it (nothing happens for other visitors).
  const storeSlug = h.get('x-store-slug');
  // Focused storefront: one "back to site" link instead of home / products
  // (both redirect there). Null for every other store.
  const backToSite = storeSlug ? await focusedBackToSite(storeSlug, urlLocale) : null;
  // The 404 body carries the request language itself as well, so it is right
  // even where the document `<html lang>` is not (the error shell has none).
  const lang = await requestLocale();
  return (
    <div lang={lang} className="contents">
      {storeSlug && <ProductPreviewUnlock storeSlug={storeSlug} />}
      <StoreNotFoundView lp={lp} backToSite={backToSite} />
    </div>
  );
}
