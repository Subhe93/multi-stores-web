import type { ReactNode } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import ar from '@/i18n/messages/ar.json';
import en from '@/i18n/messages/en.json';

// Legal links at the pay button (`checkout_settings.checkout_legal_links`) on
// the real classic checkout page: one line under each of the two submit
// buttons when on, and exactly the previous DOM when absent.

const h = vi.hoisted(() => ({ cart: {} as Record<string, unknown>, pathname: '/checkout' }));
const api = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'shop' }),
  usePathname: () => h.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock('@/lib/api', () => ({
  api,
  storefront: { getStore: () => Promise.resolve({ id: 's1', cod_enabled: true, stripe_enabled: false, kustom_enabled: false }) },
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

const LINE = { id: 'local_1', productId: 'p1', title: 'Card', price: 100, quantity: 1 };

function setCart(line: Record<string, unknown> = {}) {
  h.cart = {
    items: [{ ...LINE, ...line }], loading: false, subtotal: 100, total: 100, discount: 0, coupon: null, currency: 'SEK',
    taxLines: [], taxPricingMode: 'INCLUSIVE', taxEstimated: false, totalWithTax: 100, b2bNet: null, netItems: null,
    clearCart: vi.fn(), applyCoupon: vi.fn(), removeCoupon: vi.fn(), syncGuestCartToServer: vi.fn(),
    removeItem: vi.fn(), hasUnavailableItems: false, removeUnavailableLines: vi.fn(),
  };
}

async function renderCheckout(raw: Record<string, unknown>, locale: 'en' | 'ar' = 'en') {
  h.pathname = locale === 'en' ? '/checkout' : `/${locale}/checkout`;
  const { container } = render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="UTC">
      <CheckoutSettingsProvider value={normalizeCheckoutSettings(raw)}>
        <StoreCheckoutPage />
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(container.querySelectorAll('button[type="submit"]')).toHaveLength(2));
  return container;
}

const legalLines = (root: Element) => Array.from(root.querySelectorAll('[data-testid="checkout-legal"]'));

beforeEach(() => {
  // jsdom has no matchMedia; the page reads it to pick the active layout.
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  api.mockReset();
  api.mockImplementation(() => Promise.reject(new Error('offline')));
  setCart();
});

describe('classic checkout legal line', () => {
  it('absent setting: no line, and the rest of the page is the same as with it', async () => {
    const off = (await renderCheckout({})).innerHTML;
    cleanup();
    const on = await renderCheckout({ checkout_legal_links: true });
    expect(off).not.toContain('checkout-legal');
    expect(off).not.toContain('/legal/');
    expect(legalLines(on)).toHaveLength(2);
    legalLines(on).forEach((el) => el.remove());
    expect(on.innerHTML).toBe(off);
  });

  it('on: one line in the panel of each submit button, after the button', async () => {
    const root = await renderCheckout({ checkout_legal_links: true });
    const lines = legalLines(root);
    const buttons = Array.from(root.querySelectorAll('button[type="submit"]'));
    buttons.forEach((button, i) => {
      expect(lines[i]!.parentElement).toBe(button.parentElement);
      expect(button.compareDocumentPosition(lines[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('links keep the buyer\'s language', async () => {
    const root = await renderCheckout({ checkout_legal_links: true }, 'ar');
    for (const line of legalLines(root)) {
      expect(Array.from(line.querySelectorAll('a'), (a) => a.getAttribute('href')).sort()).toEqual([
        '/ar/legal/privacy', '/ar/legal/refund', '/ar/legal/terms',
      ]);
    }
  });

  it('the personalised sentence follows the cart lines', async () => {
    expect((await renderCheckout({ checkout_legal_links: true })).textContent).not.toContain(en.checkout.personalisedNotice);
    cleanup();
    setCart({ customFields: { name: 'Sara' } });
    const root = await renderCheckout({ checkout_legal_links: true });
    for (const line of legalLines(root)) expect(line.textContent).toContain(en.checkout.personalisedNotice);
    cleanup();
    // Field values without the setting add nothing.
    expect((await renderCheckout({})).textContent).not.toContain(en.checkout.personalisedNotice);
  });
});
