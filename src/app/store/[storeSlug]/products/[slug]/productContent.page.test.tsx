import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// M180 on the product ROUTE (store app `product_content`):
//  - app off, or a focused storefront: no content read at all and the same
//    HTML as before the feature;
//  - app on: one read with the product read's arguments; content is placed
//    in the published template (at the slot, else at the end) and goes
//    through the link rewriter and the preload with the template sections;
//  - a product with content on a monolith template gets its reviews
//    appended after the content (decision D1); without content they stay
//    inline;
//  - no published template: the built-in page, content ignored.
// The product components are stubbed; what they receive is recorded.

interface Sec {
  id: string;
  section_key: string;
  sort_order: number;
  parent_id?: string | null;
  settings: Record<string, unknown>;
  translations: unknown[];
}

const state = {
  store: {} as Record<string, unknown>,
  product: {} as Record<string, unknown>,
  template: null as unknown,
  focus: null as unknown,
  content: null as unknown,
  contentFail: false,
  // The content read never answers (a lock wait, a very large snapshot).
  contentHangs: false,
};

const getProductReviews = vi.fn(async () => REVIEWS);
const getProductPageContent = vi.fn(async (..._args: unknown[]) => {
  if (state.contentFail) throw new Error('503');
  if (state.contentHangs) return new Promise(() => {});
  return state.content;
});
const seen = {
  products: [] as Record<string, unknown>[],
  sectionProduct: null as Record<string, unknown> | null,
  sections: null as Sec[] | null,
  rewritten: undefined as Sec[] | undefined,
  preloaded: null as Sec[] | null,
};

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
  storefront: {
    getStore: async () => state.store,
    getProduct: async () => structuredClone(state.product),
    getPublishedProductTemplate: async () => state.template,
    getProductShippingRates: async () => null,
    getProductReviews: () => getProductReviews(),
    getProductPageContent: (...a: unknown[]) => getProductPageContent(...a),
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
    sections: async (s: unknown) => {
      seen.rewritten = s as Sec[] | undefined;
      return s;
    },
    refs: async (s: unknown) => s,
    refSlug: () => null,
  }),
}));
vi.mock('@/lib/preloadSections', () => ({
  preloadSectionData: async (_slug: string, sections: Sec[]) => {
    seen.preloaded = sections;
    return {};
  },
}));
vi.mock('@/themes/registry', () => ({ resolveTheme: () => ({ key: 'minimal' }) }));
vi.mock('@/themes/SectionRenderer', () => ({
  SectionRenderer: (p: { product: Record<string, unknown>; sections: Sec[] }): ReactNode => {
    seen.sectionProduct = p.product;
    seen.sections = p.sections;
    return <div data-testid="sections" data-order={p.sections.map((x) => x.id).join(',')} />;
  },
}));
vi.mock('@/hooks/useMarket', () => ({ MarketPathsRegistrar: () => null }));
vi.mock('@/components/layout/ProductPreview', () => ({ ProductPreviewBanner: () => null }));
vi.mock('@/components/layout/FocusedBackCapture', () => ({ FocusedBackCapture: () => null }));
vi.mock('@/components/designer/DesignerSession', () => ({
  DesignerSessionProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/product/state/ProductPageState', () => ({
  ProductPageStateProvider: ({ product, children }: { product: Record<string, unknown>; children: ReactNode }) => {
    seen.products.push(product);
    return <>{children}</>;
  },
  // The reviews pagination reads the state (M183 B3); no state here.
  useOptionalProductPageState: () => null,
}));
vi.mock('@/components/product/ProductDetailClient', () => ({
  ProductDetailClient: ({ product }: { product: Record<string, unknown> }) => {
    seen.products.push(product);
    return <div data-testid="pdc" />;
  },
}));
vi.mock('@/components/product/focused/FocusedProductLayout', () => ({
  FocusedProductLayout: () => <div data-testid="focused" />,
}));
vi.mock('@/themes/minimal/sections/product/blocks/ProductBlocksWarmup', () => ({ ProductBlocksWarmup: () => null }));
vi.mock('@/themes/minimal/sections/product/ProductPageMagicWarmup', () => ({ ProductPageMagicWarmup: () => null }));

import StoreProductDetailPage from './page';
import { PRODUCT_CONTENT_READ_TIMEOUT_MS } from '@/lib/productContent';

const STORE = {
  name: 'Demo Store',
  currency: 'SEK',
  custom_domain: 'shop.example.com',
  language_config: { primary_locale: 'sv', secondary_locales: [] },
};
const CONTENT_ON = { ...STORE, apps: { product_content: { enabled: true } } };
const BOTH_ON = { ...STORE, apps: { product_content: { enabled: true }, reviews: { enabled: true } } };
const REVIEWS_ON = { ...STORE, apps: { reviews: { enabled: true } } };

const PRODUCT = {
  id: '3f0c1c1e-0b7e-4a57-9a53-000000000001',
  status: 'PUBLISHED',
  base_price: 399,
  translations: [{ locale: 'sv', title: 'Halsband', slug: 'halsband', description: '<p>Fin</p>' }],
  images: [{ url: '/uploads/a.jpg' }],
  variants: [],
};

const REVIEWS = {
  summary: { average: 4.6, count: 12, distribution: { '1': 0, '2': 0, '3': 1, '4': 3, '5': 8 } },
  items: [
    {
      id: 'r1',
      rating: 5,
      title: 'Bra',
      body: 'Snabb leverans.',
      display_name: 'A. S.',
      locale: 'sv',
      verified: true,
      published_at: '2026-11-20T10:12:00.000Z',
      reply: null,
    },
  ],
  page: 1,
  total: 12,
  total_pages: 2,
};

const sec = (id: string, section_key: string, sort_order: number, extra: Partial<Sec> = {}): Sec => ({
  id,
  section_key,
  sort_order,
  settings: {},
  translations: [],
  ...extra,
});

const MONOLITH = { snapshot: { sections: [sec('m1', 'product-page', 0), sec('m2', 'featured-products', 1)] } };
const MONOLITH_WITH_SLOT = {
  snapshot: { sections: [sec('m1', 'product-page', 0), sec('slot', 'product-content', 1), sec('m2', 'featured-products', 2)] },
};
const BLOCKS_WITH_SLOT = {
  snapshot: { sections: [sec('b1', 'product-buy', 0), sec('slot', 'product-content', 1), sec('b2', 'product-tabs', 2)] },
};

const CONTENT = {
  id: 'page-1',
  published_at: '2026-12-01T08:00:00.000Z',
  sections: [
    sec('c1', 'rich-text', 0, { settings: { heading_level: 'h1' } }),
    sec('c2', 'faq-list', 1),
    // Never rendered: outside the allow-list.
    sec('c3', 'hero-banner', 2),
  ],
};

async function renderPage(query: Record<string, string | string[]> = {}) {
  seen.products = [];
  seen.sectionProduct = null;
  seen.sections = null;
  seen.rewritten = undefined;
  seen.preloaded = null;
  const element = await StoreProductDetailPage({
    params: Promise.resolve({ storeSlug: 'demo', slug: 'halsband' }),
    searchParams: Promise.resolve(query),
  });
  return renderToStaticMarkup(element);
}

const order = () => (seen.sections ?? []).map((s) => s.id);
const reviewsSlot = () => (seen.sectionProduct as { reviews?: { slot: string } } | null)?.reviews?.slot;

beforeEach(() => {
  getProductReviews.mockClear();
  getProductPageContent.mockClear();
  state.store = STORE;
  state.product = PRODUCT;
  state.template = MONOLITH;
  state.focus = null;
  state.content = CONTENT;
  state.contentFail = false;
  state.contentHangs = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('app off', () => {
  it('makes no content request on any render path', async () => {
    for (const template of [MONOLITH, MONOLITH_WITH_SLOT, BLOCKS_WITH_SLOT, null]) {
      state.template = template;
      await renderPage();
    }
    state.focus = { siteUrl: 'https://site.example/', siteHost: 'site.example' };
    await renderPage();
    expect(getProductPageContent).not.toHaveBeenCalled();
  });

  it('the HTML does not depend on the content the API would answer', async () => {
    for (const template of [MONOLITH, BLOCKS_WITH_SLOT, null]) {
      state.template = template;
      state.content = CONTENT;
      const a = await renderPage();
      state.content = null;
      const b = await renderPage();
      // An `apps` block without the key is the same as no block at all.
      state.store = { ...STORE, apps: { invoices: { enabled: true } } };
      const c = await renderPage();
      state.store = STORE;
      expect(b).toBe(a);
      expect(c).toBe(a);
    }
  });

  it('a template without a slot reaches the renderer untouched (same rows, same order)', async () => {
    await renderPage();
    expect(seen.sections).toBe(MONOLITH.snapshot.sections);
    expect(seen.rewritten).toBe(MONOLITH.snapshot.sections);
  });

  it('a slot in the template is dropped and nothing else changes', async () => {
    state.template = MONOLITH_WITH_SLOT;
    const withSlot = await renderPage();
    expect(order()).toEqual(['m1', 'm2']);
    expect(seen.sections![0]).toBe(MONOLITH_WITH_SLOT.snapshot.sections[0]);
    state.template = MONOLITH;
    expect(withSlot).toBe(await renderPage());
  });

  it('reviews stay inline on a monolith template', async () => {
    state.store = REVIEWS_ON;
    const html = await renderPage();
    expect(getProductPageContent).not.toHaveBeenCalled();
    expect(reviewsSlot()).toBe('inline');
    expect(html).not.toContain('data-product-reviews');
  });
});

describe('focused storefront', () => {
  beforeEach(() => {
    state.store = BOTH_ON;
    state.focus = { siteUrl: 'https://site.example/', siteHost: 'site.example' };
  });

  it('makes no content request, with the focused layout or the template', async () => {
    const html = await renderPage();
    expect(html).toContain('data-testid="focused"');
    // A designer product falls through to the template path of a focused store.
    state.product = { ...PRODUCT, designer: { enabled: true } };
    await renderPage();
    expect(getProductPageContent).not.toHaveBeenCalled();
    if (seen.sections) expect(order()).not.toContain('c1');
  });

  it('renders the same HTML as with the app off', async () => {
    const on = await renderPage();
    state.store = REVIEWS_ON;
    expect(await renderPage()).toBe(on);
  });
});

describe('app on', () => {
  beforeEach(() => {
    state.store = CONTENT_ON;
  });

  it('reads once, with the slug, locale and market of the product read', async () => {
    await renderPage();
    expect(getProductPageContent).toHaveBeenCalledTimes(1);
    expect(getProductPageContent).toHaveBeenCalledWith('demo', 'halsband', 'sv', undefined);
  });

  it('no slot: the content sits under the product, above the products row', async () => {
    await renderPage();
    expect(order()).toEqual(['m1', 'c1', 'c2', 'm2']);
    expect(seen.sections!.map((s) => s.sort_order)).toEqual([0, 1, 2, 3]);
  });

  it('a slot: the content takes its place', async () => {
    state.template = BLOCKS_WITH_SLOT;
    await renderPage();
    expect(order()).toEqual(['b1', 'c1', 'c2', 'b2']);
    expect(seen.sections!.some((s) => s.section_key === 'product-content')).toBe(false);
  });

  it('content passes the link rewriter and the preload together with the template', async () => {
    await renderPage();
    expect(seen.rewritten!.map((s) => s.id)).toEqual(['m1', 'c1', 'c2', 'm2']);
    expect(seen.preloaded!.map((s) => s.id)).toEqual(['m1', 'c1', 'c2', 'm2']);
  });

  it('an h1 choice in content reaches the renderer as h2', async () => {
    await renderPage();
    expect(seen.sections!.find((s) => s.id === 'c1')!.settings).toEqual({ heading_level: 'h2' });
  });

  it('no content, an empty answer, an unusable answer or a failed read: the page of the app being off', async () => {
    state.store = STORE;
    const off = await renderPage();
    state.store = CONTENT_ON;
    for (const content of [null, { id: 'p', sections: [] }, { id: 'p', sections: [sec('x', 'hero-banner', 0)] }, 'junk']) {
      state.content = content;
      expect(await renderPage()).toBe(off);
      expect(seen.sections).toBe(MONOLITH.snapshot.sections);
    }
    state.content = CONTENT;
    state.contentFail = true;
    expect(await renderPage()).toBe(off);
    expect(order()).toEqual(['m1', 'm2']);
  });

  it('a content read slower than the time limit: the page renders without content', async () => {
    state.store = STORE;
    const off = await renderPage();
    state.store = CONTENT_ON;
    state.contentHangs = true;
    vi.useFakeTimers();
    let html: string | null = null;
    const rendering = renderPage().then((out) => {
      html = out;
    });
    // The page waits for the read up to the limit, not longer.
    await vi.advanceTimersByTimeAsync(PRODUCT_CONTENT_READ_TIMEOUT_MS - 1);
    expect(html).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await rendering;
    expect(getProductPageContent).toHaveBeenCalledTimes(1);
    expect(html).toBe(off);
    expect(order()).toEqual(['m1', 'm2']);
  });

  it('a slow content read on a reviews store keeps the reviews inline', async () => {
    state.store = BOTH_ON;
    state.contentHangs = true;
    vi.useFakeTimers();
    const rendering = renderPage();
    await vi.advanceTimersByTimeAsync(PRODUCT_CONTENT_READ_TIMEOUT_MS);
    await rendering;
    expect(reviewsSlot()).toBe('inline');
  });

  it('no published template: the built-in page, content ignored', async () => {
    for (const template of [null, { snapshot: { sections: [] } }, { snapshot: { sections: [sec('slot', 'product-content', 0)] } }]) {
      state.template = template;
      const html = await renderPage();
      expect(html).toContain('data-testid="pdc"');
      expect(html).not.toContain('data-testid="sections"');
      expect(seen.sections).toBeNull();
    }
    state.store = STORE;
    state.template = null;
    const off = await renderPage();
    state.store = CONTENT_ON;
    expect(await renderPage()).toBe(off);
  });

  it('the Product JSON-LD and the provider product do not change with content', async () => {
    const ld = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => m[1]);
    const withContent = await renderPage();
    const product = structuredClone(seen.products.at(-1));
    state.content = null;
    const without = await renderPage();
    expect(ld(withContent)).toEqual(ld(without));
    expect(ld(withContent).length).toBeGreaterThan(0);
    expect(seen.products.at(-1)).toEqual(product);
  });
});

describe('app on, reviews on (decision D1)', () => {
  beforeEach(() => {
    state.store = BOTH_ON;
  });

  it('monolith template with content: reviews are appended after the template', async () => {
    const html = await renderPage();
    expect(order()).toEqual(['m1', 'c1', 'c2', 'm2']);
    expect(reviewsSlot()).toBe('append');
    expect(html.match(/data-product-reviews/g) ?? []).toHaveLength(1);
    expect(html.indexOf('data-product-reviews')).toBeGreaterThan(html.indexOf('data-testid="sections"'));
  });

  it('monolith template with a slot and content: same rule', async () => {
    state.template = MONOLITH_WITH_SLOT;
    const html = await renderPage();
    expect(order()).toEqual(['m1', 'c1', 'c2', 'm2']);
    expect(reviewsSlot()).toBe('append');
    expect(html.match(/data-product-reviews/g) ?? []).toHaveLength(1);
  });

  it('monolith template without content: reviews inline as today', async () => {
    for (const content of [null, { id: 'p', sections: [] }, { id: 'p', sections: [sec('x', 'hero-banner', 0)] }]) {
      state.content = content;
      const html = await renderPage();
      expect(reviewsSlot()).toBe('inline');
      expect(html).not.toContain('data-product-reviews');
    }
    state.content = CONTENT;
    state.contentFail = true;
    await renderPage();
    expect(reviewsSlot()).toBe('inline');
  });

  it('block template: reviews appended with or without content', async () => {
    state.template = BLOCKS_WITH_SLOT;
    await renderPage();
    expect(reviewsSlot()).toBe('append');
    state.content = null;
    await renderPage();
    expect(reviewsSlot()).toBe('append');
  });

  it('the reviews JSON-LD is the same with and without content', async () => {
    const ld = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => m[1]);
    const withContent = ld(await renderPage());
    state.content = null;
    expect(ld(await renderPage())).toEqual(withContent);
    expect(withContent.join('')).toContain('aggregateRating');
  });
});
