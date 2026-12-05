import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OrderSummary, shippingValueClass, type OrderSummaryProps } from './OrderSummary';

// Shipping value colour (store-kind audit gap 7): an unknown cost must not
// look free; green only for a real 0 or a free-shipping coupon.

const buyer = vi.hoisted(() => ({ isCompany: false }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: buyer.isCompany, settings: {} }) }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (key: string, values?: Record<string, string>) => (values?.label ? `${key}:${values.label}` : key),
}));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));

const t = (key: string) => key;

function props(over: Partial<OrderSummaryProps> = {}): OrderSummaryProps {
  return {
    items: [{ id: 'l1', title: 'Mug', price: 300, quantity: 1 }],
    subtotal: 300, discount: 0, total: 300, currency: 'SEK',
    coupon: null, couponCode: '', setCouponCode: vi.fn(), couponLoading: false, couponError: '',
    onApplyCoupon: vi.fn(), onRemoveCoupon: vi.fn(),
    shippingCost: null, shippingEstimate: null, shippingLoading: false, shippingError: '',
    effectiveShipping: 0,
    t,
    ...over,
  };
}

describe('shippingValueClass', () => {
  it('is grey while unknown or loading, green only for a real free shipping', () => {
    expect(shippingValueClass({ shippingLoading: false, couponFreeShipping: false, shippingCost: null })).toBe('text-gray-500');
    expect(shippingValueClass({ shippingLoading: true, couponFreeShipping: false, shippingCost: 0 })).toBe('text-gray-500');
    expect(shippingValueClass({ shippingLoading: false, couponFreeShipping: false, shippingCost: 0 })).toContain('text-green-600');
    expect(shippingValueClass({ shippingLoading: false, couponFreeShipping: true, shippingCost: null })).toContain('text-green-600');
    expect(shippingValueClass({ shippingLoading: false, couponFreeShipping: false, shippingCost: 49 })).toContain('text-gray-900');
  });
});

describe('OrderSummary shipping row', () => {
  it('"calculated at checkout" is neutral grey, not green (effectiveShipping 0 is ignored)', () => {
    render(<OrderSummary {...props()} />);
    const el = screen.getByTestId('summary-shipping');
    expect(el.textContent).toBe('cart.calculatedAtCheckout');
    expect(el.className).toContain('text-gray-500');
    expect(el.className).not.toContain('text-green-600');
  });

  it('a quoted 0 and a free-shipping coupon are green', () => {
    const { unmount } = render(<OrderSummary {...props({ shippingCost: 0 })} />);
    expect(screen.getByTestId('summary-shipping').className).toContain('text-green-600');
    unmount();
    render(<OrderSummary {...props({ coupon: { code: 'FRAKT', type: 'percentage', discount: 0, freeShipping: true } })} />);
    const el = screen.getByTestId('summary-shipping');
    expect(el.textContent).toBe('checkout.freeShippingLabel');
    expect(el.className).toContain('text-green-600');
  });

  // M182: a FREE_SHIPPING promotion with a code carries no line discount.
  it('a free-shipping coupon: code chip, free shipping whatever the method costs, no discount row, total = subtotal', () => {
    const { container } = render(<OrderSummary {...props({
      coupon: { code: 'FRAKT', type: 'fixed', discount: 0, freeShipping: true },
      // The selected method's price; the coupon makes the order charge 0.
      shippingCost: 49, effectiveShipping: 0, discount: 0, total: 300,
      shippingEstimate: { min: 2, max: 4 },
    })} />);
    expect(screen.getByText('FRAKT')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'cart.removeCoupon' })).toBeTruthy();
    const el = screen.getByTestId('summary-shipping');
    expect(el.textContent).toBe('checkout.freeShippingLabel');
    expect(el.className).toContain('text-green-600');
    expect(screen.queryByText('cart.discount')).toBeNull();
    // No "-0,00 kr" anywhere, and the 49 of the method is not shown or added.
    expect(container.textContent).not.toMatch(/-\s*0,00/);
    expect(container.textContent).not.toMatch(/49,00/);
    expect(container.textContent).not.toMatch(/349,00/);
    expect(screen.getAllByText(/^300,00\s*kr$/).length).toBeGreaterThanOrEqual(2);
  });

  it('a priced shipping is dark', () => {
    render(<OrderSummary {...props({ shippingCost: 49, effectiveShipping: 49 })} />);
    expect(screen.getByTestId('summary-shipping').className).toContain('text-gray-900');
  });
});

// Price format (QA 2026-11-14): the checkout summary used the 'en' default and
// showed "SEK 275.00" next to a cart and Kustom iframe showing "275,00 kr".
describe('OrderSummary money format', () => {
  const kr = (n: string) => new RegExp(`^-?${n}\\s*kr$`);

  it('formats line, subtotal, shipping and total in the storefront locale', () => {
    render(<OrderSummary {...props({ shippingCost: 49, effectiveShipping: 49, total: 349 })} />);
    expect(screen.getByTestId('summary-shipping').textContent).toMatch(kr('49,00'));
    expect(screen.getAllByText(kr('300,00')).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(kr('349,00'))).toBeTruthy();
    expect(screen.queryByText(/SEK/)).toBeNull();
  });

  it('formats the tax rows in the same locale', () => {
    render(<OrderSummary {...props({ taxLines: [{ label: 'Moms', rate_bp: 2500, tax_amount: 55, taxable_amount: 220 } as never] })} />);
    // M160: INCLUSIVE + private buyer → the amount sits behind the details toggle.
    fireEvent.click(screen.getByRole('button', { name: /taxDetails/ }));
    expect(screen.getByText(kr('55,00'))).toBeVisible();
  });

  it('an explicit locale prop wins', () => {
    render(<OrderSummary {...props({ locale: 'en' })} />);
    expect(screen.getAllByText(/SEK\s*300\.00/).length).toBeGreaterThanOrEqual(2);
  });
});

// Cart of services / digital products only (Shopify "Physical product" off):
// the summary has no shipping row, note, estimate or error.
describe('OrderSummary without shipping', () => {
  it('requiresShipping={false} renders no shipping row, note, estimate or error', () => {
    render(
      <OrderSummary
        {...props({
          requiresShipping: false,
          shippingCost: 0,
          shippingNote: 'note-under-shipping',
          shippingEstimate: { min: 2, max: 4 },
          shippingError: 'shipping-error',
          shippingMethodName: 'Standard',
        })}
      />,
    );
    expect(screen.queryByTestId('summary-shipping')).toBeNull();
    expect(screen.queryByText(/cart\.shipping/)).toBeNull();
    expect(screen.queryByText('note-under-shipping')).toBeNull();
    expect(screen.queryByText('shipping-error')).toBeNull();
    expect(screen.queryByText(/checkout\.businessDays/)).toBeNull();
    // Subtotal and total stay.
    expect(screen.getByText('cart.subtotal')).toBeTruthy();
    expect(screen.getByText('cart.total')).toBeTruthy();
  });

  it('the default (and an explicit true) render exactly the same markup as before', () => {
    const base = render(<OrderSummary {...props({ shippingCost: 49, effectiveShipping: 49 })} />);
    const html = base.container.innerHTML;
    base.unmount();
    const explicit = render(<OrderSummary {...props({ shippingCost: 49, effectiveShipping: 49, requiresShipping: true })} />);
    expect(explicit.container.innerHTML).toBe(html);
    expect(screen.getByTestId('summary-shipping')).toBeTruthy();
  });
});

// M160: the VAT amount is collapsed only for private buyers with INCLUSIVE
// prices; the company view and EXCLUSIVE (net) prices keep it visible.
describe('OrderSummary VAT toggle exceptions', () => {
  const kr = (n: string) => new RegExp(`^-?${n}\\s*kr$`);
  const taxLines = [{ label: 'Moms', rate_bp: 2500, tax_amount: 55, taxable_amount: 220 } as never];

  it('INCLUSIVE private view collapses the amount by default', () => {
    render(<OrderSummary {...props({ taxLines })} />);
    expect(screen.getByText('taxIncludedStatement:Moms')).toBeTruthy();
    expect(screen.getByRole('button', { name: /taxDetails/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText(kr('55,00'))).not.toBeVisible();
  });

  it('company view shows the VAT amount without a toggle', () => {
    buyer.isCompany = true;
    try {
      render(<OrderSummary {...props({ taxLines })} />);
      expect(screen.queryByRole('button', { name: /taxDetails/ })).toBeNull();
      expect(screen.getAllByText(kr('55,00')).length).toBeGreaterThanOrEqual(1);
      for (const el of screen.getAllByText(kr('55,00'))) expect(el).toBeVisible();
    } finally {
      buyer.isCompany = false;
    }
  });

  it('EXCLUSIVE shows rows without a toggle', () => {
    render(<OrderSummary {...props({ taxLines, pricingMode: 'EXCLUSIVE' })} />);
    expect(screen.queryByRole('button', { name: /taxDetails/ })).toBeNull();
    expect(screen.getByText(kr('55,00'))).toBeVisible();
  });
});

// M182b: the coupon's name and description (store owner's plain text).
describe('OrderSummary coupon texts', () => {
  const translations = [
    { locale: 'en', title: 'Spring sale', description: 'English text' },
    { locale: 'sv', title: 'Sale <b>two</b>', description: 'Line one\nLine two' },
  ];

  it('shows the title next to the code and the description under it, in the page locale, as text', () => {
    const { container } = render(<OrderSummary {...props({ coupon: { code: 'SPRING', type: 'percentage', discount: 10, translations } })} />);
    expect(screen.getByText('SPRING')).toBeTruthy();
    const title = screen.getByTestId('coupon-title');
    expect(title.textContent).toBe('Sale <b>two</b>');
    expect(title.className).toContain('truncate');
    expect(title.querySelector('b')).toBeNull();
    const description = screen.getByTestId('coupon-description');
    expect(description.textContent).toBe('Line one\nLine two');
    expect(description.className).toContain('line-clamp-3');
    expect(title.getAttribute('dir')).toBe('auto');
    expect(description.getAttribute('dir')).toBe('auto');
    expect(title.parentElement?.className).toContain('flex-wrap');
    expect(title.className).toContain('max-w-full');
    expect(container.textContent).not.toContain('Spring sale');
    expect(screen.getByRole('button', { name: 'cart.removeCoupon' })).toBeTruthy();
  });

  it('falls back to the first row when the page locale has none', () => {
    render(<OrderSummary {...props({ coupon: { code: 'SPRING', type: 'percentage', discount: 10, translations: [translations[0]] } })} />);
    expect(screen.getByTestId('coupon-title').textContent).toBe('Spring sale');
  });

  it('nothing extra without texts, or when the title just repeats the code', () => {
    const { unmount } = render(<OrderSummary {...props({ coupon: { code: 'SPRING', type: 'percentage', discount: 10 } })} />);
    expect(screen.queryByTestId('coupon-title')).toBeNull();
    expect(screen.queryByTestId('coupon-description')).toBeNull();
    const plain = screen.getByText('SPRING').parentElement?.innerHTML;
    unmount();
    render(<OrderSummary {...props({
      coupon: { code: 'SPRING', type: 'percentage', discount: 10, translations: [{ locale: 'sv', title: ' spring ', description: '' }] },
    })} />);
    expect(screen.queryByTestId('coupon-title')).toBeNull();
    expect(screen.queryByTestId('coupon-description')).toBeNull();
    // Same markup as a coupon without texts: no layout shift.
    expect(screen.getByText('SPRING').parentElement?.innerHTML).toBe(plain);
  });
});
