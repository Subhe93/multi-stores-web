import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The size x quantity grid of a catalog product page (store app
// `catalog_quote`, plans/namez-business/PHASE7-DESIGN.md, sections 5.3 and
// 9) on a model of 20 colours x 8 sizes = 160 variants: what is in the DOM,
// what re-renders while typing, the band switches, the scopes, stock display,
// keyboard and labels, and what adding writes.

const harness = vi.hoisted(() => ({
  state: null as unknown,
  renders: {} as Record<string, number>,
  facts: vi.fn(),
}));

vi.mock('next/dynamic', () => ({
  // The drawer is code-split in the app; here a stand-in that shows it was opened.
  default: () =>
    function DrawerStub(props: { open: boolean; storeId: string; basketHref: string; onClose: () => void }) {
      return props.open ? (
        <div data-testid="drawer" data-store={props.storeId} data-href={props.basketHref}>
          <button type="button" onClick={props.onClose}>
            close drawer
          </button>
        </div>
      ) : null;
    },
}));
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ storeId: '7a1d3c4e-0000-4000-8000-00000000aaaa' }) }));
vi.mock('@/components/product/state/ProductPageState', () => ({ useOptionalProductPageState: () => harness.state }));
vi.mock('@/lib/supplierGo/api', () => ({ fetchSupplierFacts: (...args: unknown[]) => harness.facts(...args) }));
// Rows are counted through a memo wrapper with the same (default) comparison
// as the real one: it renders when, and only when, the grid hands a row new props.
vi.mock('./CatalogGridRow.client', async (original) => {
  const mod = await original<typeof import('./CatalogGridRow.client')>();
  const { memo, createElement } = await import('react');
  const Counted = memo(function Counted(props: import('./CatalogGridRow.client').CatalogGridRowProps) {
    harness.renders[props.row.variantId] = (harness.renders[props.row.variantId] ?? 0) + 1;
    return createElement(mod.CatalogGridRowView, props);
  });
  return { ...mod, CatalogGridRow: Counted };
});

import { formatPrice } from '@/lib/format';
import { gridSummary } from '@/lib/quoteRequest/bands';
import { quoteBasket, quoteBasketKey, resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { resetSupplierFactsForTest } from '@/lib/supplierGo/useSupplierFacts';
import { DEFAULT_QUOTE_TIERS } from '@multi-stores/core/quote-bands';
import { CatalogGrid } from './CatalogGrid.client';
import { catalogLiveBand } from './gridStore';
import {
  APPS_ON,
  appsWith,
  baseProps,
  COLOURS,
  makeState,
  OTHER_PRODUCT_ID,
  otherVariant,
  plain,
  PRODUCT_ID,
  Providers,
  SIZES,
  STORE_ID,
  vid,
  type FixtureState,
} from './__fixtures__/catalogFixture';
import type { StorefrontApps } from '@/lib/storeApps';
import type { StoreTaxConfig } from '@/lib/tax';

const labels = loadQuoteLabels('sv');
const gridLabels = { grid: labels.grid, drawer: labels.drawer };
const vat = { excl: labels.basket.exclVat, incl: labels.basket.inclVat };
const sek = (amount: number) => plain(formatPrice(amount, 'SEK', 'sv'));

function renderGrid(opts: { apps?: StorefrontApps | null; state?: FixtureState | null; settings?: Record<string, unknown>; tax?: StoreTaxConfig | null; hasProduct?: boolean; builderPreview?: boolean } = {}) {
  harness.state = opts.state === undefined ? makeState() : opts.state;
  return render(
    <Providers apps={opts.apps === undefined ? APPS_ON : opts.apps} tax={opts.tax}>
      <CatalogGrid
        {...baseProps}
        settings={opts.settings ?? {}}
        hasProduct={opts.hasProduct ?? true}
        builderPreview={opts.builderPreview ?? false}
        labels={gridLabels}
        vat={vat}
      />
    </Providers>,
  );
}

const field = (colour: string, size: string) => screen.getByLabelText(`Antal, ${colour} ${size}`) as HTMLInputElement;
const type = (colour: string, size: string, value: string) => fireEvent.change(field(colour, size), { target: { value } });
const tile = (colour: string) => document.querySelector<HTMLButtonElement>(`[data-cq-tile="${colour}"]`)!;
const text = (selector: string) => plain(document.querySelector(selector)?.textContent);
const rowPrice = (colour: string, size: string) => plain(document.querySelector(`[data-cq-row="${vid(colour, size)}"] [data-cq-unit]`)?.textContent);
const addButton = () => screen.getByRole('button', { name: 'Lägg till i offertförfrågan' });
const stored = () => quoteBasket.getSnapshot(STORE_ID).lines;

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  resetSupplierFactsForTest();
  harness.renders = {};
  harness.facts.mockReset();
  harness.facts.mockResolvedValue(null);
  catalogLiveBand.set(PRODUCT_ID, null);
  delete document.documentElement.dataset.catalogGrid;
});

describe('nothing without the app or without data', () => {
  it('app off: empty output in every context, no request, no page flag', () => {
    for (const apps of [{}, null, { supplier_sync: { enabled: true } }, { catalog_quote: { enabled: false } }] as (StorefrontApps | null)[]) {
      const { container, unmount } = renderGrid({ apps });
      expect(container.innerHTML).toBe('');
      unmount();
    }
    const preview = renderGrid({ apps: {}, builderPreview: true, state: null });
    expect(preview.container.innerHTML).toBe('');
    expect(harness.facts).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.catalogGrid).toBeUndefined();
    expect(window.localStorage.length).toBe(0);
  });

  it('no product state: nothing on the storefront, a placeholder in the builder only', () => {
    expect(renderGrid({ state: null, hasProduct: false }).container.innerHTML).toBe('');
    const preview = renderGrid({ state: null, hasProduct: false, builderPreview: true });
    expect(preview.container.querySelector('[data-product-block-placeholder]')?.textContent).toBe('Rutnät för storlek och antal');
  });

  it('a product without an active variant renders nothing', () => {
    expect(renderGrid({ state: makeState({ variants: [] }) }).container.innerHTML).toBe('');
    const inactive = makeState();
    inactive.variants = inactive.variants.map((v) => ({ ...v, is_active: false }));
    expect(renderGrid({ state: inactive }).container.innerHTML).toBe('');
  });
});

describe('160 variants', () => {
  it('20 colour tiles, but only the 8 rows of the chosen colour are in the DOM', () => {
    renderGrid();
    const group = screen.getByRole('radiogroup', { name: 'Färg' });
    expect(within(group).getAllByRole('radio')).toHaveLength(20);
    expect(document.querySelectorAll('[data-cq-row]')).toHaveLength(8);
    expect(document.querySelectorAll('input[data-cq-quantity]')).toHaveLength(8);
    expect([...document.querySelectorAll('.cq-row-size')].map((el) => el.textContent)).toEqual(SIZES);
    // No table, nothing that scrolls sideways.
    expect(document.querySelector('[data-catalog-grid] table')).toBeNull();
    expect(text('[data-cq-colour-name]')).toBe('Svart');
    expect(text('[data-cq-from]')).toBe(`Från ${sek(70)} / st exkl. moms`);
  });

  it('the server markup is the same grid (empty basket, first colour)', () => {
    harness.state = makeState();
    const html = renderToStaticMarkup(
      <Providers apps={APPS_ON}>
        <CatalogGrid {...baseProps} labels={gridLabels} vat={vat} />
      </Providers>,
    );
    expect(html.match(/data-cq-row=/g)).toHaveLength(8);
    expect(html.match(/role="radio"/g)).toHaveLength(20);
    expect(html).toContain('data-catalog-grid=""');
    expect(html).not.toMatch(/href="[^"]*\/(cart|checkout)/);
  });

  it('typing in one field re-renders no other row; a band switch re-prices all eight', () => {
    renderGrid();
    const first = { ...harness.renders };
    expect(Object.keys(first)).toHaveLength(8);
    expect(Object.values(first).every((n) => n === 1)).toBe(true);

    type('Svart', 'XS', '5');
    // The summary followed, the rows got no new props.
    expect(text('[data-cq-pieces]')).toBe('5 st');
    expect(text('[data-cq-total]')).toBe(sek(350));
    expect(harness.renders).toEqual(first);

    type('Svart', 'S', '2');
    expect(text('[data-cq-pieces]')).toBe('7 st');
    expect(harness.renders).toEqual(first);

    // 8 pieces: the 10 % band; every row gets its new unit price, once.
    type('Svart', 'S', '3');
    expect(text('[data-cq-pieces]')).toBe('8 st');
    for (const size of SIZES) expect(harness.renders[vid('Svart', size)], size).toBe(2);
    expect(rowPrice('Svart', 'XS')).toBe(sek(63));

    // More pieces inside the same band: no row re-renders again.
    type('Svart', 'M', '10');
    for (const size of SIZES) expect(harness.renders[vid('Svart', size)], size).toBe(2);
  });

  it('quantities of other colours are kept and shown as a count on their tile', () => {
    renderGrid();
    type('Svart', 'M', '12');
    fireEvent.click(tile('Röd'));
    expect(text('[data-cq-colour-name]')).toBe('Röd');
    expect(document.querySelectorAll('[data-cq-row]')).toHaveLength(8);
    expect(document.querySelector(`[data-cq-row="${vid('Svart', 'M')}"]`)).toBeNull();
    expect(tile('Svart').getAttribute('aria-label')).toBe('Svart, 12 st valda');
    expect(tile('Svart').querySelector('.cq-tile-count')?.textContent).toBe('12');
    expect(tile('Röd').getAttribute('aria-label')).toBe('Röd');
    type('Röd', 'L', '12');
    expect(text('[data-cq-pieces]')).toBe('24 st');
    // Back to the first colour: its field still holds what was typed.
    fireEvent.click(tile('Svart'));
    expect(field('Svart', 'M').value).toBe('12');
  });
});

describe('bands', () => {
  it('the band switches at 8 and at 24 pieces; rows, summary and hint follow', () => {
    renderGrid();
    expect(document.querySelector('[data-cq-band]')).toBeNull();
    expect(text('[data-cq-next]')).toBe('8 st till ger -10 %');
    expect(rowPrice('Svart', 'XS')).toBe(sek(70));
    expect(document.querySelector('.cq-list')).toBeNull();

    type('Svart', 'XS', '7');
    expect(document.querySelector('[data-cq-band]')).toBeNull();
    expect(text('[data-cq-next]')).toBe('1 st till ger -10 %');
    expect(text('[data-cq-total]')).toBe(sek(490));

    type('Svart', 'XS', '8');
    expect(text('[data-cq-band]')).toBe('Mängdrabatt 8-23 st: -10 %');
    // The screen-reader term of the band line is its own text.
    expect(document.querySelector('[data-cq-band]')!.previousElementSibling?.textContent).toBe(labels.grid.bandLabel);
    expect(labels.grid.bandLabel).toBe('Mängdrabatt');
    expect(rowPrice('Svart', 'XS')).toBe(sek(63));
    expect(rowPrice('Svart', '4XL')).toBe(sek(72)); // 79 at 10 % = 71.1 -> 72
    // The listed price stays readable, struck through.
    const row = document.querySelector(`[data-cq-row="${vid('Svart', 'XS')}"]`)!;
    expect(plain(row.querySelector('s')?.textContent)).toBe(sek(70));
    expect(plain(row.querySelector('.cq-sr + s')?.previousElementSibling?.textContent)).toBe(`Ordinarie pris ${sek(70)}`);
    expect(text('[data-cq-total]')).toBe(sek(504));
    expect(text('[data-cq-next]')).toBe('16 st till ger -20 %');

    type('Svart', 'XS', '24');
    expect(text('[data-cq-band]')).toBe('Mängdrabatt 24-71 st: -20 %');
    expect(rowPrice('Svart', 'XS')).toBe(sek(56));
    expect(text('[data-cq-total]')).toBe(sek(1344));

    type('Svart', 'XS', '144');
    expect(text('[data-cq-band]')).toBe('Mängdrabatt 144+ st: -30 %');
    expect(document.querySelector('[data-cq-next]')).toBeNull();
    expect(text('[data-cq-total]')).toBe(sek(7056));
  });

  it('the total on the page is the total of the shared function for the same lines', () => {
    renderGrid();
    type('Svart', 'M', '10');
    type('Svart', '3XL', '6');
    fireEvent.click(tile('Vit'));
    type('Vit', 'L', '8');
    const expected = gridSummary(
      [
        { key: vid('Svart', 'M'), group: PRODUCT_ID, quantity: 10, listPrice: 70 },
        { key: vid('Svart', '3XL'), group: PRODUCT_ID, quantity: 6, listPrice: 79 },
        { key: vid('Vit', 'L'), group: PRODUCT_ID, quantity: 8, listPrice: 70 },
      ],
      { tiers: DEFAULT_QUOTE_TIERS, scope: 'basket', currency: 'SEK' },
    );
    // 24 pieces, 20 %: 56 x 10 + 64 x 6 + 56 x 8.
    expect(expected.total).toBe(560 + 384 + 448);
    expect(text('[data-cq-total]')).toBe(sek(expected.total));
    expect(text('[data-cq-pieces]')).toBe('24 st');
  });

  it('basket scope (default): pieces already in the request count towards the band', () => {
    quoteBasket.add(STORE_ID, { variant_id: otherVariant(1), product_id: OTHER_PRODUCT_ID, quantity: 20 });
    renderGrid();
    // 20 pieces of another product are already there: the 10 % band from the start.
    expect(rowPrice('Svart', 'XS')).toBe(sek(63));
    type('Svart', 'XS', '4');
    // The parity vector "4 typed pieces plus 20 already in the basket reach 20 %".
    expect(text('[data-cq-band]')).toBe('Mängdrabatt 24-71 st: -20 %');
    expect(rowPrice('Svart', 'XS')).toBe(sek(56));
    expect(text('[data-cq-total]')).toBe(sek(224));
    expect(text('[data-cq-pieces]')).toBe('4 st');
    expect(text('[data-cq-counted]')).toBe('Räknat med 20 st som redan finns i din förfrågan.');
  });

  it('model scope: only pieces of the same product count', () => {
    quoteBasket.add(STORE_ID, { variant_id: otherVariant(1), product_id: OTHER_PRODUCT_ID, quantity: 50 });
    quoteBasket.add(STORE_ID, { variant_id: vid('Vit', 'M'), product_id: PRODUCT_ID, quantity: 4 });
    renderGrid({ apps: appsWith({ tier_scope: 'model' }) });
    type('Svart', 'XS', '4');
    // 4 typed + 4 of this product = 8: 10 %, although the basket holds 54.
    expect(text('[data-cq-band]')).toBe('Mängdrabatt 8-23 st: -10 %');
    expect(text('[data-cq-total]')).toBe(sek(252));
    expect(text('[data-cq-counted]')).toBe('Räknat med 4 st av den här produkten som redan finns i din förfrågan.');
  });

  it('bands switched off: listed prices, no band line, no hint', () => {
    renderGrid({ apps: appsWith({ tiers: [] }) });
    type('Svart', 'XS', '500');
    expect(document.querySelector('[data-cq-band]')).toBeNull();
    expect(document.querySelector('[data-cq-next]')).toBeNull();
    expect(rowPrice('Svart', 'XS')).toBe(sek(70));
    expect(text('[data-cq-total]')).toBe(sek(35000));
  });

  it('a broken stored band list never invents a discount', () => {
    renderGrid({ apps: appsWith({ tiers: [{ min: 5, max: 0, pct: 50 }] }) });
    type('Svart', 'XS', '100');
    expect(rowPrice('Svart', 'XS')).toBe(sek(70));
    expect(text('[data-cq-total]')).toBe(sek(7000));
  });

  it('the band is published for the tier table of the page, and withdrawn on unmount', () => {
    const { unmount } = renderGrid();
    expect(catalogLiveBand.get(PRODUCT_ID)).toBe(-1);
    type('Svart', 'XS', '30');
    expect(catalogLiveBand.get(PRODUCT_ID)).toBe(2);
    unmount();
    expect(catalogLiveBand.get(PRODUCT_ID)).toBe(-1);
  });

  it('"from" price: single piece by default, the best band when the store says so, hidden by the block setting', () => {
    renderGrid({ apps: appsWith({ from_basis: 'best_tier' }) }).unmount();
    renderGrid({ apps: appsWith({ from_basis: 'best_tier' }), tax: null });
    expect(text('[data-cq-from]')).toBe(`Från ${sek(49)} / st`);
    cleanup();
    renderGrid({ settings: { show_price_line: false } });
    expect(document.querySelector('[data-cq-from]')).toBeNull();
  });
});

describe('stock', () => {
  const lowStock = () => {
    const state = makeState();
    state.variants = state.variants.map((v) => (v.id === vid('Svart', 'XS') ? { ...v, stock: 3 } : v.id === vid('Svart', 'S') ? { ...v, stock: 0 } : v));
    return state;
  };

  it('exact: the number; stock never limits the quantity (3 in stock, 500 requested)', () => {
    renderGrid({ state: lowStock() });
    const cell = (size: string) => text(`[data-cq-row="${vid('Svart', size)}"] [data-cq-stock]`);
    expect(cell('XS')).toBe('3 i lager');
    expect(cell('S')).toBe('0 i lager');
    expect(cell('M')).toBe('1250 i lager');
    type('Svart', 'XS', '500');
    expect(field('Svart', 'XS').value).toBe('500');
    expect(text('[data-cq-pieces]')).toBe('500 st');
    fireEvent.click(addButton());
    expect(stored()).toMatchObject([{ variant_id: vid('Svart', 'XS'), product_id: PRODUCT_ID, quantity: 500 }]);
    expect(text('[data-cq-stock-note]')).toBe('Lager hos leverantör. Leveranstid enligt offert.');
  });

  it('banded: the largest step that fits', () => {
    renderGrid({ state: lowStock(), apps: appsWith({ stock_display: 'banded' }) });
    const cell = (size: string) => text(`[data-cq-row="${vid('Svart', size)}"] [data-cq-stock]`);
    expect(cell('XS')).toBe('1+ i lager');
    expect(cell('S')).toBe('0 i lager');
    expect(cell('M')).toBe('1000+ i lager');
  });

  it('hidden: no stock cell and no stock note', () => {
    renderGrid({ state: lowStock(), apps: appsWith({ stock_display: 'hidden' }) });
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
    expect(document.querySelector('[data-cq-stock-note]')).toBeNull();
  });

  it('a product that does not track stock shows none', () => {
    renderGrid({ state: makeState({ productOver: { track_inventory: false } }) });
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
    expect(document.querySelector('[data-cq-stock-note]')).toBeNull();
  });

  it('the stock note: the store text of the locale, an empty one hides it', () => {
    renderGrid({ apps: appsWith({ stock_note: { sv: 'Skickas inom 5 dagar.' } }) });
    expect(text('[data-cq-stock-note]')).toBe('Skickas inom 5 dagar.');
    cleanup();
    renderGrid({ apps: appsWith({ stock_note: { sv: '' } }) });
    expect(document.querySelector('[data-cq-stock-note]')).toBeNull();
    cleanup();
    // A note stored for another locale only: the built-in text of this one.
    renderGrid({ apps: appsWith({ stock_note: { en: 'Ships in 5 days.' } }) });
    expect(text('[data-cq-stock-note]')).toBe('Lager hos leverantör. Leveranstid enligt offert.');
  });
});

describe('prices and missing data', () => {
  it('a variant without a price reads "price on request", stays requestable and is not in the "from" price', () => {
    const state = makeState();
    state.variants = state.variants.map((v) => (v.options.Storlek === 'XS' ? { ...v, price: 0 } : v));
    renderGrid({ state });
    expect(text(`[data-cq-row="${vid('Svart', 'XS')}"] .cq-row-price`)).toBe('Pris på förfrågan');
    expect(text('[data-cq-from]')).toBe(`Från ${sek(70)} / st exkl. moms`);
    type('Svart', 'XS', '5');
    type('Svart', 'S', '5');
    expect(text('[data-cq-total]')).toBe(sek(315));
    expect(screen.getByText('Storlekar utan pris ingår inte i summan.')).toBeTruthy();
    fireEvent.click(addButton());
    expect(stored().map((l) => l.quantity)).toEqual([5, 5]);
  });

  it('no priced variant at all: no "from" line', () => {
    const state = makeState();
    state.variants = state.variants.map((v) => ({ ...v, price: 0 }));
    renderGrid({ state });
    expect(document.querySelector('[data-cq-from]')).toBeNull();
    expect(document.querySelectorAll('.cq-on-request')).toHaveLength(8);
  });

  it('no colour option: no tiles, one list of rows', () => {
    const variants = ['L', 'S', 'M'].map((size, i) => ({ id: otherVariant(100 + i), price: 120, stock: 5, options: { Storlek: size }, is_active: true }));
    renderGrid({ state: makeState({ variants, productOver: { variant_option_config: [] } }) });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect([...document.querySelectorAll('.cq-row-size')].map((el) => el.textContent)).toEqual(['S', 'M', 'L']);
    expect(screen.getByRole('group', { name: 'Storlekar' })).toBeTruthy();
    expect((screen.getByLabelText('Antal, M') as HTMLInputElement).value).toBe('');
  });

  it('article numbers: only with the block setting and the supplier app, one read', async () => {
    harness.facts.mockResolvedValue({ model_code: 'CA6502', variants: [{ variant_id: vid('Svart', 'XS'), article: 'CA6502-02-1' }], versions: [] });
    renderGrid({ settings: { show_article_numbers: true } });
    await act(async () => undefined);
    expect(harness.facts).not.toHaveBeenCalled();
    cleanup();
    // With stock hidden and no article numbers the grid needs no facts.
    renderGrid({ apps: appsWith({ stock_display: 'hidden' }, { supplier_sync: { enabled: true } }) });
    await act(async () => undefined);
    expect(harness.facts).not.toHaveBeenCalled();
    cleanup();
    renderGrid({ apps: appsWith({}, { supplier_sync: { enabled: true } }), settings: { show_article_numbers: true } });
    await act(async () => undefined);
    expect(harness.facts).toHaveBeenCalledTimes(1);
    expect(harness.facts.mock.calls[0].slice(0, 3)).toEqual(['demo', PRODUCT_ID, 'sv']);
    expect(text(`[data-cq-row="${vid('Svart', 'XS')}"] .cq-article`)).toBe('Art.nr CA6502-02-1');
    expect(document.querySelector(`[data-cq-row="${vid('Svart', 'S')}"] .cq-article`)).toBeNull();
  });
});

describe('stock with the supplier app (PHASE4-DESIGN 3.7, T-U16)', () => {
  const SUPPLIER = (settings: Record<string, unknown> = {}) => appsWith(settings, { supplier_sync: { enabled: true } });
  // The payload says 999 for every variant whose stock is unknown.
  const payload = () => {
    const state = makeState();
    state.variants = state.variants.map((v) =>
      v.id === vid('Svart', 'XS') ? { ...v, stock: 120 } : v.id === vid('Svart', 'S') ? { ...v, stock: 0 } : { ...v, stock: 999 },
    );
    return state;
  };
  const stockBlock = (stale = false) => ({
    checked_at: '2026-12-09T03:41:07.000Z',
    stale,
    variants: {
      [vid('Svart', 'XS')]: { known: true },
      [vid('Svart', 'S')]: { known: true, incoming: { date: '2026-12-20', qty: 1200 } },
      [vid('Svart', 'M')]: { known: false },
    },
  });
  const cell = (size: string) => text(`[data-cq-row="${vid('Svart', size)}"] [data-cq-stock]`);
  const noNine = () => expect(document.querySelector('[data-cq-rows]')?.textContent ?? '').not.toContain('999');

  it('before the facts arrive (server markup and first render): no number at all', () => {
    harness.facts.mockReturnValue(new Promise(() => undefined));
    harness.state = payload();
    const html = renderToStaticMarkup(
      <Providers apps={SUPPLIER()}>
        <CatalogGrid {...baseProps} settings={{}} hasProduct builderPreview={false} labels={gridLabels} vat={vat} />
      </Providers>,
    );
    expect(html).not.toContain('data-cq-stock=');
    renderGrid({ state: payload(), apps: SUPPLIER() });
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
    noNine();
  });

  it('known: the payload number; zero with incoming; unknown or missing: "ask us"; stamp under the grid', async () => {
    harness.facts.mockResolvedValue({ model_code: 'CA6502', variants: [], versions: [], stock: stockBlock() });
    renderGrid({ state: payload(), apps: SUPPLIER() });
    await act(async () => undefined);
    expect(harness.facts).toHaveBeenCalledTimes(1);
    expect(cell('XS')).toBe('120 i lager');
    expect(plain(document.querySelector(`[data-cq-row="${vid('Svart', 'S')}"] [data-cq-stock]`)?.textContent)).toBe('0 i lager');
    expect(text(`[data-cq-row="${vid('Svart', 'S')}"] [data-cq-incoming]`)).toMatch(/^Väntas 20 dec\.? \(\+1200\)$/);
    expect(cell('M')).toBe('Fråga oss');
    expect(cell('L')).toBe('Fråga oss');
    noNine();
    expect(text('[data-cq-stock-checked]')).toMatch(/^Lager uppdaterat /);
    expect(text('[data-cq-stock-note]')).toBe('Lager hos leverantör. Leveranstid enligt offert.');
  });

  it('stale: every cell says "ask us" and no stamp', async () => {
    harness.facts.mockResolvedValue({ model_code: 'CA6502', variants: [], versions: [], stock: stockBlock(true) });
    renderGrid({ state: payload(), apps: SUPPLIER() });
    await act(async () => undefined);
    expect(['XS', 'S', 'M', 'L'].map(cell)).toEqual(['Fråga oss', 'Fråga oss', 'Fråga oss', 'Fråga oss']);
    expect(document.querySelector('[data-cq-stock-checked]')).toBeNull();
    noNine();
  });

  it('facts without a stock block, or a failed read: no stock cell and no note', async () => {
    harness.facts.mockResolvedValue({ model_code: 'CA6502', variants: [], versions: [] });
    renderGrid({ state: payload(), apps: SUPPLIER() });
    await act(async () => undefined);
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
    expect(document.querySelector('[data-cq-stock-note]')).toBeNull();
    noNine();
    cleanup();
    resetSupplierFactsForTest();
    harness.facts.mockResolvedValue(null);
    renderGrid({ state: payload(), apps: SUPPLIER() });
    await act(async () => undefined);
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
    noNine();
  });

  it('banded mode bands the known number and the incoming quantity; hidden asks nothing', async () => {
    harness.facts.mockResolvedValue({ model_code: 'CA6502', variants: [], versions: [], stock: stockBlock() });
    renderGrid({ state: payload(), apps: SUPPLIER({ stock_display: 'banded' }) });
    await act(async () => undefined);
    expect(cell('XS')).toBe('100+ i lager');
    expect(text(`[data-cq-row="${vid('Svart', 'S')}"] [data-cq-incoming]`)).toContain('(+1000+)');
    cleanup();
    harness.facts.mockClear();
    renderGrid({ state: payload(), apps: SUPPLIER({ stock_display: 'hidden' }) });
    await act(async () => undefined);
    expect(harness.facts).not.toHaveBeenCalled();
    expect(document.querySelector('[data-cq-stock]')).toBeNull();
  });

  it('without the supplier app the payload number is shown as before', () => {
    renderGrid({ state: payload() });
    expect(cell('XS')).toBe('120 i lager');
    expect(cell('M')).toBe('999 i lager');
    expect(harness.facts).not.toHaveBeenCalled();
  });
});

describe('keyboard and screen reader', () => {
  it('tiles: one tab stop, arrow keys move and choose, the gallery follows', () => {
    const setOptionSelections = vi.fn();
    renderGrid({ state: makeState({ setOptionSelections }) });
    const radios = screen.getAllByRole('radio');
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(tile('Vit').getAttribute('aria-checked')).toBe('true');
    expect(tile('Vit').tabIndex).toBe(0);
    expect(tile('Svart').tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tile('Vit'));
    expect(setOptionSelections).toHaveBeenLastCalledWith({ Färg: 'Vit' });
    fireEvent.keyDown(tile('Vit'), { key: 'ArrowLeft' });
    fireEvent.keyDown(tile('Svart'), { key: 'ArrowUp' });
    expect(tile(COLOURS[19]).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(tile(COLOURS[19]), { key: 'Home' });
    expect(tile('Svart').getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(tile('Svart'), { key: 'End' });
    expect(document.activeElement).toBe(tile(COLOURS[19]));
    expect(text('[data-cq-colour-name]')).toBe(COLOURS[19]);
    // Every tile has a name (colour is never the only signal).
    for (const radio of radios) expect(radio.getAttribute('aria-label')).toBeTruthy();
  });

  it('the colour of the page selection is the chosen tile', () => {
    renderGrid({ state: makeState({ optionSelections: { Färg: 'Röd' } }) });
    expect(tile('Röd').getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector(`[data-cq-row="${vid('Röd', 'XS')}"]`)).not.toBeNull();
  });

  it('on load the ticked colour is handed to the page once, so the gallery shows it (X2)', () => {
    const setOptionSelections = vi.fn();
    const { rerender } = renderGrid({ state: makeState({ setOptionSelections, optionSelections: { Storlek: 'M' } }) });
    expect(tile('Svart').getAttribute('aria-checked')).toBe('true');
    expect(setOptionSelections).toHaveBeenCalledTimes(1);
    // Other picks of the page are kept.
    expect(setOptionSelections).toHaveBeenCalledWith({ Storlek: 'M', Färg: 'Svart' });
    rerender(
      <Providers apps={APPS_ON}>
        <CatalogGrid {...baseProps} settings={{}} hasProduct builderPreview={false} labels={gridLabels} vat={vat} />
      </Providers>,
    );
    expect(setOptionSelections).toHaveBeenCalledTimes(1);
  });

  it('a colour the page already picked is not written again on load (X2)', () => {
    const setOptionSelections = vi.fn();
    renderGrid({ state: makeState({ setOptionSelections, optionSelections: { Färg: 'Röd' } }) });
    expect(setOptionSelections).not.toHaveBeenCalled();
  });

  it('a model without a colour option writes no selection on load (X2)', () => {
    const setOptionSelections = vi.fn();
    const variants = ['S', 'M'].map((size, i) => ({ id: otherVariant(100 + i), price: 120, stock: 5, options: { Storlek: size }, is_active: true }));
    renderGrid({ state: makeState({ variants, setOptionSelections, productOver: { variant_option_config: [] } }) });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(setOptionSelections).not.toHaveBeenCalled();
  });

  it('rows: a labelled group, each size names its field, price and stock describe it', () => {
    renderGrid();
    expect(screen.getByRole('group', { name: 'Storlekar, Svart' })).toBeTruthy();
    const input = field('Svart', 'XL');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('pattern')).toBe('[0-9]*');
    expect(input.getAttribute('enterkeyhint')).toBe('next');
    expect(input.type).toBe('text');
    const described = document.getElementById(input.getAttribute('aria-describedby')!)!;
    expect(plain(described.textContent)).toContain(sek(70));
    expect(plain(described.textContent)).toContain('1250 i lager');
    expect(document.querySelectorAll('[data-catalog-grid] input[type="number"]')).toHaveLength(0);
  });

  it('digits only; Enter moves to the next size', () => {
    renderGrid();
    type('Svart', 'XS', '1a2 ');
    expect(field('Svart', 'XS').value).toBe('1');
    // A pasted decimal is cut at its separator, never joined into a larger number.
    type('Svart', 'XS', '12.5');
    expect(field('Svart', 'XS').value).toBe('12');
    expect(text('[data-cq-pieces]')).toBe('12 st');
    type('Svart', 'XS', '1,5');
    expect(field('Svart', 'XS').value).toBe('1');
    expect(text('[data-cq-pieces]')).toBe('1 st');
    type('Svart', 'XS', '-4.5');
    expect(field('Svart', 'XS').value).toBe('');
    type('Svart', 'XS', ' 45');
    expect(field('Svart', 'XS').value).toBe('45');
    field('Svart', 'XS').focus();
    fireEvent.keyDown(field('Svart', 'XS'), { key: 'Enter' });
    expect(document.activeElement).toBe(field('Svart', 'S'));
    type('Svart', 'S', '007');
    fireEvent.blur(field('Svart', 'S'));
    expect(field('Svart', 'S').value).toBe('7');
    type('Svart', 'S', '');
    expect(text('[data-cq-pieces]')).toBe('45 st');
  });

  it('the add button with nothing typed stays focusable, says why, and moves the focus to the first field', () => {
    renderGrid();
    const button = addButton();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe('Ange antal för minst en storlek.');
    fireEvent.click(button);
    expect(screen.getByRole('status').textContent).toContain('Ange antal för minst en storlek.');
    expect(document.activeElement).toBe(field('Svart', 'XS'));
    expect(stored()).toEqual([]);
    type('Svart', 'XS', '1');
    expect(addButton().hasAttribute('aria-disabled')).toBe(false);
  });

  it('the live summary follows at most every 400 ms', () => {
    vi.useFakeTimers();
    try {
      renderGrid();
      type('Svart', 'XS', '8');
      const live = () => text('[data-cq-live]');
      expect(live()).toBe('');
      act(() => void vi.advanceTimersByTime(399));
      expect(live()).toBe('');
      act(() => void vi.advanceTimersByTime(2));
      expect(live()).toBe(`8 st valda, beräknad summa ${sek(504)}.`);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('adding to the request', () => {
  it('writes the request basket under the store key, clears the fields and leaves the shopping cart alone', () => {
    window.localStorage.setItem('guest_cart', '{"items":[{"id":"x"}]}');
    renderGrid();
    type('Svart', 'M', '10');
    type('Svart', 'L', '14');
    fireEvent.click(tile('Röd'));
    type('Röd', 'XL', '6');
    fireEvent.click(addButton());

    expect(stored().map((l) => [l.variant_id, l.product_id, l.quantity])).toEqual([
      [vid('Svart', 'M'), PRODUCT_ID, 10],
      [vid('Svart', 'L'), PRODUCT_ID, 14],
      [vid('Röd', 'XL'), PRODUCT_ID, 6],
    ]);
    const saved = JSON.parse(window.localStorage.getItem(quoteBasketKey(STORE_ID))!) as { lines: { quantity: number }[] };
    expect(saved.lines.map((l) => l.quantity)).toEqual([10, 14, 6]);
    // No price, name or band is stored: ids and quantities only.
    expect(Object.keys(saved.lines[0]).sort()).toEqual(['added_at', 'product_id', 'quantity', 'variant_id']);
    expect(window.localStorage.getItem('guest_cart')).toBe('{"items":[{"id":"x"}]}');
    expect(Object.keys(window.localStorage).sort()).toEqual(['guest_cart', quoteBasketKey(STORE_ID)].sort());

    expect(screen.getByRole('status').textContent).toContain('30 st har lagts till i din förfrågan.');
    expect(field('Röd', 'XL').value).toBe('');
    expect(text('[data-cq-pieces]')).toBe('0 st');
    expect(tile('Svart').querySelector('.cq-tile-count')).toBeNull();
    // The 30 pieces now count as basket pieces: the 20 % band stays.
    expect(rowPrice('Röd', 'XL')).toBe(sek(56));
  });

  it('"Show request" opens the basket drawer of the same store and gets the focus back', () => {
    renderGrid();
    type('Svart', 'M', '2');
    expect(screen.queryByTestId('drawer')).toBeNull();
    fireEvent.click(addButton());
    const show = screen.getByRole('button', { name: 'Visa förfrågan' });
    fireEvent.click(show);
    const drawer = screen.getByTestId('drawer');
    expect(drawer.getAttribute('data-store')).toBe(STORE_ID);
    expect(drawer.getAttribute('data-href')).toBe('/request/basket');
    fireEvent.click(screen.getByRole('button', { name: 'close drawer' }));
    expect(screen.queryByTestId('drawer')).toBeNull();
    expect(document.activeElement).toBe(show);
  });

  it('the "added" notice is withdrawn by the next quantity, and the status region holds text only', () => {
    renderGrid();
    type('Svart', 'M', '2');
    fireEvent.click(addButton());
    const status = () => document.querySelector('[data-cq-summary] .cq-status-text')!;
    expect(status().getAttribute('role')).toBe('status');
    expect(status().textContent).toBe('2 st har lagts till i din förfrågan.');
    // The button stands beside the status element, not inside it.
    const show = screen.getByRole('button', { name: 'Visa förfrågan' });
    expect(status().querySelector('button')).toBeNull();
    expect(status().contains(show)).toBe(false);
    expect(show.parentElement).toBe(status().parentElement);

    type('Svart', 'L', '3');
    expect(status().textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Visa förfrågan' })).toBeNull();
    expect(document.querySelector('.cq-status')!.hasAttribute('data-kind')).toBe(false);
    // The status element itself stays in the DOM for the next announcement.
    fireEvent.click(addButton());
    expect(status().textContent).toBe('3 st har lagts till i din förfrågan.');
  });

  it('an error notice is withdrawn by the next quantity as well', () => {
    renderGrid();
    fireEvent.click(addButton());
    expect(screen.getByRole('status').textContent).toBe('Ange antal för minst en storlek.');
    type('Svart', 'XS', '1');
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('a line the basket refuses as invalid gets a neutral text, not the "full" text', () => {
    const variants = ['S', 'M'].map((size) => ({ id: `not-an-id-${size}`, price: 120, stock: 5, options: { Storlek: size }, is_active: true }));
    renderGrid({ state: makeState({ variants, productOver: { variant_option_config: [] } }) });
    fireEvent.change(screen.getByLabelText('Antal, M'), { target: { value: '4' } });
    fireEvent.click(addButton());
    const said = screen.getByRole('status').textContent;
    expect(said).toBe(labels.grid.addFailed);
    expect(said).not.toBe(labels.grid.linesLimit);
    expect(document.querySelector('.cq-status')!.getAttribute('data-kind')).toBe('error');
    expect(stored()).toEqual([]);
    // What was typed is kept.
    expect((screen.getByLabelText('Antal, M') as HTMLInputElement).value).toBe('4');
  });

  it('adding the same size again adds to its line', () => {
    renderGrid();
    type('Svart', 'M', '5');
    fireEvent.click(addButton());
    type('Svart', 'M', '7');
    fireEvent.click(addButton());
    expect(stored().map((l) => l.quantity)).toEqual([12]);
  });

  it('limits are said in words and a refused add changes nothing', () => {
    // A basket one line below the limit of 200.
    for (let n = 1; n <= 199; n += 1) quoteBasket.add(STORE_ID, { variant_id: otherVariant(n), product_id: OTHER_PRODUCT_ID, quantity: 1 });
    renderGrid();
    type('Svart', 'XS', '1');
    type('Svart', 'S', '1');
    fireEvent.click(addButton());
    expect(screen.getByRole('status').textContent).toContain('Din förfrågan är full. Skicka den eller ta bort en rad först.');
    expect(stored()).toHaveLength(199);
    expect(field('Svart', 'XS').value).toBe('1');
    // One new line still fits.
    type('Svart', 'S', '');
    fireEvent.click(addButton());
    expect(stored()).toHaveLength(200);
  });

  it('per-line and total limits', () => {
    renderGrid();
    type('Svart', 'XS', '999999');
    expect(field('Svart', 'XS').value).toBe('100000');
    expect(plain(screen.getByText(/Högst .* st per storlek\./).textContent)).toMatch(/Högst 100.?000 st per storlek\./);
    for (const size of SIZES) type('Svart', size, '100000');
    fireEvent.click(tile('Vit'));
    for (const size of SIZES.slice(0, 3)) type('Vit', size, '100000');
    expect(text('[data-cq-pieces]')).toBe('1100000 st');
    fireEvent.click(addButton());
    expect(plain(screen.getByRole('status').textContent)).toMatch(/En förfrågan rymmer högst 1.?000.?000 st\. Minska antalen\./);
    expect(stored()).toEqual([]);
  });

  it('the owner preview of a draft cannot add', () => {
    renderGrid({ state: makeState({ isDraftPreview: true }) });
    type('Svart', 'XS', '5');
    fireEvent.click(addButton());
    expect(screen.getByRole('status').textContent).toContain('Produkten är inte publicerad ännu.');
    expect(stored()).toEqual([]);
  });
});

describe('the page around the grid', () => {
  it('flags the page while mounted, so the phase 6 bar steps aside', () => {
    const { unmount } = renderGrid();
    expect(document.documentElement.dataset.catalogGrid).toBe('');
    expect(document.querySelector('[data-catalog-grid]')).not.toBeNull();
    unmount();
    expect(document.documentElement.dataset.catalogGrid).toBeUndefined();
  });

  it('never links to the cart or the checkout', () => {
    renderGrid();
    type('Svart', 'XS', '5');
    fireEvent.click(addButton());
    expect(document.body.innerHTML).not.toMatch(/href="[^"]*\/(cart|checkout)/);
  });

  it('the summary sticks on phones only while pieces are typed, unless the block switches it off', () => {
    renderGrid();
    const summary = () => document.querySelector('[data-cq-summary]')!;
    expect(summary().hasAttribute('data-sticky')).toBe(false);
    type('Svart', 'XS', '5');
    expect(summary().hasAttribute('data-sticky')).toBe(true);
    cleanup();
    renderGrid({ settings: { sticky_summary: false } });
    type('Svart', 'XS', '5');
    expect(summary().hasAttribute('data-sticky')).toBe(false);
  });
});
