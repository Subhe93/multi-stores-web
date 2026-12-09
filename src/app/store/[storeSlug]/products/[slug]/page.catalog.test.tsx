import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// Store app `catalog_quote` on the product ROUTE (plans/namez-business/
// PHASE6-DESIGN.md, sections 6.2 W5 and 8.1):
//  - app off: the HTML and the list of API reads are exactly what the route
//    produced BEFORE the app existed. The baseline file was recorded from the
//    unedited page.tsx (web commit 134e1b0) by running this file with
//    CATALOG_BASELINE_RECORD=1 before the edit; the tests below only read it;
//  - app on: the same reads (no request added), the "add to request" slot
//    once at the end of the template page and of the built-in page, a Product
//    JSON-LD without offers, and every other byte of the page unchanged;
//  - never on the focused storefront layout.
// The product components are stubbed.

const BASELINE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/catalog-off-baseline.json');
const RECORD = process.env.CATALOG_BASELINE_RECORD === '1';

const state = {
  store: {} as Record<string, unknown>,
  product: {} as Record<string, unknown>,
  template: null as unknown,
  focus: null as unknown,
};

/** Every storefront read of a render, in call order. */
const recorder = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  permanentRedirect: (href: string) => {
    throw new Error(`REDIRECT ${href}`);
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
vi.mock('next-intl', () => {
  const t = Object.assign(
    (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k),
    { has: () => true },
  );
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/lib/api', () => {
  const read = <T,>(name: string, answer: () => T) =>
    (...args: unknown[]): Promise<T> => {
      recorder.calls.push([name, ...args]);
      return Promise.resolve(answer());
    };
  return {
  API_URL: 'https://api.example.com/api',
  storefront: {
    getStore: read('getStore', () => state.store),
    getProduct: read('getProduct', () => structuredClone(state.product)),
    getPublishedProductTemplate: read('getPublishedProductTemplate', () => state.template),
    getProductShippingRates: read('getProductShippingRates', () => null),
    getProductReviews: read('getProductReviews', () => null),
    getProductPageContent: read('getProductPageContent', () => null),
    getProductExperiment: read('getProductExperiment', () => null),
  },
  resolveMediaUrl: (u?: string | null) => (u ? (u.startsWith('http') ? u : `https://api.example.com${u}`) : ''),
  getProductPreviewToken: async () => null,
  };
});
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => undefined,
  getRequestNoindex: async () => false,
  getRequestPathPrefix: async () => undefined,
  getRequestPathCountry: async () => null,
}));
vi.mock('@/lib/focusedStorefront.server', () => ({ requestFocusedStorefront: async () => state.focus }));
vi.mock('@/lib/productLinkCanonical.server', () => ({
  productLinkRewriter: async () => ({
    sections: async (s: unknown) => s,
    refs: async (s: unknown) => s,
    refSlug: () => null,
  }),
}));
vi.mock('@/lib/preloadSections', () => ({ preloadSectionData: async () => ({}) }));
vi.mock('@/themes/registry', () => ({ resolveTheme: () => ({ key: 'minimal' }) }));
vi.mock('@/themes/SectionRenderer', () => ({
  SectionRenderer: (): ReactNode => <div data-testid="sections" />,
}));
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/layout/ProductPreview', () => ({
  ProductPreviewBanner: () => <div data-testid="draft-banner" />,
}));
vi.mock('@/components/layout/FocusedBackCapture', () => ({ FocusedBackCapture: () => null }));
vi.mock('@/components/designer/DesignerSession', () => ({
  DesignerSessionProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/product/state/ProductPageState', () => ({
  ProductPageStateProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/product/ProductDetailClient', () => ({
  ProductDetailClient: () => <div data-testid="pdc" />,
}));
vi.mock('@/components/product/focused/FocusedProductLayout', () => ({
  FocusedProductLayout: () => <div data-testid="focused" />,
}));
vi.mock('@/themes/minimal/sections/product/blocks/ProductBlocksWarmup', () => ({ ProductBlocksWarmup: () => null }));
vi.mock('@/themes/minimal/sections/product/ProductPageMagicWarmup', () => ({ ProductPageMagicWarmup: () => null }));
// The slot itself is covered by AddToRequestSlot.test.tsx; here only where
// and with what the route renders it.
vi.mock('@/components/quoteRequest/AddToRequestSlot', () => ({
  AddToRequestSlot: (props: Record<string, unknown>) => (
    <div
      data-testid="quote-slot"
      data-store-slug={String(props.storeSlug)}
      data-product={String((props.product as { id?: string })?.id)}
      data-locale={String(props.locale)}
      data-currency={String(props.currency)}
      data-link-prefix={String(props.linkPrefix)}
      data-store-id={String((props.store as { id?: string } | null)?.id)}
    />
  ),
}));

import StoreProductDetailPage from './page';

const STORE = {
  id: '7a1d3c4e-0000-4000-8000-00000000aaaa',
  name: 'Demo Store',
  currency: 'SEK',
  custom_domain: 'shop.example.com',
  language_config: { primary_locale: 'sv', secondary_locales: [] },
};
const CATALOG_ON = {
  ...STORE,
  apps: { catalog_quote: { enabled: true, settings: { mode: 'catalog', price_visibility: 'public' } } },
};

const SIMPLE = {
  id: '3f0c1c1e-0b7e-4a57-9a53-000000000001',
  status: 'PUBLISHED',
  sku: 'TS-100',
  base_price: 399,
  translations: [{ locale: 'sv', title: 'Sample', slug: 'sample', description: '<p>Text</p>' }],
  images: [{ url: '/uploads/a.jpg' }],
  variants: [],
};
const WITH_VARIANTS = {
  ...SIMPLE,
  variants: [
    { id: '3f0c1c1e-0b7e-4a57-9a53-0000000000a1', sku: 'TS-100-S', price: 399, stock: 5, options: { Size: 'S' }, is_active: true },
    { id: '3f0c1c1e-0b7e-4a57-9a53-0000000000a2', sku: 'TS-100-M', price: 419, stock: 0, options: { Size: 'M' }, is_active: true },
    { id: '3f0c1c1e-0b7e-4a57-9a53-0000000000a3', sku: 'TS-100-L', price: 439, stock: 2, options: { Size: 'L' }, is_active: false },
  ],
};

const TEMPLATE = {
  snapshot: {
    sections: [
      { id: 'b1', section_key: 'product-buy', sort_order: 0, settings: {}, translations: [] },
      { id: 'b2', section_key: 'product-tabs', sort_order: 1, settings: {}, translations: [] },
    ],
  },
};
const FOCUS = { siteUrl: 'https://site.example/', siteHost: 'site.example' };

interface Scenario {
  name: string;
  product: Record<string, unknown>;
  template: unknown;
  focus: unknown;
  query: Record<string, string>;
}

const SCENARIOS: Scenario[] = [];
for (const [productName, product] of [['simple', SIMPLE], ['variants', WITH_VARIANTS]] as const) {
  for (const [templateName, template] of [['template', TEMPLATE], ['builtin', null]] as const) {
    SCENARIOS.push({ name: `${productName}/${templateName}`, product, template, focus: null, query: {} });
  }
}
SCENARIOS.push({ name: 'variants/template/lang', product: WITH_VARIANTS, template: TEMPLATE, focus: null, query: { lang: 'sv' } });
SCENARIOS.push({ name: 'variants/builtin/variant-url', product: WITH_VARIANTS, template: null, focus: null, query: { variant: WITH_VARIANTS.variants[1].id } });
SCENARIOS.push({ name: 'draft/template', product: { ...WITH_VARIANTS, status: 'DRAFT' }, template: TEMPLATE, focus: null, query: {} });
SCENARIOS.push({ name: 'variants/focused', product: WITH_VARIANTS, template: TEMPLATE, focus: FOCUS, query: {} });

async function render(scenario: Scenario, store: Record<string, unknown>) {
  state.store = store;
  state.product = scenario.product;
  state.template = scenario.template;
  state.focus = scenario.focus;
  recorder.calls = [];
  const element = await StoreProductDetailPage({
    params: Promise.resolve({ storeSlug: 'demo', slug: 'sample' }),
    searchParams: Promise.resolve(scenario.query),
  });
  return { html: renderToStaticMarkup(element), calls: JSON.parse(JSON.stringify(recorder.calls)) as unknown[][] };
}

type Baseline = Record<string, { html: string; calls: unknown[][] }>;
const baseline = (): Baseline => JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline;

const SLOT = /<div data-testid="quote-slot"[^>]*><\/div>/g;
const PRODUCT_LD = /<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"(?:Product|ProductGroup)"[\s\S]*?)<\/script>/;

/** The Product / ProductGroup JSON-LD of a rendered page. */
function productLd(html: string): Record<string, unknown> {
  const m = html.match(PRODUCT_LD);
  if (!m) throw new Error('no product JSON-LD');
  return JSON.parse(m[1]) as Record<string, unknown>;
}

beforeEach(() => {
  recorder.calls = [];
});

describe.runIf(RECORD)('record the baseline (unedited page only)', () => {
  it('writes the app-off HTML and reads of every scenario', async () => {
    const out: Baseline = {};
    for (const scenario of SCENARIOS) out[scenario.name] = await render(scenario, STORE);
    mkdirSync(dirname(BASELINE_FILE), { recursive: true });
    writeFileSync(BASELINE_FILE, `${JSON.stringify(out, null, 2)}\n`);
    expect(Object.keys(out)).toHaveLength(SCENARIOS.length);
  });
});

describe.skipIf(RECORD)('app off: the page of before the app', () => {
  it('has a recorded baseline for every scenario', () => {
    expect(existsSync(BASELINE_FILE)).toBe(true);
    expect(Object.keys(baseline()).sort()).toEqual(SCENARIOS.map((s) => s.name).sort());
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: identical HTML and identical API reads', async (_name, scenario) => {
    const recorded = baseline()[scenario.name];
    const now = await render(scenario, STORE);
    expect(now.html).toBe(recorded.html);
    expect(now.calls).toEqual(recorded.calls);
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: other apps, a disabled entry or a malformed block change nothing', async (_name, scenario) => {
    const recorded = baseline()[scenario.name];
    for (const apps of [{}, null, { invoices: { enabled: true } }, { catalog_quote: { enabled: false } }, { catalog_quote: true }, 'catalog_quote']) {
      const now = await render(scenario, { ...STORE, apps });
      expect(now.html).toBe(recorded.html);
      expect(now.calls).toEqual(recorded.calls);
    }
  });

  it('never renders the slot and keeps the offers of the JSON-LD', async () => {
    for (const scenario of SCENARIOS) {
      const { html } = await render(scenario, STORE);
      expect(html).not.toContain('quote-slot');
      const ld = productLd(html);
      expect(ld['@type'] === 'ProductGroup' ? JSON.stringify(ld.hasVariant) : JSON.stringify(ld)).toContain('"offers"');
    }
  });
});

describe.skipIf(RECORD)('app on', () => {
  const regular = SCENARIOS.filter((s) => !s.focus);

  it.each(regular.map((s) => [s.name, s] as const))('%s: no API read is added', async (_name, scenario) => {
    const off = await render(scenario, STORE);
    const on = await render(scenario, CATALOG_ON);
    expect(on.calls).toEqual(off.calls);
  });

  it.each(regular.map((s) => [s.name, s] as const))('%s: one slot, the last child of the page root', async (_name, scenario) => {
    const { html } = await render(scenario, CATALOG_ON);
    expect(html.match(SLOT)).toHaveLength(1);
    expect(html).toMatch(/<div data-testid="quote-slot"[^>]*><\/div><\/div>$/);
    const slot = html.match(SLOT)![0];
    expect(slot).toContain('data-store-slug="demo"');
    expect(slot).toContain(`data-product="${SIMPLE.id}"`);
    expect(slot).toContain('data-locale="sv"');
    expect(slot).toContain('data-currency="SEK"');
    expect(slot).toContain(`data-store-id="${STORE.id}"`);
    // The page's own link prefix: none on the primary locale, `/sv` when the URL carried it.
    expect(slot).toContain(`data-link-prefix="${scenario.query.lang ? '/sv' : ''}"`);
  });

  it.each(regular.map((s) => [s.name, s] as const))('%s: the Product JSON-LD has no offer; everything else is the app-off page', async (_name, scenario) => {
    const off = await render(scenario, STORE);
    const on = await render(scenario, CATALOG_ON);
    const ld = productLd(on.html);
    expect(ld['@type']).toBe('Product');
    expect(JSON.stringify(ld)).not.toContain('"offers"');
    expect(JSON.stringify(ld)).not.toContain('"price"');
    expect(ld.name).toBe('Sample');
    expect(ld.sku).toBe('TS-100');
    // Slot and product markup aside, not one byte differs.
    const strip = (html: string) => html.replace(SLOT, '').replace(PRODUCT_LD, '<script type="application/ld+json"></script>');
    expect(strip(on.html)).toBe(strip(off.html));
  });

  it('focused storefront layout: no slot (its page is a purchase step of another site)', async () => {
    const scenario = SCENARIOS.find((s) => s.focus)!;
    const { html } = await render(scenario, CATALOG_ON);
    expect(html).toContain('data-testid="focused"');
    expect(html).not.toContain('quote-slot');
  });
});
