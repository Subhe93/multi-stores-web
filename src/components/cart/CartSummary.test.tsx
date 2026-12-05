import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CartSummary } from './CartSummary';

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

  it('a cart without shipping shows no shipping row, coupon or not', () => {
    render(<CartSummary {...base} freeShipping requiresShipping={false} />);
    expect(screen.queryByTestId('summary-free-shipping')).toBeNull();
    expect(screen.queryByText('cart.shipping')).toBeNull();
  });
});
