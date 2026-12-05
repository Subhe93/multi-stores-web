import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { ProductData } from '@/components/product/ProductDetailClient';
import type { ProductContext, SectionRenderProps } from '@/themes/types';
import type { StorefrontApps } from '@/lib/storeApps';
import type { StoreTaxConfig } from '@/lib/tax';
import type { CheckoutSettings } from '@/lib/checkoutSettings';

// M177 step 2 on the real product page (monolith and block composition),
// with the product fixtures of productParity.test.tsx.
// - Switch off: no line, no request, and the same markup as a page rendered
//   without any checkout settings (the pre-feature render path).
// - Switch on: the variant cards and the buy area show the line, and both
//   page compositions show the same lines.

const addItem = vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve());
const api = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/products/x',
  useParams: () => ({ storeSlug: 'store' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-intl', () => {
  const t = Object.assign(
    (k: string, values?: Record<string, unknown>) => (values ? `${k} ${JSON.stringify(values)}` : k),
    { rich: (k: string) => k, markup: (k: string) => k, raw: (k: string) => k, has: () => true },
  );
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/hooks/useCart', () => ({
  useCart: () => ({ addItem, storeId: 's1', marketKey: undefined, marketPreview: false, coupon: null, currency: 'SEK', items: [], loading: false }),
}));
// Guest shopper (the store layout provides the real AuthProvider).
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: null }), readStoredAccessToken: () => null }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: (...args: unknown[]) => api(...args),
}));
vi.mock('@/components/StoreImage', () => ({
  StoreImage: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

import { ProductDetailClient } from '@/components/product/ProductDetailClient';
import { ProductPageStateProvider } from '@/components/product/state/ProductPageState';
import { DesignerSessionProvider } from '@/components/designer/DesignerSession';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { StoreTaxProvider } from '@/hooks/useStoreTax';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { resetEarlyShippingCache } from '@/hooks/useEarlyShipping';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import { ProductVariantsBlock } from '@/themes/minimal/sections/product/blocks/ProductVariantsBlock.client';
import { ProductPersonalizationBlock } from '@/themes/minimal/sections/product/blocks/ProductPersonalizationBlock.client';
import { ProductBuyBlock } from '@/themes/minimal/sections/product/blocks/ProductBuyBlock.client';
import { ProductPriceBlock } from '@/themes/minimal/sections/product/blocks/ProductPriceBlock.client';

import storeContext from '@/test/fixtures/products/namez-store-context.json';
import simpleProduct from '@/test/fixtures/products/simple-dalahast.json';
import listCards from '@/test/fixtures/products/multi-piece-cards-compare-at.json';
import gridCards from '@/test/fixtures/products/before-variants-fields-cards.json';

const LOCALE = storeContext.primaryLocale;
const CURRENCY = storeContext.currency;
const APPS = storeContext.apps as unknown as StorefrontApps;
const TAX = storeContext.tax as StoreTaxConfig;
const ON = normalizeCheckoutSettings({ show_shipping_early: true });
const OFF = normalizeCheckoutSettings({});
/** Mocked server rule: 69 below this line total, free from it. */
const FREE_FROM = 399;

const FIXTURES: Record<string, ProductData> = {
  simple: simpleProduct as unknown as ProductData,
  'list cards': listCards as unknown as ProductData,
  'grid cards': gridCards as unknown as ProductData,
};

/** `settings: undefined` renders without the provider (the hook's defaults). */
function Shell({ settings, children }: { settings?: CheckoutSettings; children: ReactNode }) {
  const inner = (
    <StoreAppsProvider value={APPS}>
      <StoreTaxProvider value={TAX}>{children}</StoreTaxProvider>
    </StoreAppsProvider>
  );
  return settings ? <CheckoutSettingsProvider value={settings}>{inner}</CheckoutSettingsProvider> : inner;
}

function renderMonolith(product: ProductData, settings?: CheckoutSettings) {
  return render(
    <Shell settings={settings}>
      <ProductDetailClient
        product={product}
        locale={LOCALE}
        primaryLocale={LOCALE}
        currency={CURRENCY}
        options={{ trustBadges: [], showShipping: true, showTabs: true }}
      />
    </Shell>,
  );
}

function renderBlocks(product: ProductData, settings?: CheckoutSettings) {
  const p = (blockSettings: Record<string, unknown> = {}): SectionRenderProps => ({
    settings: blockSettings,
    content: {},
    locale: LOCALE,
    primaryLocale: LOCALE,
    storeSlug: 'store',
    currency: CURRENCY,
    product: product as unknown as ProductContext,
    builderPreview: false,
  });
  return render(
    <Shell settings={settings}>
      <DesignerSessionProvider designer={product.designer} productId={product.id} locale={LOCALE}>
        <ProductPageStateProvider product={product} locale={LOCALE} primaryLocale={LOCALE} currency={CURRENCY}>
          <ProductPriceBlock {...p()} />
          <ProductPersonalizationBlock {...p({ placement: 'before_variants' })} />
          <ProductVariantsBlock {...p()} />
          <ProductPersonalizationBlock {...p({ placement: 'after_variants' })} />
          <ProductBuyBlock {...p()} />
        </ProductPageStateProvider>
      </DesignerSessionProvider>
    </Shell>,
  );
}

const RENDERERS = { monolith: renderMonolith, blocks: renderBlocks };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });
const earlyCalls = () => api.mock.calls.filter((c) => c[0] === '/shipping/early-cost');
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);
const earlyLines = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('[data-early-shipping]')).map(
    (el) => `${el.tagName === 'P' ? 'buy' : 'card'}:${el.hasAttribute('data-free') ? 'free' : 'paid'}:${el.textContent}`,
  );

/** Picks the first enabled value of every option group, cards first. */
async function pickFirstValues(root: HTMLElement) {
  for (const group of Array.from(root.querySelectorAll('[data-variant-option]'))) {
    const target =
      group.querySelector<HTMLButtonElement>('button[role="radio"]:not(:disabled)') ??
      group.querySelector<HTMLButtonElement>('button:not(:disabled)');
    if (target) {
      await act(async () => { fireEvent.click(target); });
    }
  }
  await settle();
}

beforeEach(() => {
  addItem.mockClear();
  api.mockReset();
  api.mockImplementation((endpoint: string, opts?: { body?: string }) => {
    if (endpoint !== '/shipping/early-cost') return Promise.reject(new Error('offline'));
    const body = JSON.parse(opts!.body!) as { scenarios: { subtotal: number }[] };
    return Promise.resolve({ costs: body.scenarios.map((s) => (s.subtotal >= FREE_FROM ? 0 : 69)) });
  });
  resetEarlyShippingCache();
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => cleanup());

describe('early shipping line: switch off', () => {
  for (const [name, product] of Object.entries(FIXTURES)) {
    for (const [kind, renderer] of Object.entries(RENDERERS)) {
      it(`${name} / ${kind}: no line, no request, markup equal to a page without checkout settings`, async () => {
        const html: string[] = [];
        for (const settings of [undefined, OFF]) {
          const { container } = renderer(product, settings);
          await settle();
          await pickFirstValues(container);
          expect(container.querySelector('[data-early-shipping]')).toBeNull();
          html.push(container.innerHTML);
          cleanup();
        }
        expect(html[1]).toBe(html[0]);
        expect(html[0]).not.toContain('earlyShipping');
        expect(earlyCalls()).toHaveLength(0);
      });
    }
  }
});

describe('early shipping line: switch on', () => {
  for (const [name, product] of Object.entries(FIXTURES)) {
    it(`${name}: the monolith and the blocks show the same lines`, async () => {
      const seen: Record<string, { before: string[]; after: string[] }> = {};
      for (const [kind, renderer] of Object.entries(RENDERERS)) {
        const { container } = renderer(product, ON);
        await settle();
        const before = earlyLines(container);
        await pickFirstValues(container);
        await waitFor(() => expect(earlyLines(container).some((l) => l.startsWith('buy:'))).toBe(true));
        seen[kind] = { before, after: earlyLines(container) };
        cleanup();
        resetEarlyShippingCache();
      }
      expect(seen.blocks).toEqual(seen.monolith);
      const { after } = seen.monolith!;
      expect(after.filter((l) => l.startsWith('buy:'))).toHaveLength(1);
      if (name !== 'simple') expect(after.filter((l) => l.startsWith('card:')).length).toBeGreaterThan(0);
      // Every request is for this product, in the store's default country.
      expect(earlyCalls().length).toBeGreaterThan(0);
      for (const call of earlyCalls()) {
        expect(bodyOf(call)).toMatchObject({ store_id: 's1', product_id: product.id, country_code: 'SE' });
      }
    });
  }

  it('the selected card and the buy line show the same figure', async () => {
    const product = FIXTURES['list cards']!;
    const { container } = renderMonolith(product, ON);
    await settle();
    await pickFirstValues(container);
    await waitFor(() => expect(container.querySelector('p[data-early-shipping]')).not.toBeNull());
    const selectedCard = () => container.querySelector('button[role="radio"][aria-checked="true"] [data-early-shipping]');
    const buy = () => container.querySelector('p[data-early-shipping]');
    expect(selectedCard()).not.toBeNull();
    expect(selectedCard()!.textContent).toBe(buy()!.textContent);
    expect(selectedCard()!.hasAttribute('data-free')).toBe(buy()!.hasAttribute('data-free'));
  });
});
