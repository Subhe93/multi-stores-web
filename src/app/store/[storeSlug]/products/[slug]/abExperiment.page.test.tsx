import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// M181 on the product ROUTE (store app `ab_testing`):
//  - app off: no experiment read at all and the same HTML as before the
//    feature, whatever the API would answer;
//  - app on, no RUNNING experiment (null): no experiment node;
//  - RUNNING: the inert JSON element and the inline script are the first two
//    children of the page root, on the template page and the built-in page;
//  - never on a focused storefront or the owner's DRAFT preview;
//  - a preview link is read uncached with its token and is not indexable;
//  - a failed or hanging read gives the page without an experiment.
// The product components are stubbed.

const state = {
  store: {} as Record<string, unknown>,
  product: {} as Record<string, unknown>,
  template: null as unknown,
  focus: null as unknown,
  experiment: null as unknown,
  experimentFail: false,
  experimentHangs: false,
};

const getProductExperiment = vi.fn(async (..._args: unknown[]) => {
  if (state.experimentFail) throw new Error('503');
  if (state.experimentHangs) return new Promise(() => {});
  return state.experiment;
});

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
vi.mock('@/lib/api', () => ({
  API_URL: 'https://api.example.com/api',
  storefront: {
    getStore: async () => state.store,
    getProduct: async () => structuredClone(state.product),
    getPublishedProductTemplate: async () => state.template,
    getProductShippingRates: async () => null,
    getProductReviews: async () => null,
    getProductPageContent: async () => null,
    getProductExperiment: (...a: unknown[]) => getProductExperiment(...a),
  },
  resolveMediaUrl: (u?: string | null) => (u ? (u.startsWith('http') ? u : `https://api.example.com${u}`) : ''),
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

import StoreProductDetailPage, { generateMetadata } from './page';
import { AB_HEAD_SOURCE } from '@/lib/abTesting/headScript';
import { CONSENT_PURPOSE_VERSION } from '@/lib/consent';
import { PRODUCT_CONTENT_READ_TIMEOUT_MS } from '@/lib/productContent';

const STORE = {
  name: 'Demo Store',
  currency: 'SEK',
  custom_domain: 'shop.example.com',
  language_config: { primary_locale: 'sv', secondary_locales: [] },
};
const AB_ON = { ...STORE, apps: { ab_testing: { enabled: true } } };

const PRODUCT = {
  id: '3f0c1c1e-0b7e-4a57-9a53-000000000001',
  status: 'PUBLISHED',
  base_price: 399,
  translations: [{ locale: 'sv', title: 'Sample', slug: 'sample', description: '<p>Text</p>' }],
  images: [{ url: '/uploads/a.jpg' }],
  variants: [],
};

const TEMPLATE = {
  snapshot: {
    sections: [
      { id: 'b1', section_key: 'product-buy', sort_order: 0, settings: {}, translations: [] },
      { id: 'b2', section_key: 'product-tabs', sort_order: 1, settings: {}, translations: [] },
    ],
  },
};

const EXPERIMENT = {
  v: 1,
  id: '11111111-2222-4333-8444-555555555555',
  product_id: PRODUCT.id,
  split_b: 30,
  css: '[data-section-key="product-buy"]{--store-primary:#E11D48}',
  js: "ab.setText(ab.section('product-tabs') + ' h2', 'New heading');",
  targets: ['[data-section-key="product-buy"]', '[data-section-key="product-tabs"]'],
  consent: 'none',
  consent_pv: 0,
};
const TOKEN = 'ab'.repeat(32);

async function renderPage(query: Record<string, string | string[]> = {}) {
  const element = await StoreProductDetailPage({
    params: Promise.resolve({ storeSlug: 'demo', slug: 'sample' }),
    searchParams: Promise.resolve(query),
  });
  return renderToStaticMarkup(element);
}

/** The embedded payload of a rendered page, or null. */
function embedded(html: string): Record<string, unknown> | null {
  const m = html.match(/<script id="msab-data" type="application\/json">([\s\S]*?)<\/script>/);
  return m ? (JSON.parse(m[1]) as Record<string, unknown>) : null;
}

const TEMPLATES = [TEMPLATE, null];

beforeEach(() => {
  getProductExperiment.mockClear();
  state.store = AB_ON;
  state.product = PRODUCT;
  state.template = TEMPLATE;
  state.focus = null;
  state.experiment = EXPERIMENT;
  state.experimentFail = false;
  state.experimentHangs = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('app off', () => {
  beforeEach(() => {
    state.store = STORE;
  });

  it('makes no experiment request on any render path', async () => {
    for (const template of TEMPLATES) {
      state.template = template;
      await renderPage();
      // A value that is not a token is not a preview link.
      await renderPage({ ab_preview: 'abc' });
      await renderPage({ ab_preview: [TOKEN, TOKEN] });
    }
    state.focus = { siteUrl: 'https://site.example/', siteHost: 'site.example' };
    await renderPage();
    await renderPage({ ab_preview: TOKEN });
    expect(getProductExperiment).not.toHaveBeenCalled();
  });

  it('a well-formed preview token is read with the app off (available is enough for a preview)', async () => {
    const plain = await renderPage();
    // A token the API does not know: null, and the page is the plain page.
    state.experiment = null;
    expect(await renderPage({ ab_preview: TOKEN })).toBe(plain);
    expect(getProductExperiment).toHaveBeenCalledTimes(1);
    expect(getProductExperiment).toHaveBeenCalledWith('demo', 'sample', TOKEN);
    // The experiment of the token: the preview is embedded.
    state.experiment = { ...EXPERIMENT, preview: true };
    const html = await renderPage({ ab_preview: TOKEN });
    expect(embedded(html)!.preview).toBe(true);
  });

  it('the HTML has no experiment node and does not depend on what the API would answer', async () => {
    for (const template of TEMPLATES) {
      state.template = template;
      state.experiment = EXPERIMENT;
      const a = await renderPage();
      state.experiment = null;
      const b = await renderPage();
      // An `apps` block without the key is the same as no block at all.
      state.store = { ...STORE, apps: { invoices: { enabled: true } } };
      const c = await renderPage();
      // A disabled entry too.
      state.store = { ...STORE, apps: { ab_testing: { enabled: false } } };
      const d = await renderPage();
      state.store = STORE;
      expect(b).toBe(a);
      expect(c).toBe(a);
      expect(d).toBe(a);
      expect(a).not.toContain('msab');
    }
  });
});

describe('app on, no RUNNING experiment for the product', () => {
  it('one read with the product slug and no token; the HTML equals the app-off HTML', async () => {
    for (const template of TEMPLATES) {
      state.template = template;
      state.store = STORE;
      const off = await renderPage();
      state.store = AB_ON;
      state.experiment = null;
      getProductExperiment.mockClear();
      const on = await renderPage();
      expect(getProductExperiment).toHaveBeenCalledTimes(1);
      expect(getProductExperiment).toHaveBeenCalledWith('demo', 'sample', null);
      expect(on).toBe(off);
      expect(on).not.toContain('msab');
    }
  });

  it('a malformed answer renders nothing', async () => {
    for (const experiment of [{}, 'x', { ...EXPERIMENT, v: 2 }, { ...EXPERIMENT, id: 'nope' }, { ...EXPERIMENT, split_b: 0 }]) {
      state.experiment = experiment;
      expect(await renderPage()).not.toContain('msab');
    }
  });

  it('a failed read gives the page without an experiment', async () => {
    state.experimentFail = true;
    const html = await renderPage();
    expect(html).toContain('data-testid="sections"');
    expect(html).not.toContain('msab');
  });

  it('a read that never answers does not hold the page', async () => {
    vi.useFakeTimers();
    state.experimentHangs = true;
    const pending = renderPage();
    await vi.advanceTimersByTimeAsync(PRODUCT_CONTENT_READ_TIMEOUT_MS + 50);
    const html = await pending;
    expect(html).toContain('data-testid="sections"');
    expect(html).not.toContain('msab');
  });
});

describe('RUNNING experiment', () => {
  it('the JSON element and the inline script are the first two children of the page root', async () => {
    for (const template of TEMPLATES) {
      state.template = template;
      const html = await renderPage();
      expect(html).toMatch(/^<div[^>]*><script id="msab-data" type="application\/json">[^<]*<\/script><script id="msab-head">/);
      expect(html.match(/id="msab-data"/g)).toHaveLength(1);
      expect(html.match(/id="msab-head"/g)).toHaveLength(1);
      // The product markup comes after them.
      const marker = template ? 'data-testid="sections"' : 'data-testid="pdc"';
      expect(html.indexOf(marker)).toBeGreaterThan(html.indexOf('id="msab-head"'));
    }
  });

  it('embeds exactly the contract object, in the contract key order', async () => {
    const data = embedded(await renderPage())!;
    expect(Object.keys(data)).toEqual([
      'v', 'id', 'product_id', 'split_b', 'css', 'js', 'targets', 'consent', 'consent_pv', 'slug',
    ]);
    expect(data).toEqual({ ...EXPERIMENT, slug: 'demo' });
  });

  it('the inline script is the fixed source, not built from experiment data', async () => {
    const html = await renderPage();
    const m = html.match(/<script id="msab-head">([\s\S]*?)<\/script>/)!;
    expect(m[1]).toBe(AB_HEAD_SOURCE);
  });

  it('the rest of the page is the app-off page, byte for byte', async () => {
    for (const template of TEMPLATES) {
      state.template = template;
      const withExperiment = await renderPage();
      state.store = STORE;
      const off = await renderPage();
      state.store = AB_ON;
      const stripped = withExperiment.replace(
        /<script id="msab-data" type="application\/json">[\s\S]*?<\/script><script id="msab-head">[\s\S]*?<\/script>/,
        '',
      );
      expect(stripped).toBe(off);
    }
  });

  it('is the same HTML for every request (no visitor data on the server)', async () => {
    expect(await renderPage()).toBe(await renderPage({ utm_source: 'x' }));
  });

  it('css / js cannot close the element: </script and <!-- are escaped, the values survive', async () => {
    state.experiment = {
      ...EXPERIMENT,
      css: 'a::after{content:"</script><script>window.__pwned=1</script>"}',
      js: 'var s = "<!-- </SCRIPT> <script>";',
    };
    const html = await renderPage();
    const raw = html.match(/<script id="msab-data" type="application\/json">([\s\S]*?)<\/script><script id="msab-head">/)![1];
    expect(raw).not.toContain('<');
    expect(html).not.toContain('window.__pwned=1</script>');
    const data = embedded(html)!;
    expect(data.css).toBe((state.experiment as typeof EXPERIMENT).css);
    expect(data.js).toBe((state.experiment as typeof EXPERIMENT).js);
  });

  it('fields the API must never send are not embedded', async () => {
    state.experiment = { ...EXPERIMENT, name: 'Internal name', preview_token: TOKEN, visitor_salt: 'salt', status: 'RUNNING' };
    const html = await renderPage();
    expect(html).not.toContain('Internal name');
    expect(html).not.toContain(TOKEN);
    expect(html).not.toContain('visitor_salt');
  });

  it('consent required: the storefront consent version is filled in', async () => {
    state.experiment = { ...EXPERIMENT, consent: 'analytics' };
    const data = embedded(await renderPage())!;
    expect(data.consent).toBe('analytics');
    expect(data.consent_pv).toBe(CONSENT_PURPOSE_VERSION);
  });
});

describe('never on these pages', () => {
  it('focused storefront: no read and no node, with the focused layout or the template', async () => {
    state.focus = { siteUrl: 'https://site.example/', siteHost: 'site.example' };
    const html = await renderPage();
    expect(html).toContain('data-testid="focused"');
    expect(html).not.toContain('msab');
    // A designer product falls through to the template path of a focused store.
    state.product = { ...PRODUCT, designer: { enabled: true } };
    expect(await renderPage()).not.toContain('msab');
    expect(getProductExperiment).not.toHaveBeenCalled();
  });

  it("the owner's DRAFT product preview: no node", async () => {
    state.product = { ...PRODUCT, status: 'DRAFT' };
    for (const template of TEMPLATES) {
      state.template = template;
      const html = await renderPage();
      expect(html).toContain('data-testid="draft-banner"');
      expect(html).not.toContain('msab');
    }
  });
});

describe('preview link', () => {
  it('passes a well-formed token to the read and embeds preview: true last', async () => {
    state.experiment = { ...EXPERIMENT, preview: true };
    const html = await renderPage({ ab_preview: TOKEN });
    expect(getProductExperiment).toHaveBeenCalledWith('demo', 'sample', TOKEN);
    const data = embedded(html)!;
    expect(data.preview).toBe(true);
    expect(Object.keys(data).pop()).toBe('preview');
    // The token itself is not in the page.
    expect(html).not.toContain(TOKEN);
  });

  it('a malformed or repeated token is the normal read', async () => {
    for (const value of ['abc', `${TOKEN}0`, [TOKEN, TOKEN]]) {
      getProductExperiment.mockClear();
      await renderPage({ ab_preview: value });
      expect(getProductExperiment).toHaveBeenCalledWith('demo', 'sample', null);
    }
  });

  it('is not indexable; a page without the parameter keeps its robots metadata', async () => {
    const meta = (query: Record<string, string>) =>
      generateMetadata({
        params: Promise.resolve({ storeSlug: 'demo', slug: 'sample' }),
        searchParams: Promise.resolve(query),
      });
    expect((await meta({ ab_preview: TOKEN })).robots).toEqual({ index: false, follow: false });
    // Only a well-formed token makes a preview link.
    expect(await meta({ ab_preview: '' })).not.toHaveProperty('robots');
    expect(await meta({ ab_preview: 'abc' })).not.toHaveProperty('robots');
    expect(await meta({})).not.toHaveProperty('robots');
  });
});
