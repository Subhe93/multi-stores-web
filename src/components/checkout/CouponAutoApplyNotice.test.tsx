import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CouponAutoApplyNotice } from './CouponAutoApplyNotice';

// Auto-apply notice (M182b): an applied link code also shows the coupon's
// name and description; every other state renders as before.

let cartValue: Record<string, unknown> = {};
vi.mock('@/hooks/useCart', () => ({ useCart: () => cartValue }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (key: string, values?: Record<string, string>) => (values?.code ? `${key}:${values.code}` : key),
}));

const translations = [
  { locale: 'en', title: 'Spring sale', description: 'English text' },
  { locale: 'sv', title: 'Sale two', description: '<u>Plain</u> text' },
];
const coupon = { code: 'SPRING', discount: 10, type: 'percentage', translations };

describe('CouponAutoApplyNotice texts', () => {
  afterEach(() => cleanup());

  it('applied: message, then title and description in the page locale, as text', () => {
    cartValue = { couponNotice: { code: 'spring', status: 'applied' }, coupon, dismissCouponNotice: vi.fn() };
    render(<CouponAutoApplyNotice />);
    expect(screen.getByText('cart.couponAutoApplied:spring')).toBeTruthy();
    expect(screen.getByTestId('coupon-title').textContent).toBe('Sale two');
    const description = screen.getByTestId('coupon-description');
    expect(description.textContent).toBe('<u>Plain</u> text');
    expect(description.querySelector('u')).toBeNull();
    expect(description.className).toContain('line-clamp-3');
    expect(screen.getByTestId('coupon-title').getAttribute('dir')).toBe('auto');
    expect(description.getAttribute('dir')).toBe('auto');
  });

  it('nothing extra: no texts, another code applied, pending or invalid', () => {
    const cases: Record<string, unknown>[] = [
      { couponNotice: { code: 'SPRING', status: 'applied' }, coupon: { ...coupon, translations: undefined } },
      { couponNotice: { code: 'SPRING', status: 'applied' }, coupon: { ...coupon, code: 'OTHER' } },
      { couponNotice: { code: 'SPRING', status: 'pending' }, coupon },
      { couponNotice: { code: 'SPRING', status: 'invalid' }, coupon: null },
    ];
    for (const value of cases) {
      cartValue = { ...value, dismissCouponNotice: vi.fn() };
      render(<CouponAutoApplyNotice />);
      expect(screen.getByRole('status')).toBeTruthy();
      expect(screen.queryByTestId('coupon-title')).toBeNull();
      expect(screen.queryByTestId('coupon-description')).toBeNull();
      cleanup();
    }
  });

  it('renders nothing without a notice', () => {
    cartValue = { couponNotice: null, coupon, dismissCouponNotice: vi.fn() };
    const { container } = render(<CouponAutoApplyNotice />);
    expect(container.textContent).toBe('');
  });
});
