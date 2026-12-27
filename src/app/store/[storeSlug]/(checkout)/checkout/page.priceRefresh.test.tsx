import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CartProvider } from '@/hooks/useCart';
import type { CartItem } from '@/hooks/useCart';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { GUEST_CART_KEY } from '@/lib/guestCart';
import { formatPrice } from '@/lib/format';
import en from '@/i18n/messages/en.json';

// Real classic checkout page on the real cart provider: a guest line stored
// with an old unit price is shown in the order summary with the server's
// current price once the page's load probe (POST /orders/quote) answered.
// No order endpoint is ever called. Invented numbers.

const h = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() },
}));
const api = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'shop' }),
  usePathname: () => '/checkout',
  useRouter: () => h.router,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock('@/lib/api', () => ({
  api,
  storefront: { getStore: () => Promise.resolve({ id: 's1', store_type: 'INDEPENDENT', cod_enabled: true, stripe_enabled: false, kustom_enabled: false }) },
  resolveMediaUrl: (u?: string) => u ?? '',
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ token: null, user: null, login: vi.fn(), register: vi.fn(), registerGuest: vi.fn() }),
  readStoredAccessToken: () => null,
  isNotCustomerAccountError: () => false,
  isStoreMismatchError: () => false,
}));
vi.mock('@/hooks/useCartQuote', () => ({ useDefaultQuoteCountry: () => ({ done: false, country: null }) }));
vi.mock('@/lib/trackEvents', () => ({ trackInitiateCheckout: vi.fn(), trackAddToCart: vi.fn(), trackingBody: () => ({}) }));
vi.mock('@/lib/abTesting/exposure', () => ({ abCheckoutBody: () => ({}), abTrackCheckoutStarted: vi.fn(), abTrackAddToCart: vi.fn() }));
vi.mock('@/components/checkout/CouponAutoApplyNotice', () => ({ CouponAutoApplyNotice: () => null }));
vi.mock('@/components/checkout/KustomCheckout', () => ({ KustomCheckout: () => <div data-testid="kustom" /> }));
vi.mock('@/components/tracking/clarity', () => ({ navigateRespectingClarity: (href: string, go: (href: string) => void) => go(href) }));

import StoreCheckoutPage from './page';

const LINE: CartItem = { id: 'local_1', productId: 'p1', title: 'Card', price: 120, quantity: 2, bundleOfferId: null };
const stored = () => JSON.parse(localStorage.getItem(GUEST_CART_KEY) ?? '[]') as CartItem[];
const SEK = (n: number) => formatPrice(n, 'SEK', 'en');
const orderCalls = () => api.mock.calls.filter(([path]) => path === '/orders' || path === '/orders/guest');

function quote(unit: number) {
  return {
    items: [{
      product_id: 'p1', custom_product_id: null, variant_id: null, bundle_offer_id: null, quantity: 2,
      unit_price: unit, original_unit_price: null, total_price: unit * 2, tax_rate_bp: 2500, tax_amount: 0, tax_class_key: null,
    }],
    subtotal: unit * 2, shipping_cost: 0, discount_amount: 0, total: unit * 2, currency: 'SEK',
    tax_lines: [], tax_total: 0, tax_pricing_mode: 'INCLUSIVE', shipping: null,
  };
}

function mockApi(unit: number) {
  api.mockImplementation((path: string) => {
    if (path === '/orders/quote') return Promise.resolve(quote(unit));
    if (path === '/shipping/estimate') return Promise.resolve({ available: true, cost: 0 });
    return Promise.reject(new Error('offline'));
  });
}

async function renderCheckout() {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <CheckoutSettingsProvider value={null}>
        <CartProvider token={null} storeId="s1" storeCurrency="SEK" locale="en">
          <StoreCheckoutPage />
        </CartProvider>
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(container.querySelectorAll('button[type="submit"]').length).toBeGreaterThan(0));
  return container;
}

describe('checkout page: stale guest line price', () => {
  beforeEach(() => {
    api.mockReset();
    // jsdom has no matchMedia; the page reads it to pick the active layout.
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    localStorage.clear();
    localStorage.setItem(GUEST_CART_KEY, JSON.stringify([LINE]));
  });

  it('price drop: the summary line shows the server price and says prices were updated', async () => {
    mockApi(95);
    const container = await renderCheckout();
    await waitFor(() => expect(stored()[0]!.price).toBe(95));
    await waitFor(() => expect(container.textContent).toContain(SEK(190)));
    expect(container.textContent).not.toContain(SEK(240));
    expect(screen.getAllByText(en.cart.pricesRefreshed).length).toBeGreaterThan(0);
    expect(stored()[0]).toEqual({ ...LINE, price: 95 });
    expect(orderCalls()).toHaveLength(0);
  });

  it('price rise: the summary line shows the higher server price', async () => {
    mockApi(150);
    const container = await renderCheckout();
    await waitFor(() => expect(stored()[0]!.price).toBe(150));
    await waitFor(() => expect(container.textContent).toContain(SEK(300)));
    expect(container.textContent).not.toContain(SEK(240));
    expect(orderCalls()).toHaveLength(0);
  });

  it('unchanged price: no notice and the stored cart is byte-identical', async () => {
    const before = localStorage.getItem(GUEST_CART_KEY);
    mockApi(120);
    const container = await renderCheckout();
    await waitFor(() => expect(api.mock.calls.some(([path]) => path === '/orders/quote')).toBe(true));
    await waitFor(() => expect(container.textContent).toContain(SEK(240)));
    expect(screen.queryByText(en.cart.pricesRefreshed)).toBeNull();
    expect(localStorage.getItem(GUEST_CART_KEY)).toBe(before);
    expect(orderCalls()).toHaveLength(0);
  });
});
