import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/messages/en.json';

// M190: Kustom's validation refused the purchase because the terms checkbox
// of the payment frame was not accepted. The checkout shows the reason and
// drops the remembered session before the hook opens one, so a session from
// before the store turned the checkbox on is replaced. No checkbox of our
// own is rendered: the Kustom-first checkbox lives inside the frame.

const nav = vi.hoisted(() => ({ search: '' }));
const calls = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/checkout',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next-intl', () => {
  const t = Object.assign((key: string) => key, { rich: (key: string) => key, has: () => true });
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/hooks/useKustomCheckout', async () => {
  const { useEffect } = await import('react');
  return {
    clearKustomCheckoutSession: (slug: string) => { calls.order.push(`clear:${slug}`); },
    useKustomCheckout: () => {
      // Stands for the hook's own session effect (resume or create).
      useEffect(() => { calls.order.push('establish'); }, []);
      return {
        html: '<div/>', loading: false, updating: false, failed: false, unavailableBlocked: false, syncFailed: false,
        refusal: null, failedCode: null, totals: null, totalsBuyer: null, session: null, retry: () => {},
      };
    },
  };
});
vi.mock('@/hooks/useFocusedStorefront', () => ({ useContinueShoppingLink: (href: string) => ({ href }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: null, user: null, loading: false, refresh: async () => null }) }));
vi.mock('@/hooks/useCart', () => ({
  useCart: () => ({
    items: [{ id: 'l1', productId: 'p1', quantity: 1, price: 10, title: 'Riskettan' }],
    subtotal: 10, total: 10, coupon: null, discount: 0, currency: 'SEK', loading: false,
    taxLines: [], taxPricingMode: 'INCLUSIVE', taxEstimated: false, b2bNet: null, netItems: null,
    updateQuantity: vi.fn(), removeItem: vi.fn(), applyCoupon: vi.fn(), removeCoupon: vi.fn(),
    hasUnavailableItems: false, removeUnavailableLines: vi.fn(),
  }),
}));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ enabled: false, isCompany: false, settings: {} }) }));
vi.mock('@/components/cart/UnavailableInMarket', () => ({ RemoveUnavailableHint: () => null }));
vi.mock('@/components/cart/UnavailableRemovedNotice', () => ({ UnavailableRemovedNotice: () => null, useCartAvailabilityCheck: () => {} }));
vi.mock('@/components/cart/InvalidPersonalizationHint', () => ({ InvalidPersonalizationHint: () => null, hasInvalidPersonalization: () => false }));
vi.mock('@/components/checkout/KustomSnippet', () => ({ KustomSnippet: () => <div data-testid="snippet" /> }));
vi.mock('@/components/checkout/OrderSummary', () => ({ OrderSummary: () => null }));
vi.mock('@/components/checkout/VatNumberField', () => ({ VatNumberField: () => null }));
vi.mock('@/lib/trackEvents', () => ({ rememberPurchaseSnapshot: vi.fn() }));

import { KustomCheckout } from './KustomCheckout';

beforeEach(() => {
  nav.search = '';
  calls.order = [];
});

describe('KustomCheckout terms acceptance (M190)', () => {
  it('reason=terms_not_accepted: its own message, the stored session is cleared before the hook starts', () => {
    nav.search = 'error=kustom_validation&reason=terms_not_accepted';
    const { rerender } = render(<KustomCheckout storeSlug="mollstrands" classicAvailable={false} />);
    expect(screen.getByText('checkout.kustomValidationReasons.termsNotAccepted')).toBeInTheDocument();
    expect(screen.queryByText('checkout.kustomValidationFailed')).toBeNull();
    expect(calls.order).toEqual(['clear:mollstrands', 'establish']);
    // Once per visit, not on every render.
    rerender(<KustomCheckout storeSlug="mollstrands" classicAvailable={false} />);
    expect(calls.order.filter((c) => c.startsWith('clear'))).toHaveLength(1);
    // Not a cart problem: no link back to the cart in the message.
    expect(screen.getByText('checkout.kustomValidationReasons.termsNotAccepted').querySelector('a')).toBeNull();
  });

  it.each(['', 'error=kustom_validation', 'error=kustom_validation&reason=out_of_stock', 'reason=terms_not_accepted'])(
    'the stored session is kept for "%s"',
    (search) => {
      nav.search = search;
      render(<KustomCheckout storeSlug="mollstrands" classicAvailable={false} />);
      expect(calls.order).toEqual(['establish']);
    },
  );

  it('no checkbox of our own next to the payment frame', () => {
    render(<KustomCheckout storeSlug="mollstrands" classicAvailable={false} />);
    expect(screen.getByTestId('snippet')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByTestId('checkout-terms')).toBeNull();
  });

  it('the message exists in the locale files', () => {
    expect(en.checkout.kustomValidationReasons.termsNotAccepted).toMatch(/purchase terms/);
  });
});
