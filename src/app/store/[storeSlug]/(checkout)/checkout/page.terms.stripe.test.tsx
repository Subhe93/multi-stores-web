import { useEffect, type ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import en from '@/i18n/messages/en.json';

// Terms-acceptance checkbox (M190), card path of the classic checkout: the
// Payment Element is never submitted while the box is unticked, and the
// order created for the card payment carries `terms_accepted: true`.

const h = vi.hoisted(() => ({
  cart: {} as Record<string, unknown>,
  elementsSubmit: vi.fn(),
  confirmPayment: vi.fn(),
}));
const api = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'shop' }),
  usePathname: () => '/checkout',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock('@stripe/react-stripe-js', () => {
  const stripe = { confirmPayment: (...args: unknown[]) => h.confirmPayment(...args) };
  const elements = { submit: (...args: unknown[]) => h.elementsSubmit(...args) };
  return {
    Elements: ({ children }: { children: ReactNode }) => <>{children}</>,
    useStripe: () => stripe,
    useElements: () => elements,
    PaymentElement: ({ onReady }: { onReady: () => void }) => {
      useEffect(() => { onReady(); }, [onReady]);
      return <div data-testid="payment-element" />;
    },
  };
});
vi.mock('@/lib/stripe', () => ({ getStripe: () => Promise.resolve(null) }));
vi.mock('@/lib/api', () => ({
  api,
  storefront: { getStore: () => Promise.resolve({ id: 's1', store_type: 'INDEPENDENT', cod_enabled: false, kustom_enabled: false }) },
  resolveMediaUrl: (u?: string) => u ?? '',
}));
vi.mock('@/hooks/useCart', () => ({ useCart: () => h.cart }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ token: null, user: null, login: vi.fn(), register: vi.fn(), registerGuest: vi.fn() }),
  readStoredAccessToken: () => null,
  isNotCustomerAccountError: () => false,
  isStoreMismatchError: () => false,
}));
vi.mock('@/hooks/useCartQuote', () => ({ useDefaultQuoteCountry: () => ({ done: false, country: null }) }));
vi.mock('@/lib/trackEvents', () => ({ trackInitiateCheckout: vi.fn(), trackingBody: () => ({}) }));
vi.mock('@/lib/abTesting/exposure', () => ({ abCheckoutBody: () => ({}), abTrackCheckoutStarted: vi.fn() }));
vi.mock('@/components/cart/UnavailableRemovedNotice', () => ({
  UnavailableRemovedNotice: () => null,
  useCartAvailabilityCheck: () => undefined,
}));
vi.mock('@/components/checkout/CouponAutoApplyNotice', () => ({ CouponAutoApplyNotice: () => null }));
vi.mock('@/components/checkout/KustomCheckout', () => ({ KustomCheckout: () => <div data-testid="kustom" /> }));

import StoreCheckoutPage from './page';

const TERMS = {
  terms_checkbox: true,
  terms_url: 'https://mollstrands.se/kopvillkor',
  privacy_url: 'https://mollstrands.se/integritetspolicy',
  terms_version: '2026-12',
};

function guestOrderBodies(): Array<Record<string, unknown>> {
  return api.mock.calls
    .filter(([path]) => path === '/orders/guest')
    .map(([, init]) => JSON.parse((init as { body: string }).body) as Record<string, unknown>);
}

async function renderCheckout(raw: Record<string, unknown>) {
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <CheckoutSettingsProvider value={normalizeCheckoutSettings(raw)}>
        <StoreCheckoutPage />
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(container.querySelectorAll('button[type="submit"]')).toHaveLength(2));
  const set = (id: string, value: string) => fireEvent.change(container.querySelector(`#${id}`)!, { target: { value } });
  set('ck_email', 'sara@example.se');
  set('ck_fn', 'Sara');
  set('ck_ln', 'Berg');
  set('ck_cc', 'SE');
  set('ck_l1', 'Storgatan 1');
  set('ck_city', 'Lund');
  set('ck_pc', '22100');
  // The card button waits for the element and for the (debounced) quote.
  await waitFor(() => expect(container.querySelector('button[type="submit"]')).not.toBeDisabled(), { timeout: 4000 });
  return container;
}

const submit = (root: Element) => fireEvent.submit(root.querySelector('button[type="submit"]')!.closest('form')!);
const box = (root: Element) => root.querySelector<HTMLInputElement>('[data-testid="checkout-terms"] input[type="checkbox"]')!;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  h.elementsSubmit.mockReset().mockResolvedValue({});
  h.confirmPayment.mockReset().mockResolvedValue({ error: { type: 'card_error', message: 'declined' } });
  api.mockReset();
  api.mockImplementation((path: string) => {
    if (path.startsWith('/payments/config')) return Promise.resolve({ stripeConfigured: true, publishableKey: 'pk_test_x' });
    if (path === '/shipping/estimate') return Promise.resolve({ available: true, cost: 0 });
    if (path === '/orders/guest') return Promise.resolve({ order: { id: 'o1', order_number: 'ORD-1' }, guest_token: 'gt' });
    return Promise.reject(new Error('offline'));
  });
  h.cart = {
    items: [{ id: 'local_1', productId: 'p1', title: 'Card', price: 100, quantity: 1 }],
    loading: false, subtotal: 100, total: 100, discount: 0, coupon: null, currency: 'SEK',
    taxLines: [], taxPricingMode: 'INCLUSIVE', taxEstimated: false, totalWithTax: 100, b2bNet: null, netItems: null,
    clearCart: vi.fn().mockResolvedValue(undefined), applyCoupon: vi.fn(), removeCoupon: vi.fn(),
    syncGuestCartToServer: vi.fn().mockResolvedValue([]),
    removeItem: vi.fn(), hasUnavailableItems: false, removeUnavailableLines: vi.fn(),
  };
});

describe('classic checkout terms checkbox, card payment', () => {
  it('unticked: the Payment Element is not submitted and no order is created', async () => {
    const root = await renderCheckout(TERMS);
    submit(root);
    await waitFor(() => expect(screen.getAllByText(en.checkout.termsCheckboxRequired).length).toBeGreaterThan(0));
    expect(h.elementsSubmit).not.toHaveBeenCalled();
    expect(guestOrderBodies()).toEqual([]);
  });

  it('ticked: the card order carries terms_accepted: true', async () => {
    const root = await renderCheckout(TERMS);
    fireEvent.click(box(root));
    submit(root);
    await waitFor(() => expect(guestOrderBodies()).toHaveLength(1));
    expect(h.elementsSubmit).toHaveBeenCalledTimes(1);
    expect(guestOrderBodies()[0]).toMatchObject({ payment_method: 'STRIPE', terms_accepted: true });
  });

  it('setting off: the card order body has no terms key', async () => {
    const root = await renderCheckout({});
    submit(root);
    await waitFor(() => expect(guestOrderBodies()).toHaveLength(1));
    expect(guestOrderBodies()[0]!.payment_method).toBe('STRIPE');
    expect('terms_accepted' in guestOrderBodies()[0]!).toBe(false);
  });
});
