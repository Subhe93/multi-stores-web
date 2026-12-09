import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront } from '@/lib/api';
import { getRequestMarket } from '@/lib/market.server';
import { FlowMotionProvider } from '@/components/cart/FlowMotion';
import { storeMotionOf } from '@/themes/creative/creativeAttrs';
import { isAppEnabled, type StorefrontApps } from '@/lib/storeApps';
import { catalogBasketRedirect } from '@/lib/quoteRequest/redirect';

// The cart page itself is a client component and so cannot export metadata.
// This layout exists only to mark the route noindex: a cart is per-visitor and
// has no standalone search value, and robots.txt alone cannot suppress a URL a
// crawler reaches from an external link.
const robots: Metadata['robots'] = { index: false, follow: true };

// Without a title of its own the route inherited the store SEO meta title
// (English). The locale is resolved as the store layout does: the `?lang`
// the proxy forwards (cookie / x-locale header), else the store primary.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeSlug: string }>;
}): Promise<Metadata> {
  const { storeSlug } = await params;
  try {
    const cookieStore = await cookies();
    const requestHeaders = await headers();
    const urlLocale = cookieStore.get('x-store-locale')?.value || requestHeaders.get('x-locale');
    const store = (await storefront.getStore(storeSlug, await getRequestMarket())) as {
      name?: string;
      language_config?: { primary_locale?: string } | null;
      theme?: { translations?: Record<string, { name?: string }> };
    };
    const primaryLocale = store?.language_config?.primary_locale || 'en';
    const locale = urlLocale || primaryLocale;
    const t = await getTranslations({ locale });
    const storeName = store?.theme?.translations?.[locale]?.name || store?.name || storeSlug;
    return { title: `${t('cart.title')} | ${storeName}`, robots };
  } catch {
    return { robots };
  }
}

// Store motion style: the client page learns it from a provider that exists
// only for a store with the switch on (same cached store call as the store
// layout). Any other store gets its children untouched.
export default async function CartLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ storeSlug: string }>;
}) {
  const { storeSlug } = await params;
  let motion = false;
  // Store app `catalog_quote`: read from the store payload this layout
  // already loads (a property read: no request and no await for other stores).
  let catalog = false;
  try {
    const store = await storefront.getStore(storeSlug, await getRequestMarket());
    motion = storeMotionOf(store);
    catalog = isAppEnabled(store as { apps?: StorefrontApps | null } | null, 'catalog_quote');
  } catch {
    motion = false;
  }
  // Catalog mode: the store takes quote requests, not orders, so the cart is
  // the request basket. Outside the try: a redirect is thrown.
  if (catalog) redirect(await catalogBasketRedirect());
  return motion ? <FlowMotionProvider>{children}</FlowMotionProvider> : children;
}
