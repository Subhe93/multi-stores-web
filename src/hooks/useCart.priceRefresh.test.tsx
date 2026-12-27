import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { CartProvider, useCart } from '@/hooks/useCart';
import type { CartItem } from '@/hooks/useCart';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { useCartAvailabilityCheck } from '@/components/cart/UnavailableRemovedNotice';
import { PricesRefreshedNotice } from '@/components/cart/PricesRefreshedNotice';
import { OrderSummary } from '@/components/checkout/OrderSummary';
import { GUEST_CART_KEY } from '@/lib/guestCart';
import { formatPrice } from '@/lib/format';

// Stale guest prices: a guest line keeps the unit price stored when it was
// added. The load probe the cart and checkout pages run once per mount
// (`useCartAvailabilityCheck` -> POST /orders/quote) now also refreshes the
// stored prices from its answer. Real provider, real probe hook, real
// checkout summary; only the network is mocked. All numbers are invented.

const api = vi.fn();
vi.mock('@/lib/api', () => ({ api: (...args: unknown[]) => api(...args), resolveMediaUrl: (u?: string) => u ?? '' }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: false, settings: {} }) }));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));

const probe: { cart: ReturnType<typeof useCart> | null } = { cart: null };
const t = (key: string) => key;
const SEK = (n: number) => formatPrice(n, 'SEK', 'sv');

/** What both pages do on load: run the probe once, show the notice and the lines. */
function Page() {
  const c = useCart();
  useCartAvailabilityCheck();
  useEffect(() => {
    probe.cart = c;
  });
  return (
    <div>
      <PricesRefreshedNotice />
      <div data-testid="summary">
        <OrderSummary
          items={c.items} subtotal={c.subtotal} discount={0} total={c.total} currency="SEK"
          coupon={null} couponCode="" setCouponCode={() => undefined} couponLoading={false} couponError=""
          onApplyCoupon={() => undefined} onRemoveCoupon={() => undefined}
          shippingCost={null} shippingEstimate={null} shippingLoading={false} shippingError=""
          effectiveShipping={0} t={t}
        />
      </div>
    </div>
  );
}

function tree(token: string | null = null, buyer?: 'company') {
  return (
    <CheckoutSettingsProvider value={null}>
      <CartProvider token={token} storeId="s1" marketKey="se" storeCurrency="SEK" buyer={buyer}>
        <Page />
      </CartProvider>
    </CheckoutSettingsProvider>
  );
}

const line = (over: Partial<CartItem> = {}): CartItem => ({
  id: 'local_1', productId: 'p1', title: 'Mug', price: 120, quantity: 2, bundleOfferId: null, ...over,
});
const seed = (lines: CartItem[]) => localStorage.setItem(GUEST_CART_KEY, JSON.stringify(lines));
const stored = () => JSON.parse(localStorage.getItem(GUEST_CART_KEY) ?? '[]') as CartItem[];
const quoteCalls = () => api.mock.calls.filter((c) => c[0] === '/orders/quote');
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);
const summary = () => screen.getByTestId('summary');
const notice = () => screen.queryByText('cart.pricesRefreshed');

/** A quote item as the API answers it for a guest line. */
function quoted(l: CartItem, over: Record<string, unknown> = {}) {
  return {
    product_id: l.customProductId ? null : l.productId,
    custom_product_id: l.customProductId ?? null,
    variant_id: l.variantId ?? null,
    bundle_offer_id: l.bundleOfferId ?? null,
    quantity: l.quantity,
    unit_price: l.price,
    original_unit_price: null,
    total_price: l.price * l.quantity,
    tax_rate_bp: 2500,
    tax_amount: 0,
    tax_class_key: null,
    ...over,
  };
}
const answer = (items: unknown[]) => ({ items, subtotal: 0, total: 0, currency: 'SEK' });

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function settled() {
  await waitFor(() => expect(quoteCalls()).toHaveLength(1));
  await act(async () => {
    await Promise.resolve();
  });
}

describe('guest cart: stored line prices follow the load probe', () => {
  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    probe.cart = null;
  });

  it('price drop: the line, the client subtotal and localStorage take the server price', async () => {
    const l = line();
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 95 })]));
    render(tree());
    await waitFor(() => expect(probe.cart!.items[0]?.price).toBe(95));
    expect(summary().textContent).toContain(SEK(190));
    expect(summary().textContent).not.toContain(SEK(240));
    expect(probe.cart!.subtotal).toBe(190);
    expect(probe.cart!.items[0]!.quantity).toBe(2);
    await waitFor(() => expect(stored()[0]!.price).toBe(95));
    expect(stored()[0]).toEqual({ ...l, price: 95 });
    expect(notice()).not.toBeNull();
    // One probe, no extra request.
    expect(quoteCalls()).toHaveLength(1);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('price rise: same path, the higher price is shown and stored', async () => {
    const l = line();
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 149.5 })]));
    render(tree());
    await waitFor(() => expect(probe.cart!.items[0]?.price).toBe(149.5));
    expect(summary().textContent).toContain(SEK(299));
    await waitFor(() => expect(stored()[0]!.price).toBe(149.5));
    expect(notice()).not.toBeNull();
  });

  it('the probe body is what it was before: store, market and the lines only', async () => {
    const l = line({ variantId: 'v1' });
    seed([l]);
    api.mockResolvedValue(answer([quoted(l)]));
    render(tree());
    await settled();
    expect(bodyOf(quoteCalls()[0]!)).toEqual({
      store_id: 's1',
      market_key: 'se',
      lines: [{ quantity: 2, product_id: 'p1', variant_id: 'v1' }],
    });
  });

  it('nothing differs: same line objects, same markup, same stored JSON, no notice', async () => {
    const lines = [line(), line({ id: 'local_2', productId: 'p2', title: 'Cap', price: 40, quantity: 1 })];
    seed(lines);
    const before = localStorage.getItem(GUEST_CART_KEY);
    const d = deferred<unknown>();
    api.mockReturnValue(d.promise);
    render(tree());
    await waitFor(() => expect(probe.cart!.items).toHaveLength(2));
    const itemsBefore = probe.cart!.items;
    const markupBefore = summary().innerHTML;
    await act(async () => {
      d.resolve(answer(lines.map((l) => quoted(l))));
      await d.promise;
    });
    expect(probe.cart!.items).toBe(itemsBefore);
    expect(summary().innerHTML).toBe(markupBefore);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBe(before);
    expect(notice()).toBeNull();
    expect(probe.cart!.pricesRefreshed).toBe(false);
  });

  it('tax rate: a stored rate follows the server; no price notice for a person', async () => {
    const l = line({ taxRateBp: 2500 });
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { tax_rate_bp: 1200 })]));
    render(tree());
    await waitFor(() => expect(probe.cart!.items[0]?.taxRateBp).toBe(1200));
    expect(probe.cart!.items[0]!.price).toBe(120);
    await waitFor(() => expect(stored()[0]!.taxRateBp).toBe(1200));
    expect(notice()).toBeNull();
  });

  it('tax rate: the company view (net display) does get the notice', async () => {
    const l = line({ taxRateBp: 2500 });
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { tax_rate_bp: 1200 })]));
    render(tree(null, 'company'));
    await waitFor(() => expect(probe.cart!.items[0]?.taxRateBp).toBe(1200));
    expect(notice()).not.toBeNull();
  });

  it('bundle line: unit price and the struck-through original both follow the server', async () => {
    const l = line({ bundleOfferId: 'b1', price: 90, bundleOriginalUnitPrice: 120, bundleCartQuantity: 2, bundleTitle: 'Duo' });
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 105, original_unit_price: 140 })]));
    render(tree());
    await waitFor(() => expect(probe.cart!.items[0]?.price).toBe(105));
    expect(probe.cart!.items[0]!.bundleOriginalUnitPrice).toBe(140);
    expect(summary().textContent).toContain(SEK(210));
    expect(summary().textContent).toContain(SEK(280));
    expect(summary().textContent).not.toContain(SEK(180));
    await waitFor(() => expect(stored()[0]).toEqual({ ...l, price: 105, bundleOriginalUnitPrice: 140 }));
    expect(bodyOf(quoteCalls()[0]!).lines).toEqual([{ quantity: 2, product_id: 'p1', bundle_offer_id: 'b1' }]);
  });

  it('a line removed during the request: the others are patched by line, not by index', async () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    const c = line({ id: 'local_c', productId: 'pc', price: 30, quantity: 1 });
    seed([a, b, c]);
    const d = deferred<unknown>();
    api.mockReturnValue(d.promise);
    render(tree());
    await waitFor(() => expect(quoteCalls()).toHaveLength(1));
    await act(async () => {
      await probe.cart!.removeItem('local_a');
    });
    expect(probe.cart!.items.map((i) => i.id)).toEqual(['local_b', 'local_c']);
    await act(async () => {
      d.resolve(answer([quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 }), quoted(c, { unit_price: 33 })]));
      await d.promise;
    });
    await waitFor(() => expect(probe.cart!.items.map((i) => [i.id, i.price])).toEqual([['local_b', 22], ['local_c', 33]]));
    await waitFor(() => expect(stored().map((i) => [i.id, i.price])).toEqual([['local_b', 22], ['local_c', 33]]));
  });

  it('a quantity changed during the request: the unit price is patched, the new quantity stays', async () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    seed([a, b]);
    const d = deferred<unknown>();
    api.mockReturnValue(d.promise);
    render(tree());
    await waitFor(() => expect(quoteCalls()).toHaveLength(1));
    await act(async () => {
      await probe.cart!.updateQuantity('local_a', 4);
    });
    await act(async () => {
      d.resolve(answer([quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })]));
      await d.promise;
    });
    await waitFor(() => expect(probe.cart!.items[1]!.price).toBe(22));
    expect(probe.cart!.items[0]).toMatchObject({ id: 'local_a', price: 11, quantity: 4 });
    expect(probe.cart!.items[1]!.quantity).toBe(1);
    await waitFor(() => expect(stored().map((i) => [i.price, i.quantity])).toEqual([[11, 4], [22, 1]]));
  });

  it('a line unavailable in the market is not probed and the answer does not shift onto it', async () => {
    const hidden = line({ id: 'local_h', productId: 'ph', price: 999, quantity: 1, unavailableInMarket: true });
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    seed([hidden, a, b]);
    api.mockResolvedValue(answer([quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })]));
    render(tree());
    await waitFor(() => expect(probe.cart!.items.map((i) => i.price)).toEqual([999, 11, 22]));
    expect(bodyOf(quoteCalls()[0]!).lines).toEqual([
      { quantity: 1, product_id: 'pa' },
      { quantity: 1, product_id: 'pb' },
    ]);
    expect(probe.cart!.items[0]!.unavailableInMarket).toBe(true);
    await waitFor(() => expect(stored().map((i) => i.price)).toEqual([999, 11, 22]));
  });

  it('a failed quote changes nothing', async () => {
    const l = line();
    seed([l]);
    const before = localStorage.getItem(GUEST_CART_KEY);
    api.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    render(tree());
    await settled();
    expect(probe.cart!.items[0]!.price).toBe(120);
    expect(localStorage.getItem(GUEST_CART_KEY)).toBe(before);
    expect(notice()).toBeNull();
  });

  it('a partial quote (fewer items, a missing price, another line) changes nothing', async () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    for (const items of [
      [quoted(a, { unit_price: 11 })],
      [quoted(a, { unit_price: 11 }), { ...quoted(b), unit_price: undefined }],
      [quoted(b, { unit_price: 22 }), quoted(a, { unit_price: 11 })],
      [{ unit_price: 11 }, { unit_price: 22 }],
    ]) {
      localStorage.clear();
      api.mockReset();
      seed([a, b]);
      const before = localStorage.getItem(GUEST_CART_KEY);
      api.mockResolvedValue(answer(items));
      const view = render(tree());
      await settled();
      expect(probe.cart!.items.map((i) => i.price)).toEqual([10, 20]);
      expect(localStorage.getItem(GUEST_CART_KEY)).toBe(before);
      expect(notice()).toBeNull();
      view.unmount();
    }
  });

  it('the notice can be dismissed and the prices stay', async () => {
    const l = line();
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 95 })]));
    render(tree());
    await waitFor(() => expect(notice()).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'cart.couponNoticeDismiss' }));
    expect(notice()).toBeNull();
    expect(probe.cart!.items[0]!.price).toBe(95);
  });

  it('the notice goes with the cart it was raised for: emptied, then a new product added', async () => {
    const l = line();
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 95 })]));
    render(tree());
    await waitFor(() => expect(notice()).not.toBeNull());
    await act(async () => {
      await probe.cart!.clearCart();
    });
    expect(notice()).toBeNull();
    await act(async () => {
      await probe.cart!.addItem('p9', null, 1, undefined, { title: 'Cap', price: 30 });
    });
    expect(probe.cart!.items).toHaveLength(1);
    expect(notice()).toBeNull();
  });

  it('the notice goes when the last line is removed, and stays away for the next product', async () => {
    const l = line();
    seed([l]);
    api.mockResolvedValue(answer([quoted(l, { unit_price: 95 })]));
    render(tree());
    await waitFor(() => expect(notice()).not.toBeNull());
    await act(async () => {
      await probe.cart!.removeItem('local_1');
    });
    await waitFor(() => expect(notice()).toBeNull());
    await act(async () => {
      await probe.cart!.addItem('p9', null, 1, undefined, { title: 'Cap', price: 30 });
    });
    expect(notice()).toBeNull();
  });

  it('the notice goes when the visitor logs in', async () => {
    const l = line();
    seed([l]);
    api.mockImplementation(async (path: string) => (path === '/orders/quote' ? answer([quoted(l, { unit_price: 95 })]) : null));
    const view = render(tree());
    await waitFor(() => expect(notice()).not.toBeNull());
    view.rerender(tree('tok'));
    await waitFor(() => expect(notice()).toBeNull());
  });

  it('another tab changed the line during the request: its values win, nothing is mis-patched', async () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    seed([a, b]);
    const d = deferred<unknown>();
    api.mockReturnValue(d.promise);
    render(tree());
    await waitFor(() => expect(quoteCalls()).toHaveLength(1));
    // The other tab re-priced line a (same id) and dropped line b.
    const other = [{ ...a, price: 14 }];
    await act(async () => {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(other));
      window.dispatchEvent(
        new StorageEvent('storage', { key: GUEST_CART_KEY, newValue: JSON.stringify(other), storageArea: localStorage }),
      );
    });
    await waitFor(() => expect(probe.cart!.items.map((i) => [i.id, i.price])).toEqual([['local_a', 14]]));
    await act(async () => {
      d.resolve(answer([quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })]));
      await d.promise;
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(probe.cart!.items.map((i) => [i.id, i.price])).toEqual([['local_a', 14]]);
    expect(stored().map((i) => [i.id, i.price])).toEqual([['local_a', 14]]);
    expect(notice()).toBeNull();
  });

  it('two overlapping probes: the second answer finds the first applied and changes nothing more', async () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    seed([a]);
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    api.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(tree());
    await waitFor(() => expect(quoteCalls()).toHaveLength(1));
    // A second probe of the same cart state, started by hand while the first is in flight.
    let pending: Promise<void> | undefined;
    act(() => {
      pending = probe.cart!.checkCartAvailability();
    });
    await waitFor(() => expect(quoteCalls()).toHaveLength(2));
    await act(async () => {
      first.resolve(answer([quoted(a, { unit_price: 11 })]));
      await first.promise;
    });
    await waitFor(() => expect(probe.cart!.items[0]!.price).toBe(11));
    // The owner changed the price again between the two answers.
    await act(async () => {
      second.resolve(answer([quoted(a, { unit_price: 12 })]));
      await pending;
    });
    expect(probe.cart!.items.map((i) => [i.id, i.price, i.quantity])).toEqual([['local_a', 11, 1]]);
    await waitFor(() => expect(stored().map((i) => i.price)).toEqual([11]));
  });

  it('re-adding the product adopts the price of the add (quantity added, stored too)', async () => {
    seed([line()]);
    api.mockResolvedValue(answer([quoted(line())]));
    render(tree());
    await settled();
    await act(async () => {
      await probe.cart!.addItem('p1', null, 1, undefined, { title: 'Mug', price: 95 });
    });
    expect(probe.cart!.items).toHaveLength(1);
    expect(probe.cart!.items[0]).toMatchObject({ price: 95, quantity: 3 });
    await waitFor(() => expect(stored()[0]).toMatchObject({ price: 95, quantity: 3 }));
  });
});

describe('logged-in cart: priced by the server, never patched by the probe', () => {
  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    probe.cart = null;
  });

  it('the probe answer is ignored and nothing is written to the guest cart', async () => {
    const serverLine = { id: 'c1', product_id: 'p1', quantity: 2, price: 120, title: 'Mug' };
    api.mockImplementation((path: string) => {
      if (path.startsWith('/cart')) return Promise.resolve({ items: [serverLine] });
      if (path === '/orders/quote') {
        return Promise.resolve(answer([{ product_id: 'p1', custom_product_id: null, variant_id: null, bundle_offer_id: null, quantity: 2, unit_price: 95, original_unit_price: null, tax_rate_bp: 2500 }]));
      }
      return Promise.resolve({});
    });
    render(tree('jwt'));
    await waitFor(() => expect(probe.cart!.items).toHaveLength(1));
    const itemsBefore = probe.cart!.items;
    await settled();
    // A logged-in probe sends no lines (the server prices its own cart).
    expect('lines' in bodyOf(quoteCalls()[0]!)).toBe(false);
    expect(probe.cart!.items).toBe(itemsBefore);
    expect(probe.cart!.items[0]!.price).toBe(120);
    expect(probe.cart!.pricesRefreshed).toBe(false);
    expect(notice()).toBeNull();
    expect(localStorage.getItem(GUEST_CART_KEY)).toBeNull();
  });
});
