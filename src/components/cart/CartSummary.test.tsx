import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CartCouponLine, CartSummary } from './CartSummary';

// Cart drawer summary (M182): a free-shipping coupon has no line discount,
// so the shipping row is where the shopper sees what the code gives.

const buyer = vi.hoisted(() => ({ isCompany: false }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: buyer.isCompany, settings: {} }) }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: (ns?: string) => (key: string) => (ns ? `${ns}.${key}` : key),
}));
vi.mock('./ReverseChargeCartHint', () => ({ ReverseChargeCartHint: () => null }));
vi.mock('./TaxIncludedSummary', () => ({ TaxIncludedSummary: () => null }));

const base = { subtotal: 300, total: 300, currency: 'SEK', locale: 'sv' };

describe('CartSummary shipping row', () => {
  afterEach(() => {
    cleanup();
    buyer.isCompany = false;
  });

  it('without a coupon: "calculated at checkout"', () => {
    render(<CartSummary {...base} />);
    expect(screen.getByText('cart.calculatedAtCheckout')).toBeTruthy();
    expect(screen.queryByTestId('summary-free-shipping')).toBeNull();
  });

  it('free-shipping coupon: "Free shipping" in green, no discount row for a zero discount, total = subtotal', () => {
    const { container } = render(<CartSummary {...base} discount={0} freeShipping />);
    const el = screen.getByTestId('summary-free-shipping');
    expect(el.textContent).toBe('checkout.freeShippingLabel');
    expect(el.className).toContain('text-green-600');
    expect(screen.queryByText('cart.calculatedAtCheckout')).toBeNull();
    expect(screen.queryByText('cart.discount')).toBeNull();
    expect(container.textContent).not.toMatch(/-\s*0,00/);
    expect(screen.getAllByText(/^300,00\s*kr$/)).toHaveLength(2);
  });

  it('free-shipping coupon in the company (net) view', () => {
    buyer.isCompany = true;
    render(<CartSummary {...base} discount={0} freeShipping netItems={240} />);
    expect(screen.getByTestId('summary-free-shipping').textContent).toBe('checkout.freeShippingLabel');
    expect(screen.queryByText('cart.calculatedAtCheckout')).toBeNull();
    expect(screen.queryByText(/includesDiscount/)).toBeNull();
  });

  it('T12: a 0 % coupon adds no "discount 0" row; the code line says it is applied', () => {
    const { container } = render(
      <>
        <CartCouponLine code="ANNA" />
        <CartSummary {...base} discount={0} />
      </>,
    );
    expect(screen.getByTestId('cart-coupon-line').textContent).toBe('cart.couponApplied: ANNA');
    expect(screen.queryByText('cart.discount')).toBeNull();
    expect(container.textContent).not.toMatch(/-\s*0,00/);
  });

  it('a cart without shipping shows no shipping row, coupon or not', () => {
    render(<CartSummary {...base} freeShipping requiresShipping={false} />);
    expect(screen.queryByTestId('summary-free-shipping')).toBeNull();
    expect(screen.queryByText('cart.shipping')).toBeNull();
  });
});

// M182b: the drawer's "Coupon applied" line carries the coupon's name and description.
describe('CartCouponLine', () => {
  afterEach(() => cleanup());

  const translations = [
    { locale: 'en', title: 'Spring sale', description: 'English text' },
    { locale: 'sv', title: 'Sale two', description: '<i>Plain</i> text' },
  ];

  it('title next to the code, description under it, in the given locale, as text', () => {
    render(<CartCouponLine code="SPRING" translations={translations} locale="sv" />);
    const line = screen.getByTestId('cart-coupon-line');
    expect(line.textContent).toContain('cart.couponApplied: SPRING');
    expect(screen.getByTestId('coupon-title').textContent).toBe('Sale two');
    expect(screen.getByTestId('coupon-title').className).toContain('truncate');
    const description = screen.getByTestId('coupon-description');
    expect(description.textContent).toBe('Plain text');
    expect(description.querySelector('i')).toBeNull();
    expect(description.className).toContain('line-clamp-3');
    // Direction follows the text itself (a fallback row may be in another script).
    expect(screen.getByTestId('coupon-title').getAttribute('dir')).toBe('auto');
    expect(description.getAttribute('dir')).toBe('auto');
    // A long code pushes the title to its own line instead of squeezing it away.
    expect(screen.getByTestId('coupon-title').parentElement?.className).toContain('flex-wrap');
    expect(screen.getByTestId('coupon-title').className).toContain('max-w-full');
  });

  it('falls back to the first row for a locale without one', () => {
    render(<CartCouponLine code="SPRING" translations={translations} locale="de" />);
    expect(screen.getByTestId('coupon-title').textContent).toBe('Spring sale');
  });

  it('only the code line without texts (absent, empty, title = code)', () => {
    for (const rows of [undefined, [], [{ locale: 'sv', title: 'spring', description: null }]]) {
      render(<CartCouponLine code="SPRING" translations={rows} locale="sv" />);
      expect(screen.getByTestId('cart-coupon-line').textContent).toBe('cart.couponApplied: SPRING');
      expect(screen.queryByTestId('coupon-title')).toBeNull();
      expect(screen.queryByTestId('coupon-description')).toBeNull();
      cleanup();
    }
  });
});
