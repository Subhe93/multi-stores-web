'use client';

import { ReactNode, useMemo } from 'react';
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import { CartProvider } from '@/hooks/useCart';
import { StoreTaxProvider } from '@/hooks/useStoreTax';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { MarketProvider } from '@/hooks/useMarket';
import { StorePrimaryLocaleProvider } from '@/hooks/useStorePrimaryLocale';
import { StorePathPrefixProvider } from '@/hooks/useStorePathPrefix';
import { BuyerTypeProvider, useBuyerType } from '@/hooks/useBuyerType';
import type { StoreTaxConfig } from '@/lib/tax';
import type { StorefrontApps } from '@/lib/storeApps';
import type { MarketRoute } from '@/lib/market';
import type { BuyerType } from '@/lib/buyerType';
import { normalizeB2bSettings } from '@/lib/b2bSettings';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import type { CheckoutSettings } from '@/lib/checkoutSettings';
import { ProductCardProvider } from '@/hooks/useProductCard';
import type { ProductCardSettings } from '@/lib/productCard/settings';
import { HandlingDaysProvider } from '@/hooks/useHandlingDays';
import type { DayRange } from '@/lib/deliveryDays';

function CartProviderWithAuth({
  children,
  locale,
  storeId,
  storeCurrency,
  storeTax,
  marketKey,
  marketPreview,
  storeSlug,
}: {
  children: ReactNode;
  storeSlug?: string;
  locale?: string;
  storeId?: string;
  storeCurrency?: string;
  storeTax?: StoreTaxConfig | null;
  marketKey?: string;
  marketPreview?: boolean;
}) {
  const { token, loading } = useAuth();
  // b2b app: the company view asks the API for per-line rates + net totals
  // (`?buyer=company`); `isCompany` is always false without the app, so the
  // request URLs of every other store stay identical (M2-DESIGN §9.11).
  const { isCompany } = useBuyerType();
  return (
    <CartProvider
      token={token}
      authReady={!loading}
      locale={locale}
      storeId={storeId}
      storeCurrency={storeCurrency}
      storeTax={storeTax}
      marketKey={marketKey}
      marketPreview={marketPreview}
      storeSlug={storeSlug}
      buyer={isCompany ? 'company' : undefined}
    >
      {children}
    </CartProvider>
  );
}

export function StoreProviders({
  children,
  locale,
  storeSlug,
  storeId,
  storeCurrency,
  storeTax,
  storeApps,
  market,
  markets,
  storeCustomDomain,
  preferredCountry,
  buyerType,
  primaryLocale,
  checkout,
  productCard,
  pathPrefix,
  handlingDays,
}: {
  children: ReactNode;
  locale?: string;
  /** Route param `[storeSlug]`. Customer accounts are per store, so every
   *  auth request carries it; without it (platform pages) only staff can
   *  sign in and customer sessions are dropped. */
  storeSlug?: string;
  /** Store the cart belongs to — needed for store-scoped coupon validation;
   *  also the store a signed-in customer must belong to. */
  storeId?: string;
  /** The store's currency — cart and checkout display it instead of the
   *  platform default stamped on individual items. */
  storeCurrency?: string;
  /** The store's tax settings (`tax` block of `storefront.getStore`): pricing
   *  mode + catalog display flag for price suffixes and guest-cart hints. */
  storeTax?: StoreTaxConfig | null;
  /** Enabled store apps (`apps` block of `storefront.getStore`), already
   *  normalized. Defaults to `{}` so existing callers keep working. */
  storeApps?: StorefrontApps;
  /** Market the request is served in (`market` of `storefront.getStore`);
   *  null/undefined for stores without the markets app. */
  market?: MarketRoute | null;
  /** Every LIVE market of the store (`markets` of `storefront.getStore`). */
  markets?: MarketRoute[] | null;
  /** Legacy `Store.custom_domain` (M6.1): default market's host when it has
   *  no StoreDomain row; the country switcher targets it directly. */
  storeCustomDomain?: string | null;
  /** Region picker country (`ms-region` cookie, M155); market stores only. */
  preferredCountry?: string | null;
  /** b2b app: buyer type resolved on the server from the `ms-buyer-type`
   *  cookie / the app's default (M2-DESIGN §4.1). Only passed for stores
   *  with the app; ignored otherwise. */
  buyerType?: BuyerType;
  /** The store's primary content locale (label fallback of snapshots). */
  primaryLocale?: string;
  /** Checkout behaviour (`checkout` block of `storefront.getStore`, already
   *  normalized). Undefined = the defaults, i.e. today's behaviour. */
  checkout?: CheckoutSettings | null;
  /** Product card settings (`readProductCard(store.theme_customizations)`).
   *  Null / undefined = the classic card, i.e. the markup as it is today. */
  productCard?: ProductCardSettings | null;
  /** M156: the request's URL prefix on a locale-path market ('' = root,
   *  '/de-at'); undefined everywhere else (links keep `/<locale>`). */
  pathPrefix?: string;
  /** M178: the store's handling days (`handling_days` of
   *  `storefront.getStore`, already normalized). Null / undefined = unset:
   *  every delivery-day figure stays the shipping method's own days. */
  handlingDays?: DayRange | null;
}) {
  const b2bApp = storeApps?.b2b;
  // Stable settings object so the BuyerType context value only changes when
  // the app's settings actually do.
  const b2bSettings = useMemo(() => (b2bApp ? normalizeB2bSettings(b2bApp.settings) : null), [b2bApp]);
  return (
    <AuthProvider storeSlug={storeSlug} storeId={storeId}>
      <StoreTaxProvider value={storeTax ?? null}>
        <StoreAppsProvider value={storeApps}>
          <BuyerTypeProvider
            enabled={Boolean(b2bApp)}
            initial={buyerType}
            settings={b2bSettings}
          >
            <MarketProvider market={market} markets={markets} storeCustomDomain={storeCustomDomain} preferredCountry={preferredCountry}>
              <CheckoutSettingsProvider value={checkout}>
                <CartProviderWithAuth
                  locale={locale}
                  storeId={storeId}
                  storeCurrency={storeCurrency}
                  storeTax={storeTax}
                  marketKey={market?.key}
                  marketPreview={Boolean(market?.preview)}
                  storeSlug={storeSlug}
                >
                  <StorePrimaryLocaleProvider value={primaryLocale}>
                    <StorePathPrefixProvider value={pathPrefix}>
                      <ProductCardProvider settings={productCard} storeSlug={storeSlug}>
                        <HandlingDaysProvider value={handlingDays}>{children}</HandlingDaysProvider>
                      </ProductCardProvider>
                    </StorePathPrefixProvider>
                  </StorePrimaryLocaleProvider>
                </CartProviderWithAuth>
              </CheckoutSettingsProvider>
            </MarketProvider>
          </BuyerTypeProvider>
        </StoreAppsProvider>
      </StoreTaxProvider>
    </AuthProvider>
  );
}
