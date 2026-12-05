import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatPrice } from '@/lib/format';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { EARLY_SHIPPING_RETRY_MS, EARLY_SHIPPING_VERDICT_WAIT_MS, resetEarlyShippingCache } from '@/hooks/useEarlyShipping';
import { resetSavedCountryCache } from '@/hooks/useCartQuote';
import { EarlyShippingLine } from './EarlyShippingLine';
import type { EarlyShippingScenario } from '@/lib/earlyShipping';
import { couponPreviewKey, notePreviewShipping, resetPreviewShipping } from '@/lib/couponPreview';

// M177 step 2: the "+ shipping" / "Free shipping" line. The amount comes
// from POST /shipping/early-cost (mocked here: 69 below 399, free from 399).

const h = vi.hoisted(() => ({
  cart: {} as Record<string, unknown>,
  market: null as unknown,
  preferredCountry: null as string | null,
  isCompany: false,
  tax: null as unknown,
  primaryLocale: 'sv' as string | undefined,
}));

vi.mock('next-intl', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${Object.values(params).join(',')})` : key;
  return { useTranslations: () => t, useLocale: () => 'sv' };
});
const api = vi.fn();
vi.mock('@/lib/api', () => ({ api: (...args: unknown[]) => api(...args) }));
vi.mock('@/hooks/useCart', () => ({ useCart: () => h.cart }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ token: null }), readStoredAccessToken: () => null }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => h.market, usePreferredCountry: () => h.preferredCountry }));
vi.mock('@/hooks/useStoreTax', () => ({ useStoreTax: () => h.tax }));
vi.mock('@/hooks/useStorePrimaryLocale', () => ({ useStorePrimaryLocale: () => h.primaryLocale }));
vi.mock('@/hooks/useBuyerType', () => ({ useBuyerType: () => ({ isCompany: h.isCompany, settings: {} }) }));

const ON = normalizeCheckoutSettings({ show_shipping_early: true });
const SEK = (n: number) => formatPrice(n, 'SEK', 'sv');
const earlyCalls = () => api.mock.calls.filter((c) => c[0] === '/shipping/early-cost');
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);
const lines = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-early-shipping]')).map((el) => el.textContent);

function priceByThreshold() {
  api.mockImplementation((_endpoint: string, opts: { body: string }) => {
    const body = JSON.parse(opts.body) as { scenarios: { subtotal: number }[] };
    return Promise.resolve({ costs: body.scenarios.map((s) => (s.subtotal >= 399 ? 0 : 69)) });
  });
}

function Line({ scenario, variant = 'buy', fallback }: { scenario: EarlyShippingScenario | null; variant?: 'buy' | 'card-grid' | 'card-list'; fallback?: React.ReactNode }) {
  return (
    <EarlyShippingLine productId="p1" scenario={scenario} needsShipping currency="SEK" locale="sv" variant={variant} fallback={fallback} />
  );
}

function Page({ quantity = 1 }: { quantity?: number }) {
  return (
    <CheckoutSettingsProvider value={ON}>
      <Line variant="card-grid" scenario={{ itemCount: quantity, subtotal: 199 * quantity }} />
      <Line variant="card-grid" scenario={{ itemCount: quantity, subtotal: 349 * quantity }} />
      <Line variant="card-list" scenario={{ itemCount: quantity, subtotal: 449 * quantity }} fallback={<i data-fallback="" />} />
      <Line scenario={{ itemCount: quantity, subtotal: 199 * quantity }} />
    </CheckoutSettingsProvider>
  );
}

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 80)); });

describe('EarlyShippingLine', () => {
  beforeEach(() => {
    api.mockReset();
    resetEarlyShippingCache();
    resetSavedCountryCache();
    resetPreviewShipping();
    h.cart = { storeId: 's1', marketKey: 'se', marketPreview: false, coupon: null, currency: 'SEK', items: [], loading: false };
    h.market = { key: 'se', countries: ['SE'], currency: 'SEK' };
    h.preferredCountry = null;
    h.isCompany = false;
    h.primaryLocale = 'sv';
    h.tax = { pricing_mode: 'INCLUSIVE', registrant: 'STORE', country: 'SE' };
  });
  afterEach(() => cleanup());

  it('shows the paid amount and "free", from one batched request for three cards and the buy line', async () => {
    priceByThreshold();
    const { container } = render(<Page />);
    // Nothing (and the fallback) until the answer lands.
    expect(lines(container)).toEqual([]);
    expect(container.querySelector('[data-fallback]')).not.toBeNull();
    await waitFor(() => expect(lines(container)).toHaveLength(4));
    expect(lines(container)).toEqual([
      `earlyShippingCost(${SEK(69)})`,
      `earlyShippingCost(${SEK(69)})`,
      'earlyShippingFree',
      `earlyShippingCost(${SEK(69)})`,
    ]);
    expect(container.querySelectorAll('[data-early-shipping][data-free]')).toHaveLength(1);
    expect(container.querySelector('[data-fallback]')).toBeNull();
    expect(container.querySelector('p[data-early-shipping]')).not.toBeNull();

    // One POST; the buy line shares the first card's scenario.
    expect(earlyCalls()).toHaveLength(1);
    expect((earlyCalls()[0]![1] as { method: string }).method).toBe('POST');
    expect(bodyOf(earlyCalls()[0]!)).toEqual({
      store_id: 's1',
      market_key: 'se',
      product_id: 'p1',
      country_code: 'SE',
      scenarios: [
        { item_count: 1, subtotal: 199 },
        { item_count: 1, subtotal: 349 },
        { item_count: 1, subtotal: 449 },
      ],
    });
  });

  it('asks again for a new quantity and answers a known one from the cache', async () => {
    priceByThreshold();
    const { container, rerender } = render(<Page />);
    await waitFor(() => expect(lines(container)).toHaveLength(4));
    rerender(<Page quantity={2} />);
    // 398 stays paid, 698 and 898 are free.
    await waitFor(() => expect(container.querySelectorAll('[data-free]')).toHaveLength(2));
    expect(earlyCalls()).toHaveLength(2);
    expect(bodyOf(earlyCalls()[1]!).scenarios).toEqual([
      { item_count: 2, subtotal: 398 },
      { item_count: 2, subtotal: 698 },
      { item_count: 2, subtotal: 898 },
    ]);
    rerender(<Page />);
    expect(container.querySelectorAll('[data-free]')).toHaveLength(1);
    await settle();
    expect(earlyCalls()).toHaveLength(2);
  });

  it('a null answer, a failed request and a null scenario render the fallback only', async () => {
    api.mockResolvedValueOnce({ costs: [null] });
    const first = render(
      <CheckoutSettingsProvider value={ON}>
        <Line scenario={{ itemCount: 1, subtotal: 199 }} fallback={<i data-fallback="" />} />
      </CheckoutSettingsProvider>,
    );
    await settle();
    expect(lines(first.container)).toEqual([]);
    expect(first.container.querySelector('[data-fallback]')).not.toBeNull();
    cleanup();

    resetEarlyShippingCache();
    api.mockRejectedValueOnce(new Error('boom'));
    const second = render(
      <CheckoutSettingsProvider value={ON}>
        <Line scenario={{ itemCount: 1, subtotal: 199 }} fallback={<i data-fallback="" />} />
        <Line scenario={null} />
      </CheckoutSettingsProvider>,
    );
    await settle();
    expect(lines(second.container)).toEqual([]);
    expect(second.container.innerHTML).toBe('<i data-fallback=""></i>');
    // No retry storm: a re-render right after the failure asks nothing.
    second.rerender(
      <CheckoutSettingsProvider value={ON}>
        <Line scenario={{ itemCount: 1, subtotal: 199 }} />
      </CheckoutSettingsProvider>,
    );
    await settle();
    expect(earlyCalls()).toHaveLength(2);
  });

  it('a failed request is not kept as an answer: the next mount after the delay asks again', async () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      api.mockRejectedValueOnce(new Error('429'));
      const tree = (
        <CheckoutSettingsProvider value={ON}>
          <Line scenario={{ itemCount: 1, subtotal: 199 }} />
        </CheckoutSettingsProvider>
      );
      const first = render(tree);
      await settle();
      expect(lines(first.container)).toEqual([]);
      expect(earlyCalls()).toHaveLength(1);
      cleanup();

      // Back on the product (client navigation) within the delay: nothing sent.
      const soon = render(tree);
      await settle();
      expect(earlyCalls()).toHaveLength(1);
      expect(lines(soon.container)).toEqual([]);
      cleanup();

      // After the delay the same product asks again and shows the figure.
      now.mockReturnValue(1_000_000 + EARLY_SHIPPING_RETRY_MS);
      priceByThreshold();
      const later = render(tree);
      await waitFor(() => expect(lines(later.container)).toEqual([`earlyShippingCost(${SEK(69)})`]));
      expect(earlyCalls()).toHaveLength(2);
    } finally {
      now.mockRestore();
    }
  });

  const gated: [string, () => void][] = [
    ['exclusive pricing', () => { h.tax = { pricing_mode: 'EXCLUSIVE', registrant: 'STORE', country: 'SE' }; }],
    ['no tax config', () => { h.tax = null; }],
    ['company view', () => { h.isCompany = true; }],
    ['free-shipping coupon', () => { h.cart = { ...h.cart, coupon: { code: 'FREE', freeShipping: true } }; }],
    ['another preferred country', () => { h.preferredCountry = 'NO'; }],
    ['no default country', () => { h.market = null; h.cart = { ...h.cart, currency: 'XXX' }; h.primaryLocale = undefined; }],
    ['no store id', () => { h.cart = { ...h.cart, storeId: undefined }; }],
    // Checkout prices the whole cart (units, subtotal, other profiles).
    ['the cart already holds a line', () => { h.cart = { ...h.cart, items: [{ id: 'l1', productId: 'p9', price: 150, quantity: 1 }] }; }],
    ['the cart is still loading', () => { h.cart = { ...h.cart, loading: true }; }],
  ];
  for (const [name, arrange] of gated) {
    it(`sends no request and shows nothing: ${name}`, async () => {
      priceByThreshold();
      arrange();
      const { container } = render(<Page />);
      await settle();
      expect(earlyCalls()).toHaveLength(0);
      expect(lines(container)).toEqual([]);
    });
  }

  // M182: a campaign-link code waits as pending while the cart is empty.
  describe('pending link code', () => {
    const KEY = couponPreviewKey('s1', 'se', 'FRAKT', 'p1');
    beforeEach(() => { h.cart = { ...h.cart, pendingCouponCode: 'FRAKT' }; });

    const previewCalls = () => api.mock.calls.filter((c) => c[0] === '/promotions/coupon-preview');
    const PREVIEW = {
      code: 'FRAKT', discount_kind: null, percent: null, amount: null, free_shipping: false, applies: true,
      min_amount: null, min_quantity: null, min_met: null, discount_amount: null, below_cost: false,
    };
    // Early cost by threshold; the coupon preview answers `preview()`.
    function withPreview(preview: () => Promise<unknown>) {
      api.mockImplementation((endpoint: string, opts: { body: string }) => {
        if (endpoint === '/promotions/coupon-preview') return preview();
        const body = JSON.parse(opts.body) as { scenarios: { subtotal: number }[] };
        return Promise.resolve({ costs: body.scenarios.map((s) => (s.subtotal >= 399 ? 0 : 69)) });
      });
    }
    const waitOut = () => act(async () => { await new Promise((r) => setTimeout(r, EARLY_SHIPPING_VERDICT_WAIT_MS + 150)); });

    it('shows no paid figure and sends nothing while the code is not previewed yet', async () => {
      priceByThreshold();
      const { container } = render(<Page />);
      await settle();
      expect(earlyCalls()).toHaveLength(0);
      expect(previewCalls()).toHaveLength(0);
      expect(lines(container)).toEqual([]);
    });

    // No coupon banner on the page (layout without it, or switched off).
    it('without a banner: asks the preview once itself and shows the figure for a discount code', async () => {
      withPreview(() => Promise.resolve(PREVIEW));
      const { container } = render(<Page />);
      await waitOut();
      await waitFor(() => expect(lines(container)).toHaveLength(4));
      expect(lines(container)[0]).toBe(`earlyShippingCost(${SEK(69)})`);
      // One request for the four lines of the product, no cart figures.
      expect(previewCalls()).toHaveLength(1);
      expect(bodyOf(previewCalls()[0])).toEqual({ coupon_code: 'FRAKT', store_id: 's1', product_id: 'p1', market: 'se' });
    });

    it('without a banner: stays hidden when the code makes shipping free', async () => {
      withPreview(() => Promise.resolve({ ...PREVIEW, free_shipping: true }));
      const { container } = render(<Page />);
      await waitOut();
      await settle();
      expect(previewCalls()).toHaveLength(1);
      expect(earlyCalls()).toHaveLength(0);
      expect(lines(container)).toEqual([]);
    });

    it('without a banner: an unusable code does not hide the figure', async () => {
      withPreview(() => Promise.reject(Object.assign(new Error('bad'), { code: 'PROMOTION_COUPON_INVALID', status: 400 })));
      const { container } = render(<Page />);
      await waitOut();
      await waitFor(() => expect(lines(container)).toHaveLength(4));
    });

    it('without a banner: a failed preview shows nothing and is not repeated at once', async () => {
      withPreview(() => Promise.reject(Object.assign(new Error('busy'), { status: 429 })));
      const first = render(<Page />);
      await waitOut();
      await settle();
      expect(lines(first.container)).toEqual([]);
      first.unmount();
      const second = render(<Page />);
      await waitOut();
      expect(previewCalls()).toHaveLength(1);
      expect(earlyCalls()).toHaveLength(0);
      expect(lines(second.container)).toEqual([]);
    });

    it('a banner that answers in time spares the own request', async () => {
      withPreview(() => Promise.resolve(PREVIEW));
      const { container } = render(<Page />);
      act(() => notePreviewShipping(KEY, 'paid'));
      await waitOut();
      expect(previewCalls()).toHaveLength(0);
      expect(lines(container)).toHaveLength(4);
    });

    it('stays hidden once the preview says the code makes shipping free', async () => {
      priceByThreshold();
      const { container } = render(<Page />);
      act(() => notePreviewShipping(KEY, 'free'));
      await settle();
      expect(earlyCalls()).toHaveLength(0);
      expect(lines(container)).toEqual([]);
    });

    it('shows the figure once the preview says the code does not touch shipping', async () => {
      priceByThreshold();
      const { container } = render(<Page />);
      await settle();
      expect(lines(container)).toEqual([]);
      act(() => notePreviewShipping(KEY, 'paid'));
      await waitFor(() => expect(lines(container)).toHaveLength(4));
      expect(lines(container)[0]).toBe(`earlyShippingCost(${SEK(69)})`);
    });

    it('a verdict for another code or product does not unlock the figure', async () => {
      priceByThreshold();
      const { container } = render(<Page />);
      act(() => {
        notePreviewShipping(couponPreviewKey('s1', 'se', 'OTHER', 'p1'), 'paid');
        notePreviewShipping(couponPreviewKey('s1', 'se', 'FRAKT', 'p2'), 'paid');
      });
      await settle();
      expect(earlyCalls()).toHaveLength(0);
      expect(lines(container)).toEqual([]);
    });
  });

  it('the switch off (hook-level guard) sends nothing either', async () => {
    priceByThreshold();
    const { container } = render(<Line scenario={{ itemCount: 1, subtotal: 199 }} />);
    await settle();
    expect(earlyCalls()).toHaveLength(0);
    expect(container.innerHTML).toBe('');
  });
});
