import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import en from '@/i18n/messages/en.json';
import sv from '@/i18n/messages/sv.json';

// Terms-acceptance checkbox (M190) on the real classic checkout page: one box
// above each of the two submit buttons, no order call while it is unticked,
// `terms_accepted: true` in the order body once ticked, and exactly the
// previous page and body for a store without the setting.

const h = vi.hoisted(() => ({
  cart: {} as Record<string, unknown>,
  auth: { token: null as string | null },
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
vi.mock('@/hooks/useCart', () => ({ useCart: () => h.cart }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    token: h.auth.token, user: h.auth.token ? { id: 'u1', email: 'sara@example.se' } : null,
    login: vi.fn(), register: vi.fn(), registerGuest: vi.fn(),
  }),
  readStoredAccessToken: () => h.auth.token,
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
vi.mock('@/components/tracking/clarity', () => ({ navigateRespectingClarity: (href: string, go: (href: string) => void) => go(href) }));

import StoreCheckoutPage from './page';

const TERMS = {
  terms_checkbox: true,
  terms_url: 'https://mollstrands.se/kopvillkor',
  privacy_url: 'https://mollstrands.se/integritetspolicy',
  terms_version: '2026-12',
};
const ADDRESS = {
  id: 'a1', full_name: 'Sara Berg', line1: 'Storgatan 1', city: 'Lund', postal_code: '22100', country_code: 'SE', is_default: true,
};

function setCart() {
  h.cart = {
    items: [{ id: 'local_1', productId: 'p1', title: 'Card', price: 100, quantity: 1 }],
    loading: false, subtotal: 100, total: 100, discount: 0, coupon: null, currency: 'SEK',
    taxLines: [], taxPricingMode: 'INCLUSIVE', taxEstimated: false, totalWithTax: 100, b2bNet: null, netItems: null,
    clearCart: vi.fn().mockResolvedValue(undefined), applyCoupon: vi.fn(), removeCoupon: vi.fn(),
    syncGuestCartToServer: vi.fn().mockResolvedValue([]),
    removeItem: vi.fn(), hasUnavailableItems: false, removeUnavailableLines: vi.fn(),
  };
}

/** Every `api` call of an order endpoint, as `[path, parsed body]`. */
function orderCalls(): Array<[string, Record<string, unknown>]> {
  return api.mock.calls
    .filter(([path]) => path === '/orders' || path === '/orders/guest')
    .map(([path, init]) => [path as string, JSON.parse((init as { body: string }).body) as Record<string, unknown>]);
}

async function renderCheckout(raw: Record<string, unknown>, locale: 'en' | 'sv' = 'en') {
  const { container } = render(
    <NextIntlClientProvider locale={locale} messages={locale === 'sv' ? sv : en} timeZone="UTC">
      <CheckoutSettingsProvider value={normalizeCheckoutSettings(raw)}>
        <StoreCheckoutPage />
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(container.querySelectorAll('button[type="submit"]')).toHaveLength(2));
  return container;
}

function fillGuestForm(root: Element) {
  const set = (id: string, value: string) => fireEvent.change(root.querySelector(`#${id}`)!, { target: { value } });
  set('ck_email', 'sara@example.se');
  set('ck_fn', 'Sara');
  set('ck_ln', 'Berg');
  set('ck_cc', 'SE');
  set('ck_l1', 'Storgatan 1');
  set('ck_city', 'Lund');
  set('ck_pc', '22100');
}

/** The page's API: shipping and addresses answer, the guest order as given. */
function mockApi(guestOrder: () => Promise<unknown>) {
  api.mockImplementation((path: string) => {
    if (path === '/orders/guest') return guestOrder();
    if (path === '/orders') return Promise.resolve({ id: 'o2' });
    if (path === '/customers/me/addresses') return Promise.resolve([ADDRESS]);
    if (path === '/shipping/estimate') return Promise.resolve({ available: true, cost: 0 });
    return Promise.reject(new Error('offline'));
  });
}
const refused = () => Promise.reject(Object.assign(new Error('You must accept the purchase terms to place this order.'), {
  status: 400, code: 'CHECKOUT_TERMS_NOT_ACCEPTED',
}));

const submit = (root: Element) => fireEvent.submit(root.querySelector('button[type="submit"]')!.closest('form')!);
const boxes = (root: Element) => Array.from(root.querySelectorAll<HTMLInputElement>('[data-testid="checkout-terms"] input[type="checkbox"]'));

beforeEach(() => {
  // jsdom has no matchMedia; the page reads it to pick the active layout.
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  h.auth.token = null;
  Object.values(h.router).forEach((fn) => fn.mockReset());
  api.mockReset();
  mockApi(() => Promise.resolve({ order: { id: 'o1', order_number: 'ORD-1' }, guest_token: 'gt' }));
  setCart();
});

describe('classic checkout terms checkbox', () => {
  it('absent setting: no box, and the page is the same as with it once the boxes are removed', async () => {
    const off = (await renderCheckout({})).innerHTML;
    cleanup();
    const on = await renderCheckout(TERMS);
    expect(off).not.toContain('checkout-terms');
    const nodes = Array.from(on.querySelectorAll('[data-testid="checkout-terms"]'));
    expect(nodes).toHaveLength(2);
    nodes.forEach((el) => el.remove());
    expect(on.innerHTML).toBe(off);
  });

  it('on: one unticked box in the panel of each submit button, before the button', async () => {
    const root = await renderCheckout(TERMS, 'sv');
    const buttons = Array.from(root.querySelectorAll('button[type="submit"]'));
    const nodes = Array.from(root.querySelectorAll('[data-testid="checkout-terms"]'));
    buttons.forEach((button, i) => {
      expect(nodes[i]!.parentElement).toBe(button.parentElement);
      expect(nodes[i]!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button).not.toBeDisabled();
    });
    for (const box of boxes(root)) expect(box).not.toBeChecked();
    expect(nodes[0]!.textContent).toBe('Jag godkänner köpvillkoren och har tagit del av integritetspolicyn');
  });

  it('the two boxes share one state', async () => {
    const root = await renderCheckout(TERMS);
    fireEvent.click(boxes(root)[1]!);
    for (const box of boxes(root)) expect(box).toBeChecked();
    fireEvent.click(boxes(root)[0]!);
    for (const box of boxes(root)) expect(box).not.toBeChecked();
  });

  it('the plain legal line is hidden while the checkbox is on', async () => {
    const root = await renderCheckout({ ...TERMS, checkout_legal_links: true });
    expect(root.querySelector('[data-testid="checkout-legal"]')).toBeNull();
    expect(root.querySelectorAll('[data-testid="checkout-terms"]')).toHaveLength(2);
  });

  it('unticked: the submit is blocked with the inline error, focused, and no order call is made', async () => {
    const root = await renderCheckout(TERMS);
    fillGuestForm(root);
    submit(root);
    await waitFor(() => expect(screen.getAllByText(en.checkout.termsCheckboxRequired)).toHaveLength(2));
    for (const box of boxes(root)) expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(boxes(root)).toContain(document.activeElement);
    expect(orderCalls()).toEqual([]);
    // Ticking the box clears the error.
    fireEvent.click(boxes(root)[0]!);
    expect(screen.queryByText(en.checkout.termsCheckboxRequired)).toBeNull();
  });

  it('unticked with an incomplete form: both problems are reported, still no order call', async () => {
    const root = await renderCheckout(TERMS);
    submit(root);
    await waitFor(() => expect(screen.getAllByText(en.checkout.termsCheckboxRequired)).toHaveLength(2));
    expect(root.textContent).toContain(en.checkout.errors.nameRequired);
    expect(orderCalls()).toEqual([]);
  });

  it('guest, ticked: the order body carries terms_accepted: true and nothing else about the terms', async () => {
    const root = await renderCheckout(TERMS);
    fillGuestForm(root);
    fireEvent.click(boxes(root)[0]!);
    submit(root);
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    const [path, body] = orderCalls()[0]!;
    expect(path).toBe('/orders/guest');
    expect(body.terms_accepted).toBe(true);
    expect(body.payment_method).toBe('COD');
    // The server takes the links, the version and the text from the store.
    expect(Object.keys(body).filter((k) => /terms|privacy|refund/.test(k))).toEqual(['terms_accepted']);
    await waitFor(() => expect(h.router.push).toHaveBeenCalledWith('/checkout/confirmation?orderId=o1'));
  });

  it('signed in, ticked: POST /orders carries terms_accepted: true', async () => {
    h.auth.token = 'jwt';
    const root = await renderCheckout(TERMS);
    await waitFor(() => expect(root.textContent).toContain('Storgatan 1'));
    fireEvent.click(boxes(root)[0]!);
    submit(root);
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    const [path, body] = orderCalls()[0]!;
    expect(path).toBe('/orders');
    expect(body).toMatchObject({ payment_method: 'COD', terms_accepted: true, locale: 'en' });
  });

  it('setting off: the body has no terms key (same body as before)', async () => {
    const root = await renderCheckout({});
    fillGuestForm(root);
    submit(root);
    await waitFor(() => expect(orderCalls()).toHaveLength(1));
    expect('terms_accepted' in orderCalls()[0]![1]).toBe(false);
  });

  it('the API refuses (CHECKOUT_TERMS_NOT_ACCEPTED): the same inline error, no generic box', async () => {
    mockApi(refused);
    const root = await renderCheckout(TERMS);
    fillGuestForm(root);
    fireEvent.click(boxes(root)[0]!);
    submit(root);
    await waitFor(() => expect(screen.getAllByText(en.checkout.termsCheckboxRequired)).toHaveLength(2));
    expect(root.querySelector('[data-checkout-error]')).toBeNull();
    expect(h.router.push).not.toHaveBeenCalled();
  });

  it('the store turned the setting on while the page was open: message + settings reload', async () => {
    mockApi(refused);
    const root = await renderCheckout({});
    fillGuestForm(root);
    submit(root);
    await waitFor(() => expect(h.router.refresh).toHaveBeenCalledTimes(1));
    expect(root.querySelector('[data-checkout-error]')!.textContent).toContain(en.errors.CHECKOUT_TERMS_NOT_ACCEPTED);
  });
});
