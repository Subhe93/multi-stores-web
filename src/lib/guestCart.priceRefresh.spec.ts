import { describe, expect, it } from 'vitest';
import type { CartItem } from '@/hooks/useCart';
import { addGuestLine, refreshGuestLinePrices } from './guestCart';

// Guest lines keep the unit price stored at add time. The cart / checkout
// load probe (POST /orders/quote) answers with the server's current pricing;
// `refreshGuestLinePrices` replaces stored values that no longer match, and
// a re-add adopts the price the product page just read. Invented numbers.

function line(over: Partial<CartItem> = {}): CartItem {
  return { id: 'local_1', productId: 'p1', title: 'Mug', price: 120, quantity: 2, bundleOfferId: null, ...over };
}

/** A quote item as the API answers it for `l` (echo of the line + pricing). */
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

describe('refreshGuestLinePrices', () => {
  it('a price drop replaces the stored unit price', () => {
    const cart = [line()];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 95 })], currency: 'SEK' });
    expect(res.items[0]!.price).toBe(95);
    expect(res.pricesChanged).toBe(true);
    expect(res.taxChanged).toBe(false);
  });

  it('a price rise replaces the stored unit price', () => {
    const cart = [line()];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 149.5 })], currency: 'SEK' });
    expect(res.items[0]!.price).toBe(149.5);
    expect(res.pricesChanged).toBe(true);
  });

  it('only the differing values change: quantity, id, title and every other key stay', () => {
    const cart = [line({ variantId: 'v1', variant: 'Blue', imageUrl: '/m.png', stockOnHand: 7, displayLocale: 'sv' })];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 95 })], currency: 'SEK' });
    expect(res.items[0]).toEqual({ ...cart[0]!, price: 95 });
    expect(Object.keys(res.items[0]!)).toEqual(Object.keys(cart[0]!));
  });

  it('nothing differs: the very same array comes back (no write, no notice)', () => {
    const cart = [line(), line({ id: 'local_2', productId: 'p2', price: 40, quantity: 1 })];
    const res = refreshGuestLinePrices(cart, cart, { items: cart.map((l) => quoted(l)), currency: 'SEK' });
    expect(res.items).toBe(cart);
    expect(res.pricesChanged).toBe(false);
    expect(res.taxChanged).toBe(false);
  });

  it('a sub-cent difference (client-side bundle arithmetic) is not a change', () => {
    const cart = [line({ price: 33.333333 })];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 33.33 })] });
    expect(res.items).toBe(cart);
  });

  it('tax rate: replaced on a line that stores one, flagged separately from prices', () => {
    const cart = [line({ taxRateBp: 2500 })];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { tax_rate_bp: 1200 })] });
    expect(res.items[0]!.taxRateBp).toBe(1200);
    expect(res.items[0]!.price).toBe(120);
    expect(res.taxChanged).toBe(true);
    expect(res.pricesChanged).toBe(false);
  });

  it('tax rate: a line that stores none keeps its shape (stores without the b2b app)', () => {
    const cart = [line()];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { tax_rate_bp: 1200 })] });
    expect(res.items).toBe(cart);
    expect('taxRateBp' in res.items[0]!).toBe(false);
  });

  it('bundle line: effective unit price and the original ("was") price both follow the server', () => {
    const cart = [line({ bundleOfferId: 'b1', price: 90, bundleOriginalUnitPrice: 120, bundleCartQuantity: 2, bundleTitle: 'Duo' })];
    const res = refreshGuestLinePrices(cart, cart, {
      items: [quoted(cart[0]!, { unit_price: 105, original_unit_price: 140 })],
    });
    expect(res.items[0]).toEqual({ ...cart[0]!, price: 105, bundleOriginalUnitPrice: 140 });
    expect(res.pricesChanged).toBe(true);
  });

  it('a line without a bundle never gains an original price', () => {
    const cart = [line()];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 95, original_unit_price: 140 })] });
    expect(res.items[0]!.bundleOriginalUnitPrice).toBeUndefined();
  });

  it('currency: replaced only on a line that stores one', () => {
    const cart = [line({ currency: 'EUR' }), line({ id: 'local_2', productId: 'p2' })];
    const res = refreshGuestLinePrices(cart, cart, { items: cart.map((l) => quoted(l)), currency: 'SEK' });
    expect(res.items[0]!.currency).toBe('SEK');
    expect('currency' in res.items[1]!).toBe(false);
    expect(res.pricesChanged).toBe(true);
  });

  it('designer line: the price and the add-on amount inside it follow the quote', () => {
    const design = { id: 'd1', editable: true, proofUrl: null, addonsUnitPrice: 20 };
    const cart = [line({ designId: 'd1', price: 140, design })];
    const res = refreshGuestLinePrices(cart, cart, {
      items: [quoted(cart[0]!, { unit_price: 165, designer_addons: [{ key: 'a', qty: 1, unit_price: 25, amount: 25 }, { key: 'b', qty: 2, unit_price: 5, amount: 10 }] })],
    });
    expect(res.items[0]!.price).toBe(165);
    expect(res.items[0]!.design).toEqual({ ...design, addonsUnitPrice: 35 });
  });

  it('designer line: add-ons the server no longer prices leave no amount on the line', () => {
    const cart = [line({ designId: 'd1', price: 140, design: { id: 'd1', editable: true, proofUrl: null, addonsUnitPrice: 20 } })];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 120 })] });
    expect(res.items[0]!.price).toBe(120);
    expect(res.items[0]!.design).toEqual({ id: 'd1', editable: true, proofUrl: null });
  });

  it('custom product line: matched by the custom product id the probe sent', () => {
    const cart = [line({ productId: 'cp1', customProductId: 'cp1' })];
    const res = refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 99 })] });
    expect(res.items[0]!.price).toBe(99);
  });

  it('a line removed during the request: the others are patched, none by a shifted index', () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20 });
    const c = line({ id: 'local_c', productId: 'pc', price: 30 });
    const probed = [a, b, c];
    const quote = { items: [quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 }), quoted(c, { unit_price: 33 })] };
    const res = refreshGuestLinePrices([a, c], probed, quote);
    expect(res.items.map((i) => [i.id, i.price])).toEqual([['local_a', 11], ['local_c', 33]]);
  });

  it('a quantity changed during the request: the unit price is patched, the new quantity stays', () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20, quantity: 1 });
    // The answer echoes the probed quantities (1 and 1), not the cart's.
    const quote = { items: [quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })] };
    const now = [{ ...a, quantity: 5 }, b];
    const res = refreshGuestLinePrices(now, [a, b], quote);
    expect(res.items[0]).toEqual({ ...a, price: 11, quantity: 5 });
    expect(res.items[1]).toEqual({ ...b, price: 22 });
    expect(res.pricesChanged).toBe(true);
  });

  it('a quantity changed during the request and the price did not: the line object is untouched', () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10, quantity: 1 });
    const now = [{ ...a, quantity: 5 }];
    const res = refreshGuestLinePrices(now, [a], { items: [quoted(a)] });
    expect(res.items).toBe(now);
    expect(res.pricesChanged).toBe(false);
  });

  it('a line that became another line during the request (variant, bundle, values) is left alone', () => {
    const a = line({ variantId: 'v1', bundleOfferId: 'b1', customFields: { f1: 'ANNA' } });
    const quote = { items: [quoted(a, { unit_price: 95 })] };
    for (const now of [
      { ...a, variantId: 'v2' },
      { ...a, bundleOfferId: null },
      { ...a, customFields: { f1: 'OLLE' } },
      { ...a, productId: 'p9' },
      { ...a, price: 130 },
    ]) {
      const cart = [now];
      expect(refreshGuestLinePrices(cart, [a], quote).items).toBe(cart);
    }
  });

  it('a new line added during the request is not touched', () => {
    const a = line();
    const added = line({ id: 'local_new', productId: 'p1', variantId: 'v9', price: 500 });
    const res = refreshGuestLinePrices([a, added], [a], { items: [quoted(a, { unit_price: 95 })] });
    expect(res.items[0]!.price).toBe(95);
    expect(res.items[1]).toBe(added);
  });

  it('a line unavailable in the market is not probed: indexes refer to the probed list', () => {
    const hidden = line({ id: 'local_h', productId: 'ph', price: 999, unavailableInMarket: true });
    const a = line({ id: 'local_a', productId: 'pa', price: 10 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20 });
    const cart = [hidden, a, b];
    const probed = [a, b];
    const res = refreshGuestLinePrices(cart, probed, { items: [quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })] });
    expect(res.items.map((i) => i.price)).toEqual([999, 11, 22]);
    expect(res.items[0]).toBe(hidden);
  });

  it('a partial or malformed answer changes nothing', () => {
    const a = line({ id: 'local_a', productId: 'pa', price: 10 });
    const b = line({ id: 'local_b', productId: 'pb', price: 20 });
    const cart = [a, b];
    const good = [quoted(a, { unit_price: 11 }), quoted(b, { unit_price: 22 })];
    const answers: unknown[] = [
      null,
      undefined,
      {},
      { items: 'x' },
      { items: [] },
      // Fewer / more items than probed lines.
      { items: [good[0]] },
      { items: [...good, good[0]] },
      // One item without a usable price.
      { items: [good[0], { ...good[1], unit_price: undefined }] },
      { items: [good[0], { ...good[1], unit_price: '22' }] },
      { items: [good[0], { ...good[1], unit_price: Number.NaN }] },
      { items: [good[0], { ...good[1], unit_price: -1 }] },
      { items: [good[0], null] },
      // Items in another order, or for other lines / quantities.
      { items: [good[1], good[0]] },
      { items: [good[0], { ...good[1], variant_id: 'v9' }] },
      { items: [good[0], { ...good[1], bundle_offer_id: 'b9' }] },
      { items: [good[0], { ...good[1], quantity: 9 }] },
      // No echo of the line at all.
      { items: [{ unit_price: 11 }, { unit_price: 22 }] },
    ];
    for (const answer of answers) {
      const res = refreshGuestLinePrices(cart, cart, answer as never);
      expect(res.items).toBe(cart);
      expect(res.pricesChanged).toBe(false);
    }
  });

  it('an empty cart or an empty probe changes nothing', () => {
    const empty: CartItem[] = [];
    expect(refreshGuestLinePrices(empty, [], { items: [] }).items).toBe(empty);
    const a = line();
    expect(refreshGuestLinePrices(empty, [a], { items: [quoted(a, { unit_price: 1 })] }).items).toBe(empty);
  });

  it('does not mutate its inputs', () => {
    const cart = [line({ taxRateBp: 2500 })];
    const snapshot = JSON.stringify(cart);
    refreshGuestLinePrices(cart, cart, { items: [quoted(cart[0]!, { unit_price: 95, tax_rate_bp: 600 })], currency: 'SEK' });
    expect(JSON.stringify(cart)).toBe(snapshot);
  });
});

describe('addGuestLine: re-adding a product adopts the price of the add', () => {
  const id = () => 'local_1';

  it('the merged line takes the new price and tax rate, and the quantities add up', () => {
    let cart = addGuestLine([], 'p1', null, 1, undefined, { title: 'Mug', price: 120, taxRateBp: 2500 }, id);
    cart = addGuestLine(cart, 'p1', null, 2, undefined, { title: 'Mug', price: 95, taxRateBp: 1200 }, id);
    expect(cart).toHaveLength(1);
    expect(cart[0]!.quantity).toBe(3);
    expect(cart[0]!.price).toBe(95);
    expect(cart[0]!.taxRateBp).toBe(1200);
  });

  it('a price rise is adopted too', () => {
    let cart = addGuestLine([], 'p1', 'v1', 1, undefined, { price: 120 }, id);
    cart = addGuestLine(cart, 'p1', 'v1', 1, undefined, { price: 150 }, id);
    expect(cart[0]!.price).toBe(150);
  });

  it('an add without a price keeps the stored one; the line shape is unchanged', () => {
    const first = addGuestLine([], 'p1', null, 1, undefined, { title: 'Mug', price: 120 }, id);
    const again = addGuestLine(first, 'p1', null, 1, undefined, undefined, id);
    expect(again[0]).toEqual({ ...first[0]!, quantity: 2 });
    const noRate = addGuestLine(first, 'p1', null, 1, undefined, { price: 95 }, id);
    expect('taxRateBp' in noRate[0]!).toBe(false);
    expect(Object.keys(noRate[0]!)).toEqual(Object.keys(first[0]!));
  });

  it('bundle line: the original price of the add is adopted with the unit price', () => {
    const meta = { bundleOfferId: 'b1', bundleCartQuantity: 2 };
    let cart = addGuestLine([], 'p1', null, 2, undefined, { ...meta, price: 90, bundleOriginalUnitPrice: 120 }, id);
    cart = addGuestLine(cart, 'p1', null, 2, undefined, { ...meta, price: 105, bundleOriginalUnitPrice: 140 }, id);
    expect(cart).toHaveLength(1);
    expect(cart[0]!.quantity).toBe(4);
    expect(cart[0]!.price).toBe(105);
    expect(cart[0]!.bundleOriginalUnitPrice).toBe(140);
  });

  it('only the identical line is re-priced: another variant keeps its own price', () => {
    let cart = addGuestLine([], 'p1', 'v1', 1, undefined, { price: 120 }, () => 'local_1');
    cart = addGuestLine(cart, 'p1', 'v2', 1, undefined, { price: 130 }, () => 'local_2');
    cart = addGuestLine(cart, 'p1', 'v2', 1, undefined, { price: 99 }, () => 'local_3');
    expect(cart.map((i) => [i.variantId, i.price, i.quantity])).toEqual([['v1', 120, 1], ['v2', 99, 2]]);
  });
});
