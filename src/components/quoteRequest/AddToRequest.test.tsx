import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The minimal "add to request" entry of a product page (store app
// `catalog_quote`, plans/namez-business/PHASE6-DESIGN.md, section 6.3): the
// server slot, the client bar and the drawer it opens.

const preview = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock('next/dynamic', async () => {
  // The drawer is code-split in the app; here it is the real component.
  const mod = await import('./RequestBasketDrawer');
  return { default: () => mod.RequestBasketDrawer };
});
// The bar sits behind a lazy boundary in the app (its own chunk); here the
// boundary is the real bar, so the markup can be read at once.
vi.mock('./AddToRequestLazy', async () => ({ AddToRequestLazy: (await import('./AddToRequestBar')).AddToRequestBar }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/lib/quoteRequest/api', async (original) => ({
  ...(await original<typeof import('@/lib/quoteRequest/api')>()),
  previewQuote: (...args: unknown[]) => preview.fn(...args),
}));

import { AddToRequestSlot, requestBarVariants } from './AddToRequestSlot';
import { quoteBasket, quoteBasketKey, resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';

const STORE = { id: '7a1d3c4e-0000-4000-8000-00000000aaaa', apps: { catalog_quote: { enabled: true } } };
const V = (n: number) => `3f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;
const PRODUCT = {
  id: '3f0c1c1e-0b7e-4a57-9a53-000000000001',
  status: 'PUBLISHED',
  translations: [
    { locale: 'sv', variant_option_labels: { values: { Colour: { Black: 'Svart' } } } },
    { locale: 'en', variant_option_labels: null },
  ],
  variants: [
    { id: V(11), sku: 'TS-S-BLK', price: 89, options: { Colour: 'Black', Size: 'S' }, is_active: true },
    { id: V(12), sku: 'TS-M-BLK', price: 89.5, options: { Colour: 'Black', Size: 'M' }, is_active: true },
    { id: V(13), sku: 'TS-L-BLK', price: 95, options: { Colour: 'Black', Size: 'L' }, is_active: false },
    { id: V(14), sku: 'TS-ONE', price: 70, options: {} as Record<string, string> },
  ],
};

const slot = (over: Partial<Parameters<typeof AddToRequestSlot>[0]> = {}) => (
  <AddToRequestSlot store={STORE} storeSlug="demo" product={PRODUCT} locale="sv" currency="SEK" linkPrefix="" {...over} />
);

const priced = (variantId: string, quantity: number, title = 'T-shirt') => ({
  variant_id: variantId,
  product_id: PRODUCT.id,
  quantity,
  title,
  product_slug: 't-shirt',
  supplier_ref: 'ST2000',
  model_ref: 'ST2000',
  colour: 'Svart',
  size: 'S',
  options: [
    { name: 'Colour', value: 'Black', name_label: 'Färg', value_label: 'Svart' },
    { name: 'Size', value: 'S', name_label: 'Storlek', value_label: 'S' },
  ],
  image_url: null,
  list_unit_price: 89,
  unit_price: 89,
  tier_pct: 0,
  tier_label: null,
  line_total: 89 * quantity,
});

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  preview.fn.mockReset();
  preview.fn.mockImplementation(async (_slug: string, body: { lines: { variant_id: string; quantity: number }[] }) => ({
    currency: 'SEK',
    lines: body.lines.map((l) => priced(l.variant_id, l.quantity)),
    unavailable: [],
    total_pieces: body.lines.reduce((n, l) => n + l.quantity, 0),
    estimated_total: body.lines.reduce((n, l) => n + l.quantity * 89, 0),
  }));
});

describe('AddToRequestSlot (server)', () => {
  it('lists the active variants with their option labels of the locale and the listed price', () => {
    const variants = requestBarVariants(PRODUCT, 'sv', 'SEK');
    expect(variants.map((v) => v.id)).toEqual([V(11), V(12), V(14)]);
    expect(variants[0].label).toMatch(/^Svart \/ S · /);
    expect(variants[0].label).toContain('89');
    // No options: the article number names the variant.
    expect(variants[2].label).toMatch(/^TS-ONE · /);
    // Another locale never borrows labels.
    expect(requestBarVariants(PRODUCT, 'en', 'SEK')[0].label).toMatch(/^Black \/ S · /);
  });

  it('renders nothing for a DRAFT preview or a product without an active variant', () => {
    expect(renderToStaticMarkup(slot({ product: { ...PRODUCT, status: 'DRAFT' } }))).toBe('');
    expect(renderToStaticMarkup(slot({ product: { ...PRODUCT, variants: [] } }))).toBe('');
    expect(renderToStaticMarkup(slot({ product: { ...PRODUCT, variants: undefined } }))).toBe('');
    expect(renderToStaticMarkup(slot({ product: { ...PRODUCT, variants: [{ ...PRODUCT.variants[0], is_active: false }] } }))).toBe('');
  });

  it('the server markup is a labelled region with a form, in the page locale, showing an empty request', () => {
    const html = renderToStaticMarkup(slot());
    expect(html).toContain('data-quote-bar=""');
    expect(html).toContain('aria-label="Offertförfrågan"');
    expect(html).toContain('Lägg till i förfrågan');
    expect(html).toContain('Öppna förfrågan (0)');
    // The drawer is not part of the page until it is opened.
    expect(html).not.toContain('role="dialog"');
    // English texts for a locale without its own file.
    expect(renderToStaticMarkup(slot({ locale: 'ku' }))).toContain('Add to request');
  });
});

describe('AddToRequestBar', () => {
  it('every control has a label', () => {
    render(slot());
    expect(screen.getByRole('region', { name: 'Offertförfrågan' })).toBeInTheDocument();
    expect(screen.getByLabelText('Variant')).toHaveProperty('tagName', 'SELECT');
    expect(screen.getByLabelText('Antal')).toHaveAttribute('type', 'number');
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });

  it('adds the chosen variant and quantity to the basket of this store', () => {
    render(slot());
    fireEvent.change(screen.getByLabelText('Variant'), { target: { value: V(12) } });
    fireEvent.change(screen.getByLabelText('Antal'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lägg till i förfrågan' }));
    expect(quoteBasket.getSnapshot(STORE.id).lines.map((l) => [l.variant_id, l.product_id, l.quantity])).toEqual([[V(12), PRODUCT.id, 25]]);
    expect(window.localStorage.getItem(quoteBasketKey(STORE.id))).toContain(V(12));
    expect(window.localStorage.getItem('guest_cart')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Tillagd i din förfrågan.');
    expect(screen.getByRole('button', { name: 'Öppna förfrågan (25)' })).toBeInTheDocument();
    // Enter in the quantity field submits the same form.
    fireEvent.submit(screen.getByLabelText('Antal').closest('form')!);
    expect(screen.getByRole('button', { name: 'Öppna förfrågan (50)' })).toBeInTheDocument();
  });

  it('an invalid quantity adds nothing, says why and marks the field', () => {
    render(slot());
    for (const bad of ['', '0', '-4', 'abc']) {
      fireEvent.change(screen.getByLabelText('Antal'), { target: { value: bad } });
      fireEvent.click(screen.getByRole('button', { name: 'Lägg till i förfrågan' }));
      expect(screen.getByRole('status')).toHaveTextContent('Ange ett heltal som är minst 1.');
      expect(screen.getByLabelText('Antal')).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Antal')).toHaveFocus();
    }
    expect(quoteBasket.getSnapshot(STORE.id).lines).toEqual([]);
    // Typing again clears the message.
    fireEvent.change(screen.getByLabelText('Antal'), { target: { value: '3' } });
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByLabelText('Antal')).not.toHaveAttribute('aria-invalid');
  });

  it('falls back to the store slug as basket key when the payload has no id', () => {
    render(slot({ store: {} }));
    fireEvent.click(screen.getByRole('button', { name: 'Lägg till i förfrågan' }));
    expect(window.localStorage.getItem(quoteBasketKey('demo'))).not.toBeNull();
  });

  it('follows a basket change made elsewhere', () => {
    render(slot());
    act(() => {
      quoteBasket.add(STORE.id, { variant_id: V(11), product_id: PRODUCT.id, quantity: 7 });
    });
    expect(screen.getByRole('button', { name: 'Öppna förfrågan (7)' })).toBeInTheDocument();
  });
});

describe('RequestBasketDrawer', () => {
  const open = async () => {
    render(slot({ linkPrefix: '/sv' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lägg till i förfrågan' }));
    const opener = screen.getByRole('button', { name: 'Öppna förfrågan (1)' });
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(opener);
    return { opener, dialog: await screen.findByRole('dialog', { name: 'Din förfrågan' }) };
  };

  it('is a modal dialog that takes the focus; no price request before it opens', async () => {
    render(slot());
    fireEvent.click(screen.getByRole('button', { name: 'Lägg till i förfrågan' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await new Promise((r) => setTimeout(r, 450));
    expect(preview.fn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Öppna förfrågan (1)' }));
    const dialog = await screen.findByRole('dialog', { name: 'Din förfrågan' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Stäng' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Öppna förfrågan (1)' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the server names and prices; the request carries ids and quantities only', async () => {
    await open();
    expect(await screen.findByText('T-shirt')).toBeInTheDocument();
    expect(screen.getByText('Svart / S')).toBeInTheDocument();
    expect(preview.fn).toHaveBeenCalledTimes(1);
    const [slug, body] = preview.fn.mock.calls[0] as [string, Record<string, unknown>];
    expect(slug).toBe('demo');
    expect(body).toEqual({ lines: [{ variant_id: V(11), quantity: 1 }], locale: 'sv' });
    expect(screen.getByRole('link', { name: 'Granska och skicka förfrågan' })).toHaveAttribute('href', '/sv/request/basket');
  });

  it('edits a quantity and removes a line', async () => {
    await open();
    const quantity = await screen.findByLabelText('Antal av T-shirt');
    fireEvent.change(quantity, { target: { value: '40' } });
    expect(quoteBasket.getSnapshot(STORE.id).lines[0].quantity).toBe(40);
    // An emptied field changes nothing and snaps back on blur.
    fireEvent.change(quantity, { target: { value: '' } });
    expect(quoteBasket.getSnapshot(STORE.id).lines[0].quantity).toBe(40);
    fireEvent.blur(quantity);
    expect(quantity).toHaveValue(40);
    fireEvent.click(screen.getByRole('button', { name: 'Ta bort T-shirt' }));
    expect(quoteBasket.getSnapshot(STORE.id).lines).toEqual([]);
    expect(screen.getByText('Din förfrågan är tom.')).toBeInTheDocument();
  });

  it('Escape, the close button and the backdrop close it and give the focus back', async () => {
    const { opener } = await open();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();

    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: 'Stäng' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();

    fireEvent.click(opener);
    await screen.findByRole('dialog');
    fireEvent.click(document.querySelector('[data-quote-drawer] > [aria-hidden="true"]')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps Tab inside the dialog', async () => {
    const { dialog } = await open();
    await screen.findByText('T-shirt');
    const items = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button, input'));
    const first = items[0];
    const last = items[items.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('marks a line the server no longer offers and tells when prices fail to load', async () => {
    preview.fn.mockImplementation(async () => ({ currency: 'SEK', lines: [], unavailable: [V(11)], total_pieces: 0, estimated_total: 0 }));
    await open();
    expect(await screen.findByText('Finns inte längre')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Antal av/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Ta bort Finns inte längre' })).toBeInTheDocument();

    preview.fn.mockRejectedValue(new Error('offline'));
    act(() => {
      quoteBasket.add(STORE.id, { variant_id: V(12), product_id: PRODUCT.id, quantity: 2 });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Priserna kunde inte hämtas.');
  });
});
