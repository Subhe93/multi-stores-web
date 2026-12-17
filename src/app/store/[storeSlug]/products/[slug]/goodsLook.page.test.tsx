import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// Which look the product ROUTE gives a focused storefront: the goods page
// only for `focus_product_layout: 'goods'`; the booking page for an absent or
// unknown value; never either of them for a store that is not focused.

const state = { store: {} as Record<string, unknown>, focus: null as unknown };

vi.mock('next/navigation', () => ({ notFound: () => undefined, permanentRedirect: () => undefined }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (k: string) => k }));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async () => state.store,
    getProduct: async () => ({
      id: '3f0c1c1e-0b7e-4a57-9a53-000000000001',
      status: 'PUBLISHED',
      base_price: 111,
      translations: [{ locale: 'en', title: 'Card', slug: 'card' }],
      images: [],
      variants: [],
    }),
    getPublishedProductTemplate: async () => null,
    getProductShippingRates: async () => null,
  },
  resolveMediaUrl: (u?: string | null) => u ?? '',
  getProductPreviewToken: async () => null,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestNoindex: async () => false,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({ requestFocusedStorefront: async () => state.focus }));
vi.mock('@/lib/productLinkCanonical.server', () => ({
  productLinkRewriter: async () => ({ sections: async (s: unknown) => s, refs: async (s: unknown) => s, refSlug: () => null }),
}));
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/layout/FocusedBackCapture', () => ({ FocusedBackCapture: () => null }));
vi.mock('@/components/designer/DesignerSession', () => ({
  DesignerSessionProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/product/state/ProductPageState', () => ({
  ProductPageStateProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useOptionalProductPageState: () => null,
}));
vi.mock('@/components/product/ProductDetailClient', () => ({ ProductDetailClient: () => <i data-testid="regular" /> }));
vi.mock('@/components/product/focused/FocusedProductLayout', () => ({ FocusedProductLayout: () => <i data-testid="booking" /> }));
vi.mock('@/components/product/focused/FocusedGoodsLayout', () => ({ FocusedGoodsLayout: () => <i data-testid="goods" /> }));

import StoreProductDetailPage from './page';

const SITE = { external_site_url: 'https://site.example/', external_focus: true };
const FOCUS = { siteUrl: 'https://site.example/', siteHost: 'site.example' };

async function look(checkout: Record<string, unknown>, focus: unknown = FOCUS) {
  state.store = { name: 'S', currency: 'EUR', language_config: { primary_locale: 'en', secondary_locales: [] }, checkout };
  state.focus = focus;
  const html = renderToStaticMarkup(
    await StoreProductDetailPage({
      params: Promise.resolve({ storeSlug: 's', slug: 'card' }),
      searchParams: Promise.resolve({}),
    } as Parameters<typeof StoreProductDetailPage>[0]),
  );
  return [...html.matchAll(/data-testid="(\w+)"/g)].map((m) => m[1]);
}

describe('product route: look of the focused page', () => {
  beforeEach(() => {
    state.focus = null;
  });

  it('goods only for the exact value', async () => {
    expect(await look({ ...SITE, focus_product_layout: 'goods' })).toEqual(['goods']);
  });

  it('booking for an absent, null or unknown value', async () => {
    expect(await look(SITE)).toEqual(['booking']);
    for (const value of [null, 'booking', 'GOODS']) {
      expect(await look({ ...SITE, focus_product_layout: value })).toEqual(['booking']);
    }
  });

  it('a store that is not focused keeps the regular page', async () => {
    expect(await look({ external_site_url: SITE.external_site_url, focus_product_layout: 'goods' }, null)).toEqual(['regular']);
  });
});
