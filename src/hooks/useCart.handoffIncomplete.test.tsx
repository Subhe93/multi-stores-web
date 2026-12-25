import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { CartProvider, readMissingFieldIds, useCart } from '@/hooks/useCart';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { encodeGuestCart } from '@/lib/cartHandoff';
import { GUEST_CART_KEY } from '@/lib/guestCart';
import type { CartItem } from '@/hooks/useCart';

// QShot hand-off (external add-to-cart): a `?c=` line that lacks required
// personalization (a logo upload) is priced with the leniency flag and kept,
// flagged; the buyer completes it in the cart (strict re-quote) and the
// flag clears. A line the quote truly rejects is still dropped.

const api = vi.fn();
vi.mock('@/lib/api', () => ({ api: (...args: unknown[]) => api(...args) }));

const probe: { cart: ReturnType<typeof useCart> | null } = { cart: null };
function Probe() {
  const c = useCart();
  useEffect(() => {
    probe.cart = c;
  });
  return null;
}

const F_LOGO = 'f-logo';
const F_NAME = 'f-name';

function land(lines: CartItem[], extra = '') {
  const { param } = encodeGuestCart(lines);
  window.history.replaceState(null, '', `/cart?c=${param}${extra}`);
  render(
    <CheckoutSettingsProvider value={null}>
      <CartProvider token={null} storeId="s1" marketKey="se" locale="en">
        <Probe />
      </CartProvider>
    </CheckoutSettingsProvider>,
  );
}

const quoteCalls = () => api.mock.calls.filter((c) => c[0] === '/orders/quote');
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);
const line = (over: Partial<CartItem> = {}): CartItem => ({
  id: 'x', productId: 'card', title: 'NFC card', price: 1, quantity: 2, ...over,
});

describe('readMissingFieldIds', () => {
  it('only a flagged item yields ids (empty list kept as flagged)', () => {
    expect(readMissingFieldIds(undefined)).toBeNull();
    expect(readMissingFieldIds({})).toBeNull();
    expect(readMissingFieldIds({ personalization_incomplete: false, missing_field_ids: ['a'] })).toBeNull();
    expect(readMissingFieldIds({ personalization_incomplete: true, missing_field_ids: ['a', 3, ''] })).toEqual(['a']);
    expect(readMissingFieldIds({ personalization_incomplete: true })).toEqual([]);
  });
});

describe('useCart hand-off with incomplete personalization', () => {
  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    probe.cart = null;
  });

  it('keeps and flags a line that lacks required values; the quote asked for leniency', async () => {
    api.mockImplementation((path: string) =>
      path === '/orders/quote'
        ? Promise.resolve({
            currency: 'SEK',
            items: [{ unit_price: 249, personalization_incomplete: true, missing_field_ids: [F_LOGO] }],
          })
        : Promise.resolve({}),
    );
    land([line({ customFields: { [F_NAME]: 'ACME' } })]);
    await waitFor(() => expect(probe.cart?.items).toHaveLength(1));
    const item = probe.cart!.items[0]!;
    expect(item).toMatchObject({
      productId: 'card',
      quantity: 2,
      price: 249,
      customFields: { [F_NAME]: 'ACME' },
      personalizationIncomplete: true,
      missingFieldIds: [F_LOGO],
    });
    expect(probe.cart!.hasIncompleteItems).toBe(true);
    expect(probe.cart!.handoffDropped).toBe(0);
    expect(bodyOf(quoteCalls()[0]!)).toMatchObject({
      store_id: 's1',
      market_key: 'se',
      allow_incomplete_personalization: true,
      lines: [{ quantity: 2, product_id: 'card', custom_fields: { [F_NAME]: 'ACME' } }],
    });
    // The flag survives a reload (stored with the line).
    const stored = JSON.parse(localStorage.getItem(GUEST_CART_KEY) ?? '[]') as CartItem[];
    expect(stored[0]!.personalizationIncomplete).toBe(true);
  });

  it('a complete line (Namez market switch) carries no flag', async () => {
    api.mockResolvedValue({ currency: 'EUR', items: [{ unit_price: 20 }] });
    land([line({ customFields: { [F_NAME]: 'ACME' } })]);
    await waitFor(() => expect(probe.cart?.items).toHaveLength(1));
    expect('personalizationIncomplete' in probe.cart!.items[0]!).toBe(false);
    expect('missingFieldIds' in probe.cart!.items[0]!).toBe(false);
    expect(probe.cart!.hasIncompleteItems).toBe(false);
  });

  it('a line the quote rejects (invalid value) is still dropped and counted', async () => {
    api.mockRejectedValue(Object.assign(new Error('bad'), { status: 400, code: 'CUSTOM_FIELD_INVALID_CHARS' }));
    land([line({ customFields: { [F_NAME]: '<b>' } })]);
    await waitFor(() => expect(probe.cart?.handoffDropped).toBe(1));
    expect(probe.cart!.items).toHaveLength(0);
    // Batch first, then the line alone.
    expect(quoteCalls()).toHaveLength(2);
  });

  it('completeLineFields re-quotes strictly, patches the line and clears the flag', async () => {
    api.mockResolvedValueOnce({
      currency: 'SEK',
      items: [{ unit_price: 249, personalization_incomplete: true, missing_field_ids: [F_LOGO] }],
    });
    land([line({ customFields: { [F_NAME]: 'ACME' } })]);
    await waitFor(() => expect(probe.cart?.hasIncompleteItems).toBe(true));
    const id = probe.cart!.items[0]!.id;

    api.mockResolvedValueOnce({ currency: 'SEK', items: [{ unit_price: 259, tax_rate_bp: 2500 }] });
    const values = { [F_NAME]: 'ACME', [F_LOGO]: '/uploads/customer-previews/u1.webp' };
    await act(async () => {
      await probe.cart!.completeLineFields(id, {
        values,
        display: [{ id: F_LOGO, label: 'Logo', value: values[F_LOGO] }],
      });
    });
    const strict = bodyOf(quoteCalls()[1]!);
    expect(strict).not.toHaveProperty('allow_incomplete_personalization');
    expect(strict.lines).toEqual([{ quantity: 2, product_id: 'card', custom_fields: values }]);
    const item = probe.cart!.items[0]!;
    expect(item).toMatchObject({ price: 259, customFields: values, quantity: 2 });
    expect(item.customFieldDisplay).toEqual([{ id: F_LOGO, label: 'Logo', value: values[F_LOGO] }]);
    expect('personalizationIncomplete' in item).toBe(false);
    expect(probe.cart!.hasIncompleteItems).toBe(false);
  });

  it('a refused save throws the coded error and leaves the line flagged', async () => {
    api.mockResolvedValueOnce({
      currency: 'SEK',
      items: [{ unit_price: 249, personalization_incomplete: true, missing_field_ids: [F_LOGO] }],
    });
    land([line()]);
    await waitFor(() => expect(probe.cart?.hasIncompleteItems).toBe(true));
    const id = probe.cart!.items[0]!.id;
    const refused = Object.assign(new Error('x'), { status: 400, code: 'CUSTOM_FIELD_INVALID_FILE', field_id: F_LOGO });
    api.mockRejectedValueOnce(refused);
    await expect(
      act(async () => {
        await probe.cart!.completeLineFields(id, { values: { [F_LOGO]: 'https://evil.example/x.pdf' } });
      }),
    ).rejects.toBe(refused);
    expect(probe.cart!.items[0]!.personalizationIncomplete).toBe(true);
  });

  it('app products are validated on the server first (canonical values and display)', async () => {
    api.mockResolvedValueOnce({
      currency: 'SEK',
      items: [{ unit_price: 249, personalization_incomplete: true, missing_field_ids: [F_NAME] }],
    });
    land([line()]);
    await waitFor(() => expect(probe.cart?.hasIncompleteItems).toBe(true));
    const id = probe.cart!.items[0]!.id;
    api.mockImplementation((path: string) =>
      path.endsWith('/personalization/validate')
        ? Promise.resolve({
            ok: true,
            errors: [],
            custom_fields: { [F_NAME]: 'ACME' },
            unit_price: 249,
            price_delta: 0,
            currency: 'SEK',
            display: [{ id: F_NAME, label: 'Name', value: 'ACME' }],
          })
        : Promise.resolve({ currency: 'SEK', items: [{ unit_price: 249 }] }),
    );
    await act(async () => {
      await probe.cart!.completeLineFields(id, { values: { [F_NAME]: ' ACME ' }, appStoreSlug: 'qshot-test' });
    });
    const validate = api.mock.calls.find((c) => String(c[0]).endsWith('/personalization/validate'))!;
    expect(validate[0]).toBe('/storefront/qshot-test/personalization/validate');
    expect(bodyOf(validate)).toMatchObject({ product_id: 'card', custom_fields: { [F_NAME]: ' ACME ' }, market: 'se' });
    expect(probe.cart!.items[0]).toMatchObject({
      customFields: { [F_NAME]: 'ACME' },
      customFieldDisplay: [{ id: F_NAME, label: 'Name', value: 'ACME' }],
    });
    expect(probe.cart!.hasIncompleteItems).toBe(false);
  });

  it('stays loading (never "empty") from the landing until the lines are priced', async () => {
    let release: (v: unknown) => void = () => {};
    api.mockImplementation((path: string) =>
      path === '/orders/quote'
        ? new Promise((resolve) => { release = resolve; })
        : Promise.resolve({}),
    );
    land([line()], '&cs=ext');
    // The quote is still pending: the cart must not report "loaded and empty".
    await waitFor(() => expect(quoteCalls()).toHaveLength(1));
    expect(probe.cart!.items).toHaveLength(0);
    expect(probe.cart!.loading).toBe(true);
    await act(async () => { release({ currency: 'SEK', items: [{ unit_price: 249 }] }); });
    await waitFor(() => expect(probe.cart?.items).toHaveLength(1));
    expect(probe.cart!.loading).toBe(false);
  });

  it('a landing whose only line is rejected stops loading', async () => {
    api.mockRejectedValue(Object.assign(new Error('bad'), { status: 400 }));
    land([line()]);
    await waitFor(() => expect(probe.cart?.handoffDropped).toBe(1));
    await waitFor(() => expect(probe.cart!.loading).toBe(false));
  });

  it('cs=ext marks the landing as external and is stripped from the URL', async () => {
    api.mockResolvedValue({ currency: 'SEK', items: [{ unit_price: 249 }] });
    land([line()], '&cs=ext');
    await waitFor(() => expect(probe.cart?.items).toHaveLength(1));
    expect(probe.cart!.pricesUpdated).toBe(true);
    expect(probe.cart!.handoffExternal).toBe(true);
    expect(window.location.search).toBe('');
  });

  it.each(['', '&cs=other', '&cs=EXT', '&cs='])('without an exact cs=ext (%s) the market-switch notice stays', async (extra) => {
    api.mockResolvedValue({ currency: 'EUR', items: [{ unit_price: 20 }] });
    land([line()], extra);
    await waitFor(() => expect(probe.cart?.items).toHaveLength(1));
    expect(probe.cart!.pricesUpdated).toBe(true);
    expect(probe.cart!.handoffExternal).toBe(false);
    expect(window.location.search).toBe('');
  });

  it('dismissing the notice clears the external flag', async () => {
    api.mockResolvedValue({ currency: 'SEK', items: [{ unit_price: 249 }] });
    land([line()], '&cs=ext');
    await waitFor(() => expect(probe.cart?.handoffExternal).toBe(true));
    act(() => probe.cart!.dismissPricesNotice());
    await waitFor(() => expect(probe.cart?.handoffExternal).toBe(false));
    expect(probe.cart!.pricesUpdated).toBe(false);
  });
});
