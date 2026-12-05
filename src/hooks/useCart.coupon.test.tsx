import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider, useCart } from '@/hooks/useCart';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { normalizeCheckoutSettings, pendingCouponStorageKey, type CheckoutSettings } from '@/lib/checkoutSettings';
import { GUEST_CART_KEY, GUEST_COUPON_KEY } from '@/lib/guestCart';
import { couponStorageKey } from '@/lib/couponDiscount';

// Coupon correctness (campaign links, logged-in carts, targeted coupons).

const api = vi.fn();
vi.mock('@/lib/api', () => ({ api: (...args: unknown[]) => api(...args) }));

function Probe() {
  const cart = useCart();
  return (
    <div>
      <span data-testid="loading">{String(cart.loading)}</span>
      <span data-testid="items">{cart.items.length}</span>
      <span data-testid="coupon">{cart.coupon?.code ?? ''}</span>
      <span data-testid="discount">{cart.discount}</span>
      <span data-testid="total">{cart.total}</span>
      <span data-testid="pending">{cart.pendingCouponCode ?? ''}</span>
      <span data-testid="free-shipping">{String(cart.coupon?.freeShipping === true)}</span>
      <span data-testid="subtotal">{cart.subtotal}</span>
      <button data-testid="remove-first" onClick={() => void cart.removeItem(cart.items[0]?.id ?? '').catch(() => {})} />
      <span data-testid="store">{cart.storeId ?? ''}</span>
      <span data-testid="translations">{cart.coupon?.translations ? JSON.stringify(cart.coupon.translations) : ''}</span>
      <span data-testid="notice">{cart.couponNotice ? `${cart.couponNotice.status}:${cart.couponNotice.code}` : ''}</span>
      <button data-testid="qty2" onClick={() => void cart.updateQuantity(cart.items[0]?.id ?? '', 2).catch(() => {})} />
      <button data-testid="qty1" onClick={() => void cart.updateQuantity(cart.items[0]?.id ?? '', 1).catch(() => {})} />
      <button data-testid="remove" onClick={() => void cart.removeCoupon()} />
      <button data-testid="discard" onClick={() => cart.discardPendingCoupon()} />
      <button data-testid="dismiss" onClick={() => cart.dismissCouponNotice()} />
      <button data-testid="apply" onClick={() => void cart.applyCoupon('TYPED').catch(() => {})} />
    </div>
  );
}

function mount(settings: CheckoutSettings | null, token: string | null = null) {
  return render(
    <CheckoutSettingsProvider value={settings}>
      <CartProvider token={token} storeId="s1">
        <Probe />
      </CartProvider>
    </CheckoutSettingsProvider>,
  );
}

const ON = normalizeCheckoutSettings({ coupon_autoapply: true, coupon_param: ['coupon', 'coupon1'] });
const LINE = { id: 'local_1', productId: 'p1', title: 'Mug', price: 100, quantity: 1 };
const coded = (code: string, status = 400) => Object.assign(new Error(code), { code, status });
const text = (id: string) => screen.getByTestId(id).textContent;
const validateCalls = () => api.mock.calls.filter((c) => c[0] === '/promotions/validate-coupon');

describe('useCart coupons', () => {
  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    window.history.replaceState(null, '', '/products/mug?coupon=SPRING');
  });
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  // ── Bug 1: soft failures keep the link code pending ──

  it('min amount failure keeps the code pending and retries after the cart changes', async () => {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
    api.mockRejectedValueOnce(coded('PROMOTION_COUPON_MIN_AMOUNT'));
    mount(ON);
    await waitFor(() => expect(validateCalls()).toHaveLength(1));
    await waitFor(() => expect(text('pending')).toBe('SPRING'));
    expect(text('notice')).toBe('pending:SPRING');
    expect(text('coupon')).toBe('');
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBe('SPRING');

    api.mockResolvedValueOnce({ valid: true, type: 'PERCENTAGE', discount_kind: 'percentage', value: 10, discount_amount: 20, free_shipping: false });
    fireEvent.click(screen.getByTestId('qty2'));
    await waitFor(() => expect(text('notice')).toBe('applied:SPRING'));
    expect(validateCalls()).toHaveLength(2);
    expect(text('coupon')).toBe('SPRING');
    expect(text('pending')).toBe('');
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBeNull();
  });

  it('older API plain "Minimum ..." message is soft too', async () => {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
    api.mockRejectedValueOnce(Object.assign(new Error('Minimum 2 items required'), { status: 400 }));
    mount(ON);
    await waitFor(() => expect(validateCalls()).toHaveLength(1));
    await waitFor(() => expect(text('pending')).toBe('SPRING'));
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBe('SPRING');
  });

  it('NOT_APPLICABLE is not retried on the same cart', async () => {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
    api.mockRejectedValue(coded('PROMOTION_COUPON_NOT_APPLICABLE'));
    mount(ON);
    await waitFor(() => expect(validateCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(validateCalls()).toHaveLength(1);
    expect(text('pending')).toBe('SPRING');
  });

  it('expired / invalid codes are discarded', async () => {
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
    api.mockRejectedValueOnce(coded('PROMOTION_COUPON_EXPIRED'));
    mount(ON);
    await waitFor(() => expect(text('notice')).toBe('invalid:SPRING'));
    expect(text('pending')).toBe('');
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBeNull();
  });

  // ── Bug 2: logged-in customers keep the coupon ──

  it('logged-in: stored coupon survives GET /cart and line mutations without a coupon', async () => {
    window.history.replaceState(null, '', '/cart');
    localStorage.setItem(couponStorageKey('s1'), JSON.stringify({ code: 'SAVED', type: 'percentage', discount: 10 }));
    const serverLine = { id: 'c1', productId: 'p1', price: 100, quantity: 1 };
    api.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/cart') return Promise.resolve({ items: [serverLine] });
      if (path.startsWith('/cart/items/') && init?.method === 'PUT') return Promise.resolve({ items: [{ ...serverLine, quantity: 2 }] });
      if (path === '/promotions/validate-coupon') return Promise.resolve({ valid: true, type: 'PERCENTAGE', discount_kind: 'percentage', value: 10, discount_amount: 10, free_shipping: false });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    await act(async () => { mount(ON, 'tok'); });
    await waitFor(() => expect(text('items')).toBe('1'));
    expect(text('coupon')).toBe('SAVED');
    expect(text('discount')).toBe('10');
    fireEvent.click(screen.getByTestId('qty2'));
    await waitFor(() => expect(text('total')).toBe('180'));
    expect(text('coupon')).toBe('SAVED');
    expect(JSON.parse(localStorage.getItem(couponStorageKey('s1')) ?? 'null')?.code).toBe('SAVED');
  });

  it('logged-in: a coupon applied while logged in is stored per store', async () => {
    window.history.replaceState(null, '', '/cart');
    api.mockImplementation((path: string) => {
      if (path === '/cart') return Promise.resolve({ items: [{ id: 'c1', productId: 'p1', price: 100, quantity: 1 }] });
      if (path === '/promotions/validate-coupon') return Promise.resolve({ valid: true, type: 'FIXED_AMOUNT', discount_kind: 'fixed', value: 30, discount_amount: 30, free_shipping: false });
      if (path === '/cart/apply-coupon') return Promise.resolve({ message: 'ok' });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    await act(async () => { mount(null, 'tok'); });
    await waitFor(() => expect(text('items')).toBe('1'));
    fireEvent.click(screen.getByTestId('apply'));
    await waitFor(() => expect(text('coupon')).toBe('TYPED'));
    expect(text('total')).toBe('70');
    expect(JSON.parse(localStorage.getItem(couponStorageKey('s1')) ?? 'null')?.code).toBe('TYPED');
  });

  // ── Bug 3: removing a coupon never touches the lines ──

  it('logged-in removeCoupon keeps the items and clears the stored coupon', async () => {
    window.history.replaceState(null, '', '/cart');
    localStorage.setItem(couponStorageKey('s1'), JSON.stringify({ code: 'SAVED', type: 'fixed', discount: 10 }));
    localStorage.setItem(GUEST_COUPON_KEY, JSON.stringify({ code: 'OLD', type: 'fixed', discount: 10 }));
    api.mockImplementation((path: string) => {
      if (path === '/cart') return Promise.resolve({ items: [{ id: 'c1', productId: 'p1', price: 100, quantity: 1 }] });
      if (path.startsWith('/cart/remove-coupon')) return Promise.resolve({ message: 'Coupon removed' });
      if (path === '/promotions/validate-coupon') return Promise.resolve({ valid: true, type: 'FIXED_AMOUNT', discount_kind: 'fixed', value: 10, discount_amount: 10, free_shipping: false });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    await act(async () => { mount(null, 'tok'); });
    await waitFor(() => expect(text('items')).toBe('1'));
    expect(text('coupon')).toBe('SAVED');
    fireEvent.click(screen.getByTestId('remove'));
    await waitFor(() => expect(text('coupon')).toBe(''));
    expect(text('items')).toBe('1');
    expect(text('total')).toBe('100');
    expect(localStorage.getItem(couponStorageKey('s1'))).toBeNull();
    expect(localStorage.getItem(GUEST_COUPON_KEY)).toBeNull();
  });

  // ── Bug 4: targeted coupons ──

  it('sends line_totals and shows the targeted discount, not subtotal × pct', async () => {
    window.history.replaceState(null, '', '/cart');
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE, { id: 'local_2', productId: 'p2', title: 'Cap', price: 300, quantity: 1 }]));
    // 10 % on p1 only: the server prices 10, not 40.
    api.mockResolvedValue({ valid: true, type: 'PERCENTAGE', discount_kind: 'percentage', value: 10, discount_amount: 10, free_shipping: false });
    mount(null);
    await waitFor(() => expect(text('items')).toBe('2'));
    fireEvent.click(screen.getByTestId('apply'));
    await waitFor(() => expect(text('coupon')).toBe('TYPED'));
    const body = JSON.parse((validateCalls()[0][1] as { body: string }).body);
    expect(body.line_totals).toEqual([
      // Quantity always travels (the provider-cost floor never guesses it).
      { product_id: 'p1', amount: 100, quantity: 1 },
      { product_id: 'p2', amount: 300, quantity: 1 },
    ]);
    expect(text('discount')).toBe('10');
    expect(text('total')).toBe('390');
  });

  it('re-validates after a cart change and drops a coupon the cart no longer qualifies for (back to pending)', async () => {
    window.history.replaceState(null, '', '/cart');
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([{ ...LINE, quantity: 2 }]));
    api.mockResolvedValueOnce({ valid: true, type: 'FIXED_AMOUNT', discount_kind: 'fixed', value: 50, discount_amount: 50, free_shipping: false });
    mount(ON);
    await waitFor(() => expect(text('items')).toBe('1'));
    fireEvent.click(screen.getByTestId('apply'));
    await waitFor(() => expect(text('coupon')).toBe('TYPED'));
    api.mockRejectedValueOnce(coded('PROMOTION_COUPON_MIN_QUANTITY'));
    fireEvent.click(screen.getByTestId('qty1'));
    await waitFor(() => expect(text('coupon')).toBe(''), { timeout: 3000 });
    expect(text('pending')).toBe('TYPED');
    expect(text('notice')).toBe('pending:TYPED');
    expect(text('total')).toBe('100');
  });

  // ── M182: a FREE_SHIPPING promotion with a coupon code ──
  // The API answers with no line discount (`discount_kind: null`, amount 0)
  // and `free_shipping: true`.
  describe('free-shipping coupon', () => {
    const FREE = { valid: true, type: 'FREE_SHIPPING', value: 0, discount_kind: null, discount_amount: 0, free_shipping: true, targeted: false, product_ids: [] };
    const FREE_P1 = { ...FREE, targeted: true, product_ids: ['p1'] };
    const CAP = { id: 'local_2', productId: 'p2', title: 'Cap', price: 300, quantity: 1 };

    it('campaign link: captured, applied once the cart has a line, shipping free and no discount', async () => {
      window.history.replaceState(null, '', '/products/mug?coupon=FRAKT');
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
      api.mockResolvedValueOnce(FREE);
      mount(ON);
      await waitFor(() => expect(text('notice')).toBe('applied:FRAKT'));
      expect(window.location.search).toBe('');
      expect(text('coupon')).toBe('FRAKT');
      expect(text('free-shipping')).toBe('true');
      // Nothing is taken off the lines: the total is the subtotal.
      expect(text('discount')).toBe('0');
      expect(text('total')).toBe('100');
      expect(text('pending')).toBe('');
      // Survives a reload with the flag (the cart and checkout read it).
      const stored = JSON.parse(localStorage.getItem(couponStorageKey('s1')) ?? 'null');
      expect(stored).toMatchObject({ code: 'FRAKT', freeShipping: true, discount: 0, discountAmount: 0 });
    });

    it('campaign link on an empty cart: pending, nothing applied and no request', async () => {
      window.history.replaceState(null, '', '/products/mug?coupon=FRAKT');
      mount(ON);
      await waitFor(() => expect(text('pending')).toBe('FRAKT'));
      expect(text('coupon')).toBe('');
      expect(text('free-shipping')).toBe('false');
      expect(validateCalls()).toHaveLength(0);
    });

    it('auto-apply off: the link does nothing, the typed code still gives free shipping', async () => {
      window.history.replaceState(null, '', '/cart?coupon=FRAKT');
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
      api.mockResolvedValueOnce(FREE);
      mount(null);
      await waitFor(() => expect(text('items')).toBe('1'));
      expect(text('pending')).toBe('');
      expect(validateCalls()).toHaveLength(0);
      fireEvent.click(screen.getByTestId('apply'));
      await waitFor(() => expect(text('coupon')).toBe('TYPED'));
      expect(text('free-shipping')).toBe('true');
      expect(text('discount')).toBe('0');
      expect(text('total')).toBe('100');
    });

    it('re-validates after a cart change and stays free with a zero discount', async () => {
      window.history.replaceState(null, '', '/cart');
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
      api.mockResolvedValue(FREE);
      mount(null);
      await waitFor(() => expect(text('items')).toBe('1'));
      fireEvent.click(screen.getByTestId('apply'));
      await waitFor(() => expect(text('coupon')).toBe('TYPED'));
      fireEvent.click(screen.getByTestId('qty2'));
      await waitFor(() => expect(validateCalls()).toHaveLength(2), { timeout: 3000 });
      const body = JSON.parse((validateCalls()[1][1] as { body: string }).body);
      expect(body).toMatchObject({ coupon_code: 'TYPED', subtotal: 200, item_count: 2, product_ids: ['p1'] });
      await waitFor(() => expect(text('subtotal')).toBe('200'));
      expect(text('coupon')).toBe('TYPED');
      expect(text('free-shipping')).toBe('true');
      expect(text('discount')).toBe('0');
      expect(text('total')).toBe('200');
    });

    it('product-targeted: taken off (back to pending) when the targeted product leaves the cart', async () => {
      window.history.replaceState(null, '', '/cart');
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE, CAP]));
      api.mockResolvedValueOnce(FREE_P1);
      mount(ON);
      await waitFor(() => expect(text('items')).toBe('2'));
      fireEvent.click(screen.getByTestId('apply'));
      await waitFor(() => expect(text('coupon')).toBe('TYPED'));
      expect(text('free-shipping')).toBe('true');
      // The targeted discount base is 0 either way: never a discount row.
      expect(text('discount')).toBe('0');
      expect(text('total')).toBe('400');

      // p1 (the targeted product) is removed: the order would refuse the code.
      api.mockRejectedValueOnce(coded('PROMOTION_COUPON_NOT_APPLICABLE'));
      fireEvent.click(screen.getByTestId('remove-first'));
      await waitFor(() => expect(text('coupon')).toBe(''), { timeout: 3000 });
      expect(text('items')).toBe('1');
      expect(text('free-shipping')).toBe('false');
      expect(text('pending')).toBe('TYPED');
      expect(text('notice')).toBe('pending:TYPED');
      expect(text('total')).toBe('300');
      const body = JSON.parse((validateCalls()[1][1] as { body: string }).body);
      expect(body.product_ids).toEqual(['p2']);
      expect(localStorage.getItem(couponStorageKey('s1'))).toBeNull();
    });

    it('a hard failure on re-validation (expired, used up) removes it with the invalid notice', async () => {
      window.history.replaceState(null, '', '/cart');
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
      api.mockResolvedValueOnce(FREE);
      mount(ON);
      await waitFor(() => expect(text('items')).toBe('1'));
      fireEvent.click(screen.getByTestId('apply'));
      await waitFor(() => expect(text('free-shipping')).toBe('true'));
      api.mockRejectedValueOnce(coded('PROMOTION_COUPON_INVALID'));
      fireEvent.click(screen.getByTestId('qty2'));
      await waitFor(() => expect(text('coupon')).toBe(''), { timeout: 3000 });
      expect(text('free-shipping')).toBe('false');
      expect(text('pending')).toBe('');
      expect(text('notice')).toBe('invalid:TYPED');
    });
  });

  // ── Bug 5: explicit pending API ──

  it('exposes the pending code, storeId and discards it explicitly', async () => {
    mount(ON);
    await waitFor(() => expect(text('pending')).toBe('SPRING'));
    expect(text('store')).toBe('s1');
    // Hiding the notice keeps the code pending.
    fireEvent.click(screen.getByTestId('dismiss'));
    expect(text('notice')).toBe('');
    expect(text('pending')).toBe('SPRING');
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBe('SPRING');
    fireEvent.click(screen.getByTestId('discard'));
    expect(text('pending')).toBe('');
    expect(localStorage.getItem(pendingCouponStorageKey('s1'))).toBeNull();
  });
});

// ── M182b: the coupon's name / description rows travel with the coupon ──

describe('useCart coupon translations', () => {
  const ROWS = [
    { locale: 'en', title: 'Spring sale', description: 'Ten percent off.' },
    { locale: 'sv', title: 'Sale two', description: null },
  ];
  const answer = (over: Record<string, unknown> = {}) => ({
    valid: true, type: 'PERCENTAGE', discount_kind: 'percentage', value: 10, discount_amount: 10, free_shipping: false, ...over,
  });
  const stored = () => JSON.parse(localStorage.getItem(couponStorageKey('s1')) ?? 'null') as { translations?: unknown; cartKey?: string } | null;

  beforeEach(() => {
    localStorage.clear();
    api.mockReset();
    window.history.replaceState(null, '', '/cart');
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
  });

  it('validation keeps the rows, re-validation refreshes them, storage restores them', async () => {
    api.mockResolvedValueOnce(answer({ translations: [...ROWS, { title: 'no locale' }, 'junk'] }));
    const first = mount(ON);
    await waitFor(() => expect(text('items')).toBe('1'));
    fireEvent.click(screen.getByTestId('apply'));
    await waitFor(() => expect(text('coupon')).toBe('TYPED'));
    // Unusable rows are dropped; the rest is kept as sent.
    expect(JSON.parse(text('translations') ?? '')).toEqual(ROWS);
    expect(stored()?.translations).toEqual(ROWS);

    // The cart changes: the re-validation answer replaces the rows.
    const NEXT = [{ locale: 'en', title: 'Renamed', description: null }];
    api.mockResolvedValueOnce(answer({ discount_amount: 20, translations: NEXT }));
    fireEvent.click(screen.getByTestId('qty2'));
    await waitFor(() => expect(stored()?.cartKey).toBe('p1:100:2'), { timeout: 3000 });
    expect(JSON.parse(text('translations') ?? '')).toEqual(NEXT);
    expect(stored()?.translations).toEqual(NEXT);

    // An answer without the field (older API build) keeps the known rows.
    api.mockResolvedValueOnce(answer({ discount_amount: 10 }));
    fireEvent.click(screen.getByTestId('qty1'));
    await waitFor(() => expect(stored()?.cartKey).toBe('p1:100:1'), { timeout: 3000 });
    expect(validateCalls()).toHaveLength(3);
    expect(JSON.parse(text('translations') ?? '')).toEqual(NEXT);
    expect(stored()?.translations).toEqual(NEXT);

    // Reload: the stored coupon comes back with its rows before any request.
    first.unmount();
    api.mockReset();
    api.mockReturnValue(new Promise(() => {}));
    mount(ON);
    await waitFor(() => expect(text('coupon')).toBe('TYPED'));
    expect(JSON.parse(text('translations') ?? '')).toEqual(NEXT);
  });

  it('a coupon stored before the field existed keeps working and is filled by the next validation', async () => {
    localStorage.setItem(couponStorageKey('s1'), JSON.stringify({ code: 'OLD', discount: 10, type: 'percentage' }));
    let release: (v: unknown) => void = () => {};
    api.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    mount(ON);
    await waitFor(() => expect(text('coupon')).toBe('OLD'));
    expect(text('translations')).toBe('');
    expect(text('discount')).toBe('10');
    await waitFor(() => expect(validateCalls()).toHaveLength(1), { timeout: 3000 });
    release(answer({ translations: ROWS }));
    await waitFor(() => expect(text('translations')).not.toBe(''));
    expect(JSON.parse(text('translations') ?? '')).toEqual(ROWS);
    expect(stored()?.translations).toEqual(ROWS);
  });

  it('a broken stored value is dropped, not trusted', async () => {
    localStorage.setItem(couponStorageKey('s1'), JSON.stringify({ code: 'OLD', discount: 10, type: 'percentage', translations: 'x' }));
    api.mockReturnValue(new Promise(() => {}));
    mount(ON);
    await waitFor(() => expect(text('coupon')).toBe('OLD'));
    expect(text('translations')).toBe('');
  });
});
