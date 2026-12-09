import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A store WITHOUT the `catalog_quote` app that somehow has one of the catalog
// sections on its product template (plans/namez-business/PHASE7-DESIGN.md,
// sections 4.2 and 5.1: the pages API stores any section key). Each section
// must then output nothing: no element, no request, nothing stored, the cart
// context not even read.

const harness = vi.hoisted(() => ({ state: null as unknown, cartReads: 0 }));

// The lazy boundary is the real components here, so the full path from the
// section definition to the client block is rendered.
vi.mock('./lazyCatalog', async () => {
  const mod = await import('./catalogSections.client');
  const header = await import('./catalogHeader.client');
  return {
    CatalogGridLazy: mod.CatalogGrid,
    CatalogTiersLazy: mod.CatalogTierTable,
    CatalogFactsLazy: mod.CatalogFacts,
    CatalogVersionsLazy: mod.CatalogVersions,
    CatalogHeaderSearchLazy: header.CatalogHeaderSearch,
    CatalogBasketButtonLazy: header.CatalogBasketButton,
  };
});
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/hooks/useCart', () => ({
  useCart: () => {
    harness.cartReads += 1;
    return { storeId: '7a1d3c4e-0000-4000-8000-00000000aaaa' };
  },
}));
vi.mock('@/components/product/state/ProductPageState', () => ({ useOptionalProductPageState: () => harness.state }));

import type { ProductContext, SectionRenderProps } from '@/themes/types';
import type { StorefrontApps } from '@/lib/storeApps';
import { catalogQuoteSections } from './registry';
import { APPS_ON, makeState, PRODUCT_ID, Providers } from './__fixtures__/catalogFixture';

const fetchMock = vi.fn();

const props = (over: Partial<SectionRenderProps> = {}): SectionRenderProps => ({
  settings: {},
  content: {},
  locale: 'sv',
  primaryLocale: 'sv',
  storeSlug: 'demo',
  product: { id: PRODUCT_ID, base_price: 70, translations: [], images: [] } as ProductContext,
  builderPreview: false,
  ...over,
});

const OFF: (StorefrontApps | null | undefined)[] = [
  {},
  null,
  undefined,
  { supplier_sync: { enabled: true } },
  { product_layout: { enabled: true }, reviews: { enabled: true } },
  { catalog_quote: { enabled: false } as unknown as StorefrontApps['catalog_quote'] },
];

beforeEach(() => {
  window.localStorage.clear();
  harness.state = makeState();
  harness.cartReads = 0;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  delete document.documentElement.dataset.catalogGrid;
});

/** The header gets the store context (with the same apps) as the store layout passes it. */
const contextOf = (key: string, apps: StorefrontApps | null | undefined): Partial<SectionRenderProps> =>
  key === 'catalog-header'
    ? { storeContext: { storeName: 'Demo', logoUrl: '/uploads/logo.png', primaryLocale: 'sv', secondaryLocales: [], pages: [], menus: [], ...(apps ? { apps } : null) } }
    : {};

describe('the catalog sections with the app off', () => {
  it('covers the five sections of the app', () => {
    expect(Object.keys(catalogQuoteSections).sort()).toEqual(['catalog-facts', 'catalog-grid', 'catalog-header', 'catalog-tiers', 'catalog-versions']);
  });

  for (const [key, def] of Object.entries(catalogQuoteSections)) {
    it(`${key}: empty output on the server and in the browser, no request, nothing stored`, async () => {
      const Section = def.Component;
      for (const apps of OFF) {
        const html = renderToStaticMarkup(
          <Providers apps={apps}>
            <Section {...props(contextOf(key, apps))} />
          </Providers>,
        );
        expect(html, JSON.stringify(apps)).toBe('');
        const { container, unmount } = render(
          <Providers apps={apps}>
            <Section {...props(contextOf(key, apps))} />
          </Providers>,
        );
        await act(async () => undefined);
        expect(container.innerHTML, JSON.stringify(apps)).toBe('');
        unmount();
      }
      // Also in the builder preview and without a product.
      for (const over of [{ builderPreview: true }, { product: undefined }, { builderPreview: true, product: undefined }]) {
        const { container, unmount } = render(
          <Providers apps={{}}>
            <Section {...props({ ...over, ...contextOf(key, {}) })} />
          </Providers>,
        );
        expect(container.innerHTML).toBe('');
        unmount();
      }
      expect(fetchMock).not.toHaveBeenCalled();
      expect(window.localStorage.length).toBe(0);
      expect(harness.cartReads).toBe(0);
      expect(document.documentElement.dataset.catalogGrid).toBeUndefined();
    });
  }

  it('the same sections do render for a store with the app (the test would notice a broken harness)', () => {
    for (const key of ['catalog-grid', 'catalog-tiers']) {
      const Section = catalogQuoteSections[key].Component;
      const { container, unmount } = render(
        <Providers apps={APPS_ON}>
          <Section {...props()} />
        </Providers>,
      );
      expect(container.innerHTML, key).not.toBe('');
      unmount();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('what a section hands to its client block', () => {
  it('only its own group of texts, never the whole product', () => {
    const seen: Record<string, Record<string, unknown>> = {};
    for (const [key, def] of Object.entries(catalogQuoteSections).filter(([, d]) => d.schema.category === 'product')) {
      // The wrapper is a plain function: its element shows the props it passes on.
      const element = (def.Component as (p: SectionRenderProps) => { props: Record<string, unknown> })(props({ pathPrefix: '/sv' }));
      seen[key] = element.props;
      expect('product' in element.props, key).toBe(false);
      expect(element.props.hasProduct, key).toBe(true);
      expect(element.props.pathPrefix, key).toBe('/sv');
    }
    expect(Object.keys(seen['catalog-grid'].labels as object).sort()).toEqual(['drawer', 'grid']);
    expect((seen['catalog-tiers'].labels as { title: string }).title).toBe('Mängdrabatter');
    expect((seen['catalog-facts'].labels as { title: string }).title).toBe('Produktfakta');
    expect((seen['catalog-versions'].labels as { title: string }).title).toBe('Andra modeller');
    expect(seen['catalog-grid'].vat).toEqual({ excl: 'exkl. moms', incl: 'inkl. moms' });
    // Props the renderer did not pass are not invented.
    const bare = (catalogQuoteSections['catalog-facts'].Component as (p: SectionRenderProps) => { props: Record<string, unknown> })(
      props({ builderPreview: undefined, product: undefined }),
    );
    expect('pathPrefix' in bare.props).toBe(false);
    expect('builderPreview' in bare.props).toBe(false);
    expect(bare.props.hasProduct).toBe(false);
  });
});
