import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// M190: the order-first Kustom page. The store requires the terms
// acceptance and the order has none (placed before the checkbox was turned
// on): the session endpoint refuses it and the shopper is sent to the cart.

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/checkout/kustom',
  useParams: () => ({ storeSlug: 'mollstrands' }),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams('orderId=o1'),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next-intl', () => {
  const t = Object.assign((key: string) => key, { rich: (key: string) => key, has: () => true });
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/components/cart/FlowMotion', () => ({ useFlowMotion: () => 'none', enter: () => ({}) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: 'jwt', loading: false }) }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/components/checkout/KustomSnippet', () => ({ KustomSnippet: () => <div data-testid="snippet" /> }));
vi.mock('@/components/tracking/clarity', () => ({ navigateRespectingClarity: vi.fn() }));

const apiMock = vi.hoisted(() => ({ getStore: vi.fn(), api: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: apiMock.api, storefront: { getStore: apiMock.getStore } }));

import KustomCheckoutPage from './page';

beforeEach(() => {
  nav.replace.mockClear();
  apiMock.getStore.mockReset().mockResolvedValue({ id: 's1', kustom_enabled: true });
  apiMock.api.mockReset();
});

describe('/checkout/kustom terms acceptance (M190)', () => {
  it('CHECKOUT_TERMS_NOT_ACCEPTED: friendly message, link back to the cart, no frame', async () => {
    apiMock.api.mockRejectedValue(Object.assign(new Error('You must accept the purchase terms to place this order.'), {
      status: 400, code: 'CHECKOUT_TERMS_NOT_ACCEPTED',
    }));
    render(<KustomCheckoutPage />);
    expect(await screen.findByText('checkout.termsOrderNotAccepted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'checkout.returnToCart' })).toHaveAttribute('href', '/cart');
    expect(screen.queryByRole('link', { name: 'checkout.backToCheckout' })).toBeNull();
    expect(screen.queryByTestId('snippet')).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('regression: any other refusal keeps the "back to checkout" link', async () => {
    apiMock.api.mockRejectedValue(Object.assign(new Error('Order not found'), { status: 404, code: 'ORDER_NOT_FOUND' }));
    render(<KustomCheckoutPage />);
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'checkout.backToCheckout' })).toHaveAttribute('href', '/checkout');
    expect(screen.queryByRole('link', { name: 'checkout.returnToCart' })).toBeNull();
  });
});
