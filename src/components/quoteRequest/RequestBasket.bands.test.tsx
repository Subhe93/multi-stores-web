import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Quantity bands in the request basket (store app `catalog_quote`, plans/
// namez-business/PHASE7-DESIGN.md, sections 3.5 and 9). The basket page and
// the drawer print the numbers of the server preview: band unit price, the
// listed price struck through, the band line, the total. The preview lines
// here are built with the shared band function, as the API builds them, so
// the numbers printed are the numbers of the product page for the same lines.

const api = vi.hoisted(() => ({ preview: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/components/auth/CustomerCaptcha', () => ({ CUSTOMER_CAPTCHA_ON: false, CustomerCaptcha: () => null }));
vi.mock('@/lib/quoteRequest/api', async (original) => ({
  ...(await original<typeof import('@/lib/quoteRequest/api')>()),
  previewQuote: (...args: unknown[]) => api.preview(...args),
}));

import { DEFAULT_QUOTE_TIERS, type QuoteTierScope } from '@multi-stores/core/quote-bands';
import { formatPrice } from '@/lib/format';
import { gridSummary } from '@/lib/quoteRequest/bands';
import { quoteBasket, resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { CATALOG_QUOTE_DEFAULTS } from '@/lib/quoteRequest/settings';
import { RequestBasketDrawer } from './RequestBasketDrawer';
import { RequestBasketPage } from './RequestBasketPage';

const STORE_ID = '7a1d3c4e-0000-4000-8000-00000000aaaa';
const TSHIRT = '3f0c1c1e-0b7e-4a57-9a53-000000000001';
const HOODIE = '3f0c1c1e-0b7e-4a57-9a53-000000000002';
const V = (n: number) => `3f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;
const CATALOG: Record<string, { product: string; title: string; size: string; price: number }> = {
  [V(11)]: { product: TSHIRT, title: 'T-shirt Classic', size: 'S', price: 70 },
  [V(12)]: { product: TSHIRT, title: 'T-shirt Classic', size: 'M', price: 75 },
  [V(21)]: { product: HOODIE, title: 'Hoodie Premium', size: 'L', price: 129 },
};
const labels = loadQuoteLabels('sv');
const plain = (text: string | null | undefined) => (text ?? '').replace(/[  ]/g, ' ');
const sek = (amount: number) => plain(formatPrice(amount, 'SEK', 'sv'));

/** The preview answer as the API builds it: the shared band function over the request lines. */
function serverPreview(lines: { variant_id: string; quantity: number }[], scope: QuoteTierScope, tiers = DEFAULT_QUOTE_TIERS) {
  const priced = gridSummary(
    lines.map((l) => ({ key: l.variant_id, group: CATALOG[l.variant_id].product, quantity: l.quantity, listPrice: CATALOG[l.variant_id].price })),
    { tiers, scope, currency: 'SEK' },
  );
  return {
    currency: 'SEK',
    lines: priced.lines.map((line) => ({
      variant_id: line.key,
      product_id: line.group,
      quantity: line.quantity,
      title: CATALOG[line.key].title,
      product_slug: null,
      supplier_ref: null,
      model_ref: null,
      colour: 'Svart',
      size: CATALOG[line.key].size,
      options: [],
      image_url: null,
      list_unit_price: line.listPrice,
      unit_price: line.unitPrice,
      tier_pct: line.pct,
      tier_label: line.label,
      line_total: line.lineTotal,
    })),
    unavailable: [],
    total_pieces: priced.totalPieces,
    estimated_total: priced.total,
  };
}

function fillBasket(quantities: [string, number][]) {
  for (const [variantId, quantity] of quantities) quoteBasket.add(STORE_ID, { variant_id: variantId, product_id: CATALOG[variantId].product, quantity });
}

const renderPage = () =>
  render(
    <RequestBasketPage
      storeId={STORE_ID}
      storeSlug="demo"
      locale="sv"
      settings={CATALOG_QUOTE_DEFAULTS}
      labels={{ basket: labels.basket, form: labels.form, errors: labels.errors }}
      linkPrefix=""
      vatNote="exkl. moms"
    />,
  );

const lineOf = (index: number) => document.querySelectorAll('[data-quote-line]')[index];
const text = (el: Element | null | undefined) => plain(el?.textContent);

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  api.preview.mockReset();
});

describe('basket page', () => {
  it('basket scope: one band for the request, band unit prices, listed prices struck through, the server total', async () => {
    // The parity vector "24 pieces over two products, 20 % on every line".
    fillBasket([
      [V(11), 10],
      [V(12), 6],
      [V(21), 8],
    ]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'basket'));
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('[data-quote-line]')).toHaveLength(3));

    expect(text(lineOf(0).querySelector('[data-quote-unit]'))).toBe(sek(56));
    expect(text(lineOf(0).querySelector('[data-quote-list]'))).toBe(sek(70));
    expect(text(lineOf(1).querySelector('[data-quote-unit]'))).toBe(sek(60));
    expect(text(lineOf(2).querySelector('[data-quote-unit]'))).toBe(sek(104));
    expect(text(lineOf(2).querySelector('[data-quote-list]'))).toBe(sek(129));
    expect(plain(lineOf(0).textContent)).toContain(`Ordinarie pris ${sek(70)}`);
    expect(plain(lineOf(0).textContent)).toContain(sek(560));

    expect(text(document.querySelector('[data-quote-band="request"] dd'))).toBe('Mängdrabatt 24-71 st: -20 %');
    // The screen-reader term is its own text, not a cut of the sentence.
    expect(document.querySelector('[data-quote-band="request"] dt')?.textContent).toBe('Mängdrabatt');
    expect(document.querySelector('[data-quote-band="group"]')).toBeNull();
    const totals = document.querySelector('[data-quote-totals]')!;
    expect(plain(totals.textContent)).toContain(sek(560 + 360 + 832));
    expect(plain(totals.textContent)).toContain('24');
  });

  it('model scope: each model shows its own band; no band line for the whole request', async () => {
    fillBasket([
      [V(11), 20],
      [V(12), 10],
      [V(21), 8],
    ]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'model'));
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('[data-quote-line]')).toHaveLength(3));
    const groups = [...document.querySelectorAll('[data-quote-group]')];
    expect(groups.map((g) => text(g.querySelector('[data-quote-band="group"]')))).toEqual(['Mängdrabatt 24-71 st: -20 %', 'Mängdrabatt 8-23 st: -10 %']);
    expect(document.querySelector('[data-quote-band="request"]')).toBeNull();
    expect(text(lineOf(2).querySelector('[data-quote-unit]'))).toBe(sek(117)); // 129 at 10 % = 116.1 -> 117
  });

  it('no discount reached (or bands off): the phase 6 view, no struck price, no band line', async () => {
    fillBasket([[V(11), 3]]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'basket'));
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('[data-quote-line]')).toHaveLength(1));
    expect(text(lineOf(0).querySelector('[data-quote-unit]'))).toBe(sek(70));
    expect(document.querySelector('[data-quote-list]')).toBeNull();
    expect(document.querySelector('[data-quote-band]')).toBeNull();
    expect(document.querySelector('[data-quote-basket] s')).toBeNull();
  });

  it('prints what the server sent, even where the browser would compute something else', async () => {
    fillBasket([[V(11), 24]]);
    // An answer no local formula gives: the page must not recompute it.
    api.preview.mockResolvedValue({
      ...serverPreview([{ variant_id: V(11), quantity: 24 }], 'basket'),
      lines: [{ ...serverPreview([{ variant_id: V(11), quantity: 24 }], 'basket').lines[0], unit_price: 41, tier_pct: 37.5, tier_label: '24-99', line_total: 999 }],
      estimated_total: 12345,
    });
    renderPage();
    await waitFor(() => expect(document.querySelectorAll('[data-quote-line]')).toHaveLength(1));
    expect(text(lineOf(0).querySelector('[data-quote-unit]'))).toBe(sek(41));
    expect(plain(lineOf(0).textContent)).toContain(sek(999));
    expect(text(document.querySelector('[data-quote-band="request"] dd'))).toBe('Mängdrabatt 24-99 st: -37,5 %');
    expect(plain(document.querySelector('[data-quote-totals]')!.textContent)).toContain(sek(12345));
  });

  it('the request sent for the preview names variants and quantities only', async () => {
    fillBasket([[V(11), 24]]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'basket'));
    renderPage();
    await waitFor(() => expect(api.preview).toHaveBeenCalled());
    const body = api.preview.mock.calls[0][1] as { lines: Record<string, unknown>[] };
    expect(body.lines).toEqual([{ variant_id: V(11), quantity: 24 }]);
    expect(JSON.stringify(body)).not.toMatch(/price|tier|band|pct|total/);
  });
});

describe('basket drawer', () => {
  const renderDrawer = () =>
    render(<RequestBasketDrawer open onClose={() => undefined} storeId={STORE_ID} storeSlug="demo" locale="sv" basketHref="/request/basket" labels={labels.drawer} />);

  it('shows the band, the band unit price beside the listed one, and the server total', async () => {
    fillBasket([
      [V(11), 10],
      [V(12), 6],
      [V(21), 8],
    ]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'basket'));
    renderDrawer();
    await waitFor(() => expect(document.querySelector('[data-quote-line-total]')).not.toBeNull());
    const dialog = screen.getByRole('dialog');
    expect([...dialog.querySelectorAll('[data-quote-unit]')].map(text)).toEqual([sek(56), sek(60), sek(104)]);
    expect([...dialog.querySelectorAll('[data-quote-list]')].map(text)).toEqual([sek(70), sek(75), sek(129)]);
    expect([...dialog.querySelectorAll('[data-quote-line-total]')].map(text)).toEqual([sek(560), sek(360), sek(832)]);
    expect(text(dialog.querySelector('[data-quote-band="request"] dd'))).toBe('Mängdrabatt 24-71 st: -20 %');
    expect(dialog.querySelector('[data-quote-band="request"] dt')?.textContent).toBe('Mängdrabatt');
    expect(plain(dialog.textContent)).toContain(sek(1752));
  });

  it('lines in different bands: no band line for the request', async () => {
    fillBasket([
      [V(11), 30],
      [V(21), 8],
    ]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'model'));
    renderDrawer();
    await waitFor(() => expect(document.querySelectorAll('[data-quote-line-total]')).toHaveLength(2));
    expect(document.querySelector('[data-quote-band]')).toBeNull();
    expect(document.querySelectorAll('[data-quote-list]')).toHaveLength(2);
  });

  it('no discount: the phase 6 line, nothing struck through', async () => {
    fillBasket([[V(11), 2]]);
    api.preview.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => serverPreview(body.lines, 'basket'));
    renderDrawer();
    await waitFor(() => expect(document.querySelector('[data-quote-line-total]')).not.toBeNull());
    expect(text(document.querySelector('[data-quote-line-total]'))).toBe(sek(140));
    expect(document.querySelector('[data-quote-drawer] s')).toBeNull();
    expect(document.querySelector('[data-quote-band]')).toBeNull();
  });
});
