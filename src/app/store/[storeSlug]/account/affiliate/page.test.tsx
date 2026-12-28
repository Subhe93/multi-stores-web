import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { formatPrice } from '@/lib/format';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';

// Affiliate tab (plans/affiliate T11): code + link with copy buttons, three
// balances in the store currency, one log row per purchase (day, amount,
// status) and nothing about buyers or orders. The account layout shows the
// tab only for a customer the summary answers 200 for.

const { summary, commissions, push, replace } = vi.hoisted(() => ({
  summary: vi.fn(),
  commissions: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ storeSlug: 'demo' }),
  usePathname: () => '/sv/account/affiliate',
  useRouter: () => ({ push, replace }),
}));
vi.mock('next-intl', () => {
  const t = (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k);
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: 'session', loading: false, logout: vi.fn() }) }));
vi.mock('@/lib/affiliate/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/affiliate/api')>();
  return {
    ...actual,
    affiliateApi: {
      summary: (...a: unknown[]) => summary(...a),
      commissions: (...a: unknown[]) => commissions(...a),
    },
  };
});

import StoreAffiliatePage from './page';
import StoreAccountLayout from '../layout';

const SUMMARY = {
  code: 'ANNA',
  code_active: true,
  discount_kind: 'percentage',
  discount_value: '10',
  rate_bp: 1000,
  currency: 'SEK',
  totals: { pending: '120.00', available: '-15.50', paid: '300.00' },
};

const LOG = {
  items: [
    { id: 'c1', date: '2026-03-02', amount: '40.00', status: 'PENDING' },
    { id: 'c2', date: '2026-02-01', amount: '80.00', status: 'APPROVED' },
    { id: 'c3', date: '2026-01-05', amount: '300.00', status: 'PAID' },
  ],
  page: 1,
  limit: 20,
  total: 3,
};

const SEK = (n: number) => formatPrice(n, 'SEK', 'sv');

function wrap(node: ReactNode, opts: { app?: boolean; autoapply?: boolean } = {}) {
  const apps = opts.app === false ? {} : { affiliates: { enabled: true as const } };
  const checkout = opts.autoapply === false ? null : normalizeCheckoutSettings({ coupon_autoapply: true, coupon_param: ['coupon'] });
  return (
    <StoreAppsProvider value={apps}>
      <CheckoutSettingsProvider value={checkout}>{node}</CheckoutSettingsProvider>
    </StoreAppsProvider>
  );
}

const notFound = () => Object.assign(new Error('x'), { status: 404, code: 'AFFILIATE_NOT_FOUND' });

beforeEach(() => {
  summary.mockReset();
  commissions.mockReset();
  summary.mockResolvedValue(SUMMARY);
  commissions.mockResolvedValue(LOG);
});

describe('affiliate page', () => {
  it('code, link, rate, three balances and the log rows', async () => {
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByTestId('affiliate-code')).toHaveTextContent('ANNA');
    expect(summary).toHaveBeenCalledWith('demo', 'session');
    // Store root of the current path (locale prefix kept) + ?coupon=CODE.
    expect(screen.getByTestId('affiliate-link').textContent).toBe(`${window.location.origin}/sv?coupon=ANNA`);
    expect(screen.getByTestId('affiliate-discount').textContent).toBe('buyerDiscountPercent:{"percent":"10"}');
    expect(screen.getByTestId('affiliate-rate').textContent).toBe('commissionRate:{"rate":"10"}');
    expect(screen.getByTestId('affiliate-total-pending').textContent).toContain(SEK(120));
    expect(screen.getByTestId('affiliate-total-available').textContent).toContain(SEK(-15.5));
    expect(screen.getByTestId('affiliate-total-paid').textContent).toContain(SEK(300));

    const table = await screen.findByTestId('affiliate-log');
    const rows = table.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain(SEK(40));
    expect(rows[0]!.textContent).toContain('status.PENDING');
    expect(rows[1]!.textContent).toContain('status.APPROVED');
    expect(rows[2]!.textContent).toContain('status.PAID');
    // Three columns only: date, amount, status.
    expect(table.querySelectorAll('thead th')).toHaveLength(3);
    expect(commissions).toHaveBeenCalledWith('demo', 1, 'session');
    expect(screen.queryByText('Prev')).toBeNull();
  });

  it('copy buttons write the code and the link to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(wrap(<StoreAffiliatePage />));
    fireEvent.click(await screen.findByTestId('affiliate-code-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ANNA'));
    expect(await screen.findByText('copied')).toBeTruthy();
    fireEvent.click(screen.getByTestId('affiliate-link-copy'));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/sv?coupon=ANNA`));
  });

  it('auto-apply off: the code only, no link', async () => {
    render(wrap(<StoreAffiliatePage />, { autoapply: false }));
    expect(await screen.findByTestId('affiliate-code')).toBeTruthy();
    expect(screen.queryByTestId('affiliate-link')).toBeNull();
  });

  it('ended code: notice, no link, balances still shown', async () => {
    summary.mockResolvedValue({ ...SUMMARY, code_active: false });
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByTestId('affiliate-inactive')).toBeTruthy();
    expect(screen.queryByTestId('affiliate-link')).toBeNull();
    expect(screen.getByTestId('affiliate-total-paid')).toBeTruthy();
  });

  it('zero buyer discount: no discount line', async () => {
    summary.mockResolvedValue({ ...SUMMARY, discount_value: '0' });
    render(wrap(<StoreAffiliatePage />));
    await screen.findByTestId('affiliate-code');
    expect(screen.queryByTestId('affiliate-discount')).toBeNull();
  });

  it('no link in this store: clean empty state, no log request', async () => {
    summary.mockRejectedValue(notFound());
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByTestId('affiliate-none')).toHaveTextContent('notAffiliate');
    expect(commissions).not.toHaveBeenCalled();
  });

  it('app off: no request at all', async () => {
    render(wrap(<StoreAffiliatePage />, { app: false }));
    expect(await screen.findByTestId('affiliate-none')).toBeTruthy();
    expect(summary).not.toHaveBeenCalled();
  });

  it('server error: retry button asks again', async () => {
    summary.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }));
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByTestId('affiliate-error')).toBeTruthy();
    fireEvent.click(screen.getByText('retry'));
    expect(await screen.findByTestId('affiliate-code')).toBeTruthy();
  });

  it('pages the log 20 at a time', async () => {
    commissions.mockResolvedValue({ ...LOG, total: 45 });
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByText('pageOf:{"page":1,"pages":3}')).toBeTruthy();
    fireEvent.click(screen.getByText('next'));
    await waitFor(() => expect(commissions).toHaveBeenLastCalledWith('demo', 2, 'session'));
  });

  it('empty log', async () => {
    commissions.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });
    render(wrap(<StoreAffiliatePage />));
    expect(await screen.findByTestId('affiliate-log-empty')).toHaveTextContent('emptyHistory');
  });
});

describe('account layout: affiliate tab', () => {
  const tab = () => screen.queryByText('affiliate.nav');

  it('shown when the app is on and the summary answers 200', async () => {
    render(wrap(<StoreAccountLayout><p>child</p></StoreAccountLayout>));
    await waitFor(() => expect(tab()).toBeTruthy());
    expect(tab()!.closest('a')!.getAttribute('href')).toBe('/sv/account/affiliate');
  });

  it('hidden for a customer without a link', async () => {
    summary.mockRejectedValue(notFound());
    render(wrap(<StoreAccountLayout><p>child</p></StoreAccountLayout>));
    await screen.findByText('child');
    await waitFor(() => expect(summary).toHaveBeenCalled());
    expect(tab()).toBeNull();
  });

  it('app off: hidden, no request', async () => {
    render(wrap(<StoreAccountLayout><p>child</p></StoreAccountLayout>, { app: false }));
    await screen.findByText('child');
    expect(summary).not.toHaveBeenCalled();
    expect(tab()).toBeNull();
  });
});
