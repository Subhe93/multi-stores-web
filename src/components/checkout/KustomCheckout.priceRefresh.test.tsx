import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stale guest prices: the Kustom checkout shows the same "prices were
// updated" notice as the cart and the classic checkout when the load probe
// replaced stored line prices. The real notice component is rendered; the
// cart hook is a stand-in. All numbers are invented.

const nav = vi.hoisted(() => ({ search: '' }));
const calls = vi.hoisted(() => ({ order: [] as string[] }));
const cart = vi.hoisted(() => ({ pricesRefreshed: false, dismiss: (() => undefined) as () => void }));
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
    pricesRefreshed: cart.pricesRefreshed, dismissPricesRefreshed: cart.dismiss,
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
  cart.pricesRefreshed = false;
  cart.dismiss = () => undefined;
});

describe('KustomCheckout: refreshed guest prices notice', () => {
  it('shows the notice when the probe refreshed prices, and its button dismisses it', () => {
    cart.pricesRefreshed = true;
    const dismiss = vi.fn();
    cart.dismiss = dismiss;
    render(<KustomCheckout storeSlug="teststore" classicAvailable={false} />);
    const notice = screen.getByText('cart.pricesRefreshed');
    expect(notice).toBeInTheDocument();
    fireEvent.click(notice.closest('[role="status"]')!.querySelector('button')!);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when no price was refreshed', () => {
    render(<KustomCheckout storeSlug="teststore" classicAvailable={false} />);
    expect(screen.queryByText('cart.pricesRefreshed')).toBeNull();
  });
});
