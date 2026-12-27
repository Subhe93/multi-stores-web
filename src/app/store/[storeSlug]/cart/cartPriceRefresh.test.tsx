import type { ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPrice } from '@/lib/format';
import StoreCartPage from './page';
import { CartProvider } from '@/hooks/useCart';
import type { CartItem } from '@/hooks/useCart';
import { resetSavedCountryCache } from '@/hooks/useCartQuote';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { GUEST_CART_KEY } from '@/lib/guestCart';

// Real cart page on the real cart provider: a guest line stored with an old
// unit price is shown with the server's current price once the page's load
// probe (POST /orders/quote) has answered. Invented numbers.

vi.mock('next-intl', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${Object.values(params).join(',')})` : key;
  t.has = () => false;
  return { useTranslations: () => t, useLocale: () => 'sv' };
});
vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'shop' }),
  usePathname: () => '/cart',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
const api = vi.fn();
vi.mock('@/lib/api', () => ({
  api: (...args: unknown[]) => api(...args),
  resolveMediaUrl: (u?: string) => u ?? '',
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ token: null }),
  readStoredAccessToken: () => null,
}));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => ({ key: 'se', countries: ['SE'], currency: 'SEK' }) }));
vi.mock('@/hooks/useStoreTax', () => ({ useStoreTax: () => null }));
vi.mock('@/hooks/useStorePrimaryLocale', () => ({ useStorePrimaryLocale: () => undefined }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: false, settings: {} }) }));
vi.mock('@/hooks/useLocalePath', () => ({ useLocalePath: () => (p: string) => p }));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));
vi.mock('@/components/checkout/CouponAutoApplyNotice', () => ({ CouponAutoApplyNotice: () => null }));
vi.mock('@/components/cart/ReverseChargeCartHint', () => ({ ReverseChargeCartHint: () => null }));
vi.mock('@/components/IfApp', () => ({ IfApp: () => null }));

const SEK = (n: number) => formatPrice(n, 'SEK', 'sv');
const LINE: CartItem = { id: 'local_1', productId: 'p1', title: 'Mug', price: 120, quantity: 2, bundleOfferId: null };
const stored = () => JSON.parse(localStorage.getItem(GUEST_CART_KEY) ?? '[]') as CartItem[];
const quoteCalls = () => api.mock.calls.filter((c) => c[0] === '/orders/quote');

/** The server's answer for LINE at `unit` (probe and cart-page quote alike). */
function quote(unit: number) {
  return {
    items: [{
      product_id: 'p1', custom_product_id: null, variant_id: null, bundle_offer_id: null, quantity: 2,
      unit_price: unit, original_unit_price: null, total_price: unit * 2, tax_rate_bp: 2500, tax_amount: 0, tax_class_key: null,
    }],
    subtotal: unit * 2, shipping_cost: 0, discount_amount: 0, total: unit * 2, currency: 'SEK',
    tax_lines: [], tax_total: 0, tax_pricing_mode: 'INCLUSIVE',
    shipping: { available: true, cost: 0, methods: [], method: null, estimated_days: null },
  };
}

function renderCart() {
  return render(
    <CheckoutSettingsProvider value={null}>
      <CartProvider token={null} storeId="s1" marketKey="se" storeCurrency="SEK">
        <StoreCartPage />
      </CartProvider>
    </CheckoutSettingsProvider>,
  );
}

describe('cart page: stale guest line price', () => {
  beforeEach(() => {
    api.mockReset();
    localStorage.clear();
    resetSavedCountryCache();
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
  });

  it('price drop: the line shows the server price, the old one is gone, and it is stored', async () => {
    api.mockImplementation((path: string) => (path === '/orders/quote' ? Promise.resolve(quote(95)) : Promise.reject(new Error('offline'))));
    const { container } = renderCart();
    await waitFor(() => expect(stored()[0]!.price).toBe(95));
    await waitFor(() => expect(container.textContent).toContain(SEK(190)));
    expect(container.textContent).not.toContain(SEK(240));
    expect(container.textContent).not.toContain(SEK(120));
    expect(screen.getByText('cart.pricesRefreshed')).toBeInTheDocument();
    expect(stored()[0]).toEqual({ ...LINE, price: 95 });
  });

  it('price rise: the line shows the higher server price', async () => {
    api.mockImplementation((path: string) => (path === '/orders/quote' ? Promise.resolve(quote(150)) : Promise.reject(new Error('offline'))));
    const { container } = renderCart();
    await waitFor(() => expect(stored()[0]!.price).toBe(150));
    await waitFor(() => expect(container.textContent).toContain(SEK(300)));
    expect(container.textContent).not.toContain(SEK(240));
    expect(screen.getByText('cart.pricesRefreshed')).toBeInTheDocument();
  });

  it('unchanged price: no notice, the stored cart is byte-identical, no request was added', async () => {
    const before = localStorage.getItem(GUEST_CART_KEY);
    api.mockImplementation((path: string) => (path === '/orders/quote' ? Promise.resolve(quote(120)) : Promise.reject(new Error('offline'))));
    const { container } = renderCart();
    await waitFor(() => expect(screen.getByTestId('cart-total').textContent).toBe(SEK(240)));
    // The load probe and the page's own destination quote: the two requests
    // the page made before this change, and no third one after they answered.
    await waitFor(() => expect(quoteCalls()).toHaveLength(2));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(quoteCalls()).toHaveLength(2);
    expect(container.textContent).toContain(SEK(240));
    expect(screen.queryByText('cart.pricesRefreshed')).toBeNull();
    expect(localStorage.getItem(GUEST_CART_KEY)).toBe(before);
  });
});
