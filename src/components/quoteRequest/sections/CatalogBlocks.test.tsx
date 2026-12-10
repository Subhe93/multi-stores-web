import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Tier table, product facts and other versions of a catalog product page
// (store app `catalog_quote`, plans/namez-business/PHASE7-DESIGN.md,
// sections 5.4 to 5.6 and 9): full data, partial data, no data (nothing
// rendered), and nothing at all with the app off.

const harness = vi.hoisted(() => ({ state: null as unknown, facts: vi.fn() }));

vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ storeId: '7a1d3c4e-0000-4000-8000-00000000aaaa' }) }));
vi.mock('@/components/product/state/ProductPageState', () => ({ useOptionalProductPageState: () => harness.state }));
vi.mock('@/lib/supplierGo/api', () => ({ fetchSupplierFacts: (...args: unknown[]) => harness.facts(...args) }));

import { formatPrice } from '@/lib/format';
import { resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import type { SupplierFacts } from '@/lib/supplierGo/api';
import { resetSupplierFactsForTest } from '@/lib/supplierGo/useSupplierFacts';
import type { StorefrontApps } from '@/lib/storeApps';
import { CatalogFacts, collectFacts } from './CatalogFacts.client';
import { CatalogGrid } from './CatalogGrid.client';
import { CatalogTierTable, tierBasePrice } from './CatalogTierTable.client';
import { CatalogVersions, versionLabel } from './CatalogVersions.client';
import { catalogLiveBand } from './gridStore';
import { APPS_ON, appsWith, baseProps, makeState, plain, PRODUCT_ID, Providers, vid, type FixtureState } from './__fixtures__/catalogFixture';

const labels = loadQuoteLabels('sv');
const vat = { excl: labels.basket.exclVat, incl: labels.basket.inclVat };
const sek = (amount: number) => plain(formatPrice(amount, 'SEK', 'sv'));
const SUPPLIER_ON: StorefrontApps = { supplier_sync: { enabled: true } };

const FACTS: SupplierFacts = {
  model_code: 'CA6502',
  brand: 'Roly',
  composition: '100 % bomull, 160 g/m²',
  care: 'Maskintvätt 40°',
  weight: { min: 160, max: 160 },
  pack_size: { min: 50, max: 100 },
  standards: ['OEKO-TEX Standard 100'],
  size_chart: ['/uploads/charts/ca6502.png'],
  variants: [{ variant_id: vid('Svart', 'XS'), article: 'CA6502-02-1' }],
  versions: [
    { slug: 'beagle-dam', title: 'Beagle Dam', gender: 'WOMEN', image_url: '/uploads/p/beagle-dam.jpg' },
    { slug: 'beagle-barn', title: 'Beagle Barn', gender: 'kids', image_url: null },
    { slug: 'beagle-long', title: 'Beagle långärmad', gender: 'long-sleeve', image_url: null },
  ],
};

const attribute = (name: string, value: unknown, label = name) => ({ id: `a-${name}`, value, template: { name, type: 'TEXT', translations: [{ locale: 'sv', label }] } });

function setState(state: FixtureState | null) {
  harness.state = state;
}

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  resetSupplierFactsForTest();
  harness.facts.mockReset();
  harness.facts.mockResolvedValue(null);
  catalogLiveBand.set(PRODUCT_ID, null);
  setState(makeState());
});

const flush = () => act(async () => undefined);

// ── Tier table ───────────────────────────────────────────────────────────────

describe('catalog-tiers', () => {
  const tiers = (apps: StorefrontApps | null = APPS_ON, over: Record<string, unknown> = {}) =>
    render(
      <Providers apps={apps}>
        <CatalogTierTable {...baseProps} {...over} labels={labels.tiers} vat={vat} />
      </Providers>,
    );
  const cells = () => [...document.querySelectorAll('[data-catalog-tiers] tbody tr')].map((tr) => [...tr.children].map((td) => plain(td.textContent)));

  it('a real table: caption, column headers, one row per band with its unit price', () => {
    tiers();
    const table = screen.getByRole('table', { name: 'Mängdrabatter' });
    expect([...table.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Antal st', 'Rabatt', 'Styckpris']);
    // The model has two listed prices (70 and 79): the lowest, marked "from".
    expect(cells()).toEqual([
      ['1-7', 'Ordinarie pris', `från ${sek(70)}`],
      ['8-23', '-10 %', `från ${sek(63)}`],
      ['24-71', '-20 %', `från ${sek(56)}`],
      ['72-143', '-25 %', `från ${sek(53)}`],
      ['144+', '-30 %', `från ${sek(49)}`],
    ]);
    expect(table.querySelectorAll('tbody th[scope="row"]')).toHaveLength(5);
    expect(document.querySelector('[data-catalog-tiers] .cq-note')?.textContent).toBe('Styckpris för plagg utan tryck. Exkl. moms.');
    expect(document.querySelector('[data-current]')).toBeNull();
  });

  it('the price follows the page selection: one exact variant has no "from"', () => {
    setState(makeState({ optionSelections: { Färg: 'Svart', Storlek: '4XL' } }));
    tiers();
    expect(cells().map((row) => row[2])).toEqual([sek(79), sek(72), sek(64), sek(60), sek(56)]);
  });

  it('a partial selection: the lowest price among the matching variants', () => {
    expect(tierBasePrice(makeState().variants, { Färg: 'Röd' })).toEqual({ price: 70, from: true });
    expect(tierBasePrice(makeState().variants, { Storlek: '3XL' })).toEqual({ price: 79, from: false });
    expect(tierBasePrice(makeState().variants, { Färg: 'Finns inte' })).toEqual({ price: 70, from: true });
    expect(tierBasePrice([{ price: 0 }, { price: 50, is_active: false }], {})).toBeNull();
  });

  it('no positive price: the price column is left out', () => {
    const state = makeState();
    state.variants = state.variants.map((v) => ({ ...v, price: 0 }));
    setState(state);
    tiers();
    expect([...document.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Antal st', 'Rabatt']);
    expect(cells()[1]).toEqual(['8-23', '-10 %']);
  });

  it('no bands: nothing is rendered', () => {
    expect(tiers(appsWith({ tiers: [] })).container.innerHTML).toBe('');
    expect(tiers(appsWith({ tiers: 'broken' })).container.innerHTML).toBe('');
  });

  it('the heading and the note can be replaced; the heading can be hidden', () => {
    tiers(APPS_ON, { content: { heading: 'Volymrabatt', note: 'Tryck tillkommer.' }, settings: { show_heading: false } });
    expect(screen.getByRole('table', { name: 'Volymrabatt' }).querySelector('caption')?.className).toBe('cq-sr');
    expect(document.querySelector('.cq-note')?.textContent).toBe('Tryck tillkommer. Exkl. moms.');
  });

  it('marks the band the grid of the same page is in, in words too', () => {
    render(
      <Providers apps={APPS_ON}>
        <CatalogGrid {...baseProps} labels={{ grid: labels.grid, drawer: labels.drawer }} vat={vat} />
        <CatalogTierTable {...baseProps} labels={labels.tiers} vat={vat} />
      </Providers>,
    );
    expect(document.querySelector('[data-current]')).toBeNull();
    fireEvent.change(screen.getByLabelText('Antal, Svart XS'), { target: { value: '8' } });
    const current = document.querySelector('[data-current]')!;
    expect(current.getAttribute('data-cq-tier')).toBe('8-23');
    expect(current.getAttribute('aria-current')).toBe('true');
    expect(current.querySelector('.cq-tiers-current')?.textContent).toBe('ditt antal');
    fireEvent.change(screen.getByLabelText('Antal, Svart XS'), { target: { value: '80' } });
    expect(document.querySelectorAll('[data-current]')).toHaveLength(1);
    expect(document.querySelector('[data-current]')!.getAttribute('data-cq-tier')).toBe('72-143');
    // The table and the grid show the same unit price for the same band.
    expect(plain(document.querySelector(`[data-cq-row="${vid('Svart', 'XS')}"] [data-cq-unit]`)?.textContent)).toBe(sek(53));
  });
});

// ── Product facts ────────────────────────────────────────────────────────────

describe('catalog-facts', () => {
  const facts = (apps: StorefrontApps | null = APPS_ON, over: Record<string, unknown> = {}) =>
    render(
      <Providers apps={apps}>
        <CatalogFacts {...baseProps} {...over} labels={labels.facts} />
      </Providers>,
    );
  const list = () => [...document.querySelectorAll('[data-cq-fact]')].map((el) => [el.getAttribute('data-cq-fact'), el.querySelector('dt')?.textContent, el.querySelector('dd')?.textContent]);

  it('full supplier data: one list in a fixed order, and the size chart from our own storage', async () => {
    harness.facts.mockResolvedValue(FACTS);
    facts(appsWith({}, SUPPLIER_ON));
    // Before the read answers there is nothing to show.
    expect(document.querySelector('[data-catalog-facts]')).toBeNull();
    await flush();
    expect(harness.facts).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Produktfakta' })).toBeTruthy();
    expect(list().slice(0, 7)).toEqual([
      ['article', 'Artikelnummer', 'CA6502'],
      ['brand', 'Varumärke', 'Roly'],
      ['composition', 'Material och sammansättning', '100 % bomull, 160 g/m²'],
      ['weight', 'Vikt', '160'],
      ['packSize', 'Förpackning', '50–100 st per förpackning'],
      ['standards', 'Standarder', 'OEKO-TEX Standard 100'],
      ['care', 'Skötselråd', 'Maskintvätt 40°'],
    ]);
    const chart = document.querySelector<HTMLImageElement>('[data-cq-fact="sizeChart"] img')!;
    expect(chart.getAttribute('src')).toMatch(/\/uploads\/charts\/ca6502\.png$/);
    expect(chart.alt).toBe('Måttabell');
  });

  it('plain product data is in the server markup and wins over the supplier answer', async () => {
    harness.facts.mockResolvedValue(FACTS);
    setState(makeState({ productOver: { brand: 'Stamina', attributes: [attribute('composition', '65 % polyester'), attribute('colour_family', 'blue'), attribute('care', '')] } }));
    const html = renderToStaticMarkup(
      <Providers apps={appsWith({}, SUPPLIER_ON)}>
        <CatalogFacts {...baseProps} labels={labels.facts} />
      </Providers>,
    );
    expect(html).toContain('Stamina');
    expect(html).toContain('65 % polyester');
    expect(html).not.toContain('CA6502');
    facts(appsWith({}, SUPPLIER_ON));
    await flush();
    const shown = Object.fromEntries(list().map(([key, , value]) => [key, value]));
    expect(shown).toMatchObject({ brand: 'Stamina', composition: '65 % polyester', article: 'CA6502', care: 'Maskintvätt 40°' });
    // An attribute that is not a fact is not listed here.
    expect(document.body.textContent).not.toContain('blue');
  });

  it('partial data: only the facts that exist', async () => {
    harness.facts.mockResolvedValue({ model_code: 'X1', variants: [], versions: [] });
    facts(appsWith({}, SUPPLIER_ON));
    await flush();
    expect(list()).toEqual([['article', 'Artikelnummer', 'X1']]);
    expect(document.querySelector('[data-cq-fact="sizeChart"]')).toBeNull();
  });

  it('without the supplier app there is no read; product data alone still shows', async () => {
    setState(makeState({ productOver: { attributes: [attribute('article_number', 'HM-100'), attribute('weight', 180)] } }));
    facts(APPS_ON);
    await flush();
    expect(harness.facts).not.toHaveBeenCalled();
    expect(list()).toEqual([
      ['article', 'Artikelnummer', 'HM-100'],
      ['weight', 'Vikt', '180'],
    ]);
  });

  it('no data: nothing is rendered (a placeholder in the builder only)', async () => {
    const { container } = facts(appsWith({}, SUPPLIER_ON));
    await flush();
    expect(container.innerHTML).toBe('');
    const preview = facts(appsWith({}, SUPPLIER_ON), { builderPreview: true });
    await flush();
    expect(preview.container.querySelector('[data-product-block-placeholder]')?.textContent).toBe('Produktfakta från leverantören');
  });

  it('collectFacts: product data first, the supplier fills the gaps, a brand object is read by its name', () => {
    expect(collectFacts({ brand: { name: 'Roly' }, attributes: [] }, null, 'sv')).toEqual({ brand: 'Roly' });
    expect(collectFacts({ brand: 5, attributes: null }, null, 'sv')).toEqual({});
    expect(collectFacts({ attributes: [attribute('pack_size', '25')] }, FACTS, 'sv')).toMatchObject({ packSize: '25', weight: '160', article: 'CA6502' });
  });
});

// ── Other versions ───────────────────────────────────────────────────────────

describe('catalog-versions', () => {
  const versions = (apps: StorefrontApps | null = appsWith({}, SUPPLIER_ON), over: Record<string, unknown> = {}) =>
    render(
      <Providers apps={apps}>
        <CatalogVersions {...baseProps} labels={labels.versions} {...over} />
      </Providers>,
    );

  it('links to the sibling models, named by their target group in the page language', async () => {
    harness.facts.mockResolvedValue(FACTS);
    versions();
    await flush();
    const nav = screen.getByRole('navigation', { name: 'Andra modeller' });
    const links = [...nav.querySelectorAll('a')];
    expect(links.map((a) => [a.getAttribute('href'), a.querySelector('span')?.textContent])).toEqual([
      ['/products/beagle-dam', 'Dam'],
      ['/products/beagle-barn', 'Barn'],
      // An unknown target group: the product title.
      ['/products/beagle-long', 'Beagle långärmad'],
    ]);
    expect(links[0].querySelector('img')?.getAttribute('src')).toMatch(/\/uploads\/p\/beagle-dam\.jpg$/);
    expect(links[1].querySelector('img')).toBeNull();
    expect(links[0].getAttribute('title')).toBe('Beagle Dam');
  });

  it('links keep the locale or path prefix of the page', async () => {
    harness.facts.mockResolvedValue(FACTS);
    versions(undefined, { locale: 'en', primaryLocale: 'sv', labels: loadQuoteLabels('en').versions });
    await flush();
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/en/products/beagle-dam');
    expect(document.querySelector('a span')?.textContent).toBe('Women');
  });

  it('images can be switched off', async () => {
    harness.facts.mockResolvedValue(FACTS);
    versions(undefined, { settings: { show_images: false } });
    await flush();
    expect(document.querySelector('[data-catalog-versions] img')).toBeNull();
  });

  it('no sibling, no facts, or no supplier app: nothing is rendered', async () => {
    harness.facts.mockResolvedValue({ ...FACTS, versions: [] });
    const empty = versions();
    await flush();
    expect(empty.container.innerHTML).toBe('');
    resetSupplierFactsForTest();
    harness.facts.mockResolvedValue(null);
    const none = versions();
    await flush();
    expect(none.container.innerHTML).toBe('');
    harness.facts.mockClear();
    const off = versions(APPS_ON);
    await flush();
    expect(off.container.innerHTML).toBe('');
    expect(harness.facts).not.toHaveBeenCalled();
  });

  it('versionLabel: known words of a target group, else the title', () => {
    const t = labels.versions;
    expect(versionLabel({ gender: 'Men', title: 'x' }, t)).toBe('Herr');
    expect(versionLabel({ gender: ' woman ', title: 'x' }, t)).toBe('Dam');
    expect(versionLabel({ gender: 'UNISEX', title: 'x' }, t)).toBe('Unisexmodell');
    expect(versionLabel({ gender: null, title: 'Beagle' }, t)).toBe('Beagle');
    expect(versionLabel({ gender: 'constructor', title: 'Beagle' }, t)).toBe('Beagle');
  });

  it('one facts read is shared by the blocks of a page', async () => {
    harness.facts.mockResolvedValue(FACTS);
    render(
      <Providers apps={appsWith({}, SUPPLIER_ON)}>
        <CatalogVersions {...baseProps} labels={labels.versions} />
        <CatalogGrid {...baseProps} settings={{ show_article_numbers: true }} labels={{ grid: labels.grid, drawer: labels.drawer }} vat={vat} />
        <CatalogFacts {...baseProps} labels={labels.facts} />
      </Providers>,
    );
    await flush();
    expect(harness.facts).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-catalog-versions]')).not.toBeNull();
    expect(document.querySelector('[data-catalog-facts]')).not.toBeNull();
    expect(document.querySelector('.cq-article')?.textContent).toBe('Art.nr CA6502-02-1');
  });
});
