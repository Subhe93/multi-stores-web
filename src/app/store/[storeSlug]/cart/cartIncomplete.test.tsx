import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StoreCartPage from './page';
import { resetSavedCountryCache } from '@/hooks/useCartQuote';
import { InvalidPersonalizationHint, isInvalidLine, hasInvalidPersonalization } from '@/components/cart/InvalidPersonalizationHint';

// QShot hand-off on the cart page: a line that arrived without required
// personalization shows the "complete your item" form, blocks checkout and
// names the product; the summary quote asks for leniency. Carts without such
// a line make no new request and send the same quote body as before.

const h = vi.hoisted(() => ({ cart: {} as Record<string, unknown> }));

vi.mock('next-intl', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${Object.values(params).join(',')})` : key;
  t.has = () => true;
  return { useTranslations: (ns?: string) => (ns ? (k: string, p?: Record<string, unknown>) => t(`${ns}.${k}`, p) : t), useLocale: () => 'ar' };
});
vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'qshot-test' }),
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
vi.mock('@/hooks/useCart', () => ({ useCart: () => h.cart }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: null }), readStoredAccessToken: () => null }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => ({ key: 'se', countries: ['SE'], currency: 'SEK' }) }));
vi.mock('@/hooks/useStoreTax', () => ({ useStoreTax: () => null }));
vi.mock('@/hooks/useStorePrimaryLocale', () => ({ useStorePrimaryLocale: () => 'en' }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: false, settings: {} }) }));
vi.mock('@/hooks/useLocalePath', () => ({ useLocalePath: () => (p: string) => p }));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));
vi.mock('@/components/cart/UnavailableRemovedNotice', () => ({
  UnavailableRemovedNotice: () => null,
  useCartAvailabilityCheck: () => undefined,
}));
vi.mock('@/components/checkout/CouponAutoApplyNotice', () => ({ CouponAutoApplyNotice: () => null }));
vi.mock('@/components/cart/ReverseChargeCartHint', () => ({ ReverseChargeCartHint: () => null }));
vi.mock('@/components/IfApp', () => ({ IfApp: () => null }));

const F_NAME = 'f-name';
const F_LOGO = 'f-logo';
const LINE = { id: 'local_1', productId: 'card', title: 'NFC card', price: 249, quantity: 2 };
const FLAGGED = { ...LINE, personalizationIncomplete: true as const, missingFieldIds: [F_NAME] };
const completeLineFields = vi.fn();

const fieldsAnswer = {
  items: [
    {
      product_id: 'card',
      custom_product_id: null,
      slug: 'nfc-card',
      personalization_enabled: false,
      field_values: [],
      custom_fields: [
        { id: F_NAME, name: 'name', type: 'TEXT', is_required: true, sort_order: 0, translations: [{ locale: 'ar', label: 'الاسم' }] },
        { id: F_LOGO, name: 'logo', type: 'FILE', is_required: false, sort_order: 1, translations: [{ locale: 'ar', label: 'الشعار' }] },
      ],
    },
  ],
};

function setCart(items: unknown[]) {
  const incomplete = items.some((i) => (i as { personalizationIncomplete?: boolean }).personalizationIncomplete);
  h.cart = {
    items, loading: false, subtotal: 498, total: 498, discount: 0, coupon: null, currency: 'SEK',
    pricesUpdated: false, handoffDropped: 0, migrationDropped: 0, migrationDropError: null, dismissPricesNotice: vi.fn(),
    taxLines: [], taxPricingMode: 'INCLUSIVE', taxEstimated: false, totalWithTax: 498, b2bNet: null, netItems: null,
    itemCount: 2, updateQuantity: vi.fn(), removeItem: vi.fn(), clearBundle: vi.fn(), clearCart: vi.fn(),
    applyCoupon: vi.fn(), removeCoupon: vi.fn(), hasUnavailableItems: false, hasIncompleteItems: incomplete,
    completeLineFields, storeId: 's1', marketKey: 'se', marketPreview: false,
  };
}

const callsTo = (suffix: string) => api.mock.calls.filter((c) => String(c[0]).endsWith(suffix));
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);

describe('cart page: hand-off line without required values', () => {
  beforeEach(() => {
    api.mockReset();
    completeLineFields.mockReset();
    localStorage.clear();
    resetSavedCountryCache();
    api.mockImplementation((path: string) =>
      String(path).endsWith('/cart-fields')
        ? Promise.resolve(fieldsAnswer)
        : Promise.resolve({ subtotal: 498, shipping_cost: 0, total: 498, currency: 'SEK', tax_lines: [], tax_pricing_mode: 'INCLUSIVE' }),
    );
  });
  afterEach(cleanup);

  it('shows the form for the missing field (and the optional upload), blocks checkout and names the line', async () => {
    setCart([FLAGGED]);
    render(<StoreCartPage />);
    await waitFor(() => expect(screen.getByLabelText(/الاسم/)).toBeInTheDocument());
    expect(screen.getByText('الشعار (cart.completeLine.optional)')).toBeInTheDocument();
    // No link to checkout; the hint names the product.
    expect(screen.queryByRole('link', { name: /cart\.checkout/ })).toBeNull();
    expect(screen.getByRole('button', { name: /cart\.checkout/ })).toBeDisabled();
    expect(screen.getByTestId('incomplete-lines-hint').textContent).toContain('cart.completeLine.checkoutBlocked(NFC card)');
    // Field definitions: one request for the flagged product.
    expect(bodyOf(callsTo('/storefront/qshot-test/cart-fields')[0]!)).toEqual({ locale: 'ar', lines: [{ product_id: 'card' }] });
    // The summary quote prices the incomplete line.
    await waitFor(() => expect(callsTo('/orders/quote').length).toBeGreaterThan(0));
    expect(bodyOf(callsTo('/orders/quote')[0]!)).toMatchObject({ allow_incomplete_personalization: true });
  });

  it('Save checks the required field on the client first, then saves the merged values', async () => {
    setCart([FLAGGED]);
    render(<StoreCartPage />);
    const input = await screen.findByLabelText(/الاسم/);
    fireEvent.click(screen.getByRole('button', { name: 'cart.completeLine.save' }));
    expect(completeLineFields).not.toHaveBeenCalled();
    expect(await screen.findByText(/errors\.CUSTOM_FIELD_REQUIRED/)).toBeInTheDocument();

    completeLineFields.mockResolvedValue(undefined);
    fireEvent.change(input, { target: { value: 'ACME' } });
    fireEvent.click(screen.getByRole('button', { name: 'cart.completeLine.save' }));
    await waitFor(() => expect(completeLineFields).toHaveBeenCalledTimes(1));
    expect(completeLineFields).toHaveBeenCalledWith('local_1', {
      values: { [F_NAME]: 'ACME' },
      display: [{ id: F_NAME, label: 'الاسم', value: 'ACME', display: null }],
    });
  });

  it('a field error from the server shows on its field', async () => {
    setCart([FLAGGED]);
    completeLineFields.mockRejectedValue({ code: 'CUSTOM_FIELD_TOO_LONG', field_id: F_NAME, field_name: 'name', params: { max: 3 } });
    render(<StoreCartPage />);
    fireEvent.change(await screen.findByLabelText(/الاسم/), { target: { value: 'ACME' } });
    fireEvent.click(screen.getByRole('button', { name: 'cart.completeLine.save' }));
    expect(await screen.findByText(/errors\.CUSTOM_FIELD_TOO_LONG/)).toBeInTheDocument();
  });

  it('a cart without such a line: no cart-fields request, no flag in the quote, checkout open', async () => {
    setCart([LINE]);
    render(<StoreCartPage />);
    await waitFor(() => expect(callsTo('/orders/quote').length).toBeGreaterThan(0));
    expect(callsTo('/cart-fields')).toHaveLength(0);
    expect(bodyOf(callsTo('/orders/quote')[0]!)).not.toHaveProperty('allow_incomplete_personalization');
    expect(screen.queryByTestId('complete-line-fields')).toBeNull();
    expect(screen.getByRole('link', { name: /cart\.checkout/ })).toHaveAttribute('href', '/checkout');
  });
});

describe('checkout guard (isInvalidLine)', () => {
  it('blocks on an incomplete hand-off line', () => {
    expect(isInvalidLine({ personalizationIncomplete: true })).toBe(true);
    expect(isInvalidLine({})).toBe(false);
    expect(hasInvalidPersonalization([{}, { personalizationIncomplete: true }])).toBe(true);
    expect(hasInvalidPersonalization([{}, { personalizationIncomplete: false }])).toBe(false);
  });

  it('the checkout hint asks to complete (not update) incomplete lines', () => {
    render(<InvalidPersonalizationHint items={[{ title: 'NFC card', personalizationIncomplete: true }]} />);
    expect(screen.getByRole('alert').textContent).toContain('checkout.personalizationIncomplete(NFC card)');
    cleanup();
    render(
      <InvalidPersonalizationHint
        items={[{ title: 'NFC card', personalizationIncomplete: true }, { title: 'Mug', personalizationInvalid: true }]}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('checkout.personalizationInvalid(NFC card, Mug)');
    cleanup();
  });
});
