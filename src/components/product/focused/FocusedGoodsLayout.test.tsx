import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import type { StorefrontApps } from '@/lib/storeApps';
import type { ProductData } from '@/components/product/ProductDetailClient';
import storeContext from '@/test/fixtures/products/namez-store-context.json';

// Goods look of the focused product page: the shared product state presented
// with the full gallery, the purchase column, delivery and an open
// description. The booking look has its own tests and DOM snapshot.

const addItem = vi.fn(() => Promise.resolve());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/products/card',
  useParams: () => ({ storeSlug: 'demo' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-intl', () => {
  const t = Object.assign(
    (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k),
    { rich: (k: string) => k, markup: (k: string) => k, raw: (k: string) => k, has: () => true },
  );
  return { useLocale: () => 'en', useTranslations: () => t };
});
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ addItem }) }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  resolveMediaUrl: (u: string) => u,
}));

import { ProductPageStateProvider } from '@/components/product/state/ProductPageState';
import { FocusedGoodsLayout } from './FocusedGoodsLayout';

const GOODS = normalizeCheckoutSettings({
  external_site_url: 'https://site.example/',
  external_focus: true,
  focus_product_layout: 'goods',
});

const image = (id: string) => ({ id, url: `/uploads/${id}.webp`, alt_text: `Picture ${id}` });

const base = {
  id: 'p1',
  base_price: 111,
  translations: [
    { locale: 'en', title: 'Test card', slug: 'card', short_description: '<p>Short text</p>', description: '<h3>Long text</h3>' },
    { locale: 'ar', title: 'بطاقة تجريبية', slug: 'card', short_description: '<p>نص قصير</p>', description: '<h3>نص طويل</h3>' },
  ],
  images: [image('a'), image('b'), image('c')],
  variants: [],
  custom_fields: [],
  shipping_profile: {
    name: 'Cards',
    zones: [
      {
        id: 'z1',
        name: 'INTERNAL zone',
        countries: ['SE'],
        base_cost: 0,
        per_item_cost: 0,
        estimated_days_min: 1,
        estimated_days_max: 2,
        methods: [{ id: 'm1', name: 'Standard', translations: { ar: 'شحن عادي' }, type: 'DELIVERY', base_cost: 22, estimated_days_min: 2, estimated_days_max: 4 }],
      },
    ],
  },
} as unknown as ProductData;

const with_ = (over: Record<string, unknown>) => ({ ...base, ...over }) as unknown as ProductData;

const APPS = storeContext.apps as unknown as StorefrontApps;

function tree(product: ProductData, locale = 'en', sellerPhone?: string, apps?: StorefrontApps) {
  return (
    <CheckoutSettingsProvider value={GOODS}>
      <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <StoreAppsProvider value={apps}>
          <ProductPageStateProvider product={product} locale={locale} primaryLocale="en" currency="EUR">
            <FocusedGoodsLayout storeSlug="demo" sellerPhone={sellerPhone} />
          </ProductPageStateProvider>
        </StoreAppsProvider>
      </div>
    </CheckoutSettingsProvider>
  );
}
const renderGoods = (...args: Parameters<typeof tree>) => render(tree(...args)).container;

const part = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`[data-focused-${name}]`)!;
/** The large picture: the gallery image without a thumbnail button around it. */
const mainImage = (container: HTMLElement) =>
  [...part(container, 'gallery').querySelectorAll('img')].find((img) => !img.closest('button'))!;
const buyButton = (container: HTMLElement) => within(part(container, 'buy')).getAllByRole('button').pop()!;
const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

// jsdom has no scrollIntoView (active thumbnail, first field with an error).
Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  addItem.mockClear();
});

describe('FocusedGoodsLayout', () => {
  it('phone order: gallery, title, price, form, delivery, information', () => {
    const c = renderGoods(base);
    const order = [part(c, 'gallery'), part(c, 'intro'), part(c, 'price'), part(c, 'form'), part(c, 'delivery'), part(c, 'more')];
    order.slice(1).forEach((el, i) => expect(before(order[i]!, el)).toBe(true));
    expect(within(part(c, 'intro')).getByRole('heading', { level: 1 })).toHaveTextContent('Test card');
    expect(part(c, 'price').textContent).toMatch(/111/);
  });

  it('one image: no thumbnails and no arrows', () => {
    const c = renderGoods(with_({ images: [image('a')] }));
    expect(part(c, 'gallery').querySelectorAll('img')).toHaveLength(1);
    expect(mainImage(c)).toHaveAttribute('alt', 'Picture a');
    expect(screen.queryByLabelText('product.nextImage')).toBeNull();
  });

  it('several images: a thumbnail and the arrows change the picture', () => {
    const c = renderGoods(base);
    expect(mainImage(c)).toHaveAttribute('alt', 'Picture a');
    fireEvent.click(screen.getByLabelText('product.viewImage:{"number":3}'));
    expect(mainImage(c)).toHaveAttribute('alt', 'Picture c');
    fireEvent.click(screen.getByLabelText('product.previousImage'));
    expect(mainImage(c)).toHaveAttribute('alt', 'Picture b');
  });

  it('the first picture is in the server HTML with high priority, never lazy', () => {
    const html = document.createElement('div');
    html.innerHTML = renderToString(tree(base));
    const lead = mainImage(html);
    expect(lead.getAttribute('src')).toContain('a.webp');
    expect(lead.getAttribute('fetchpriority')).toBe('high');
    expect(lead.getAttribute('loading')).not.toBe('lazy');
    // Only the lead picture: thumbnails must not compete with it.
    expect(html.querySelectorAll('img[fetchpriority="high"]')).toHaveLength(1);
  });

  it('video: the media gallery with the product videos', async () => {
    const video = { id: 'v', kind: 'file', url: '/uploads/v.mp4', poster_url: '/uploads/poster.webp', duration_s: 12, width: 1280, height: 720, position: 1, alt: 'Clip', created_at: '2026-12-01T00:00:00.000Z' };
    const c = renderGoods(with_({ videos: [video] }));
    // Three images and one video.
    expect(await screen.findByLabelText('product.viewImage:{"number":4}')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByLabelText('product.viewImage:{"number":2}'));
    });
    expect(part(c, 'gallery').querySelector('[data-gallery-video]')).not.toBeNull();
  });

  it('a product without pictures: no gallery frame, everything else stays', () => {
    const c = renderGoods(with_({ images: [] }));
    expect(part(c, 'gallery')).toBeNull();
    expect(part(c, 'form')).not.toBeNull();
    expect(part(c, 'more')).not.toBeNull();
  });

  it('picking a variant changes the picture and the price', () => {
    const c = renderGoods(
      with_({
        variants: [
          { id: 'v1', price: 111, stock: 5, options: { Finish: 'Matt' } },
          { id: 'v2', price: 222, stock: 5, options: { Finish: 'Gloss' }, images: [{ url: '/uploads/gloss.webp' }] },
        ],
      }),
    );
    // Nothing picked: the click points at the options and adds nothing.
    fireEvent.click(buyButton(c));
    expect(addItem).not.toHaveBeenCalled();
    expect(c.querySelector('[data-variant-hint]')).toHaveTextContent('product.selectOptions');
    fireEvent.click(screen.getByRole('button', { name: /Gloss/ }));
    expect(decodeURIComponent(mainImage(c).getAttribute('src')!)).toContain('/uploads/gloss.webp');
    expect(part(c, 'price').textContent).toMatch(/222/);
  });

  it('pack offers sit above the personalisation heading and set quantity and price', () => {
    const c = renderGoods(
      with_({
        custom_fields: [{ id: 'f1', name: 'f1', type: 'TEXT', is_required: true, sort_order: 0, translations: [{ locale: 'en', label: 'Name' }] }],
        bundles: [
          {
            id: 'b1',
            status: 'ACTIVE',
            translations: [{ locale: 'en', name: 'Packs' }],
            offers: [{ id: 'o3', quantity: 3, discount_type: 'PERCENTAGE', discount_value: 10, sort_order: 0, translations: [{ locale: 'en', title: 'Three cards' }] }],
          },
        ],
      }),
    );
    const offer = screen.getByRole('button', { name: /Three cards/ });
    const heading = within(part(c, 'form')).getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent('focused.personalise');
    expect(part(c, 'form')).toHaveAttribute('aria-labelledby', heading.id);
    expect(before(offer, heading)).toBe(true);
    fireEvent.click(offer);
    expect(offer).toHaveAttribute('aria-pressed', 'true');
    // 3 x 111 minus 10 %.
    expect(part(c, 'price').textContent).toMatch(/299[.,]70/);
  });

  it('a required field missing: the field and the buy area say so, nothing is added', () => {
    const c = renderGoods(
      with_({ custom_fields: [{ id: 'f1', name: 'f1', type: 'TEXT', is_required: true, sort_order: 0, translations: [{ locale: 'en', label: 'Name' }] }] }),
    );
    fireEvent.click(buyButton(c));
    expect(addItem).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-invalid', 'true');
    expect(within(part(c, 'buy')).getByRole('alert')).toBeInTheDocument();
  });

  it('personalization app: its form before and after the variants, a missing required field adds nothing', async () => {
    const field = (id: string, label: string, over: Record<string, unknown> = {}) => ({
      id, name: id, type: 'TEXT', is_required: true, sort_order: 0, parent_id: null, children: [], validation_rules: { max_length: 20 },
      translations: [{ locale: 'en', label }, { locale: 'ar', label: `${label} ar` }],
      ...over,
    });
    const c = renderGoods(
      with_({
        personalization: { enabled: true },
        custom_fields: [field('engraving', 'Engraving', { ui: { placement: 'before_variants' } }), field('account', 'Account', { sort_order: 1 })],
        variants: [
          { id: 'v1', price: 111, stock: 5, options: { Finish: 'Matt' } },
          { id: 'v2', price: 222, stock: 5, options: { Finish: 'Gloss' } },
        ],
        bundles: [
          {
            id: 'b1',
            status: 'ACTIVE',
            translations: [{ locale: 'en', name: 'Packs' }],
            offers: [{ id: 'o3', quantity: 3, discount_type: 'PERCENTAGE', discount_value: 10, sort_order: 0, translations: [{ locale: 'en', title: 'Three cards' }] }],
          },
        ],
      }),
      'en',
      undefined,
      APPS,
    );
    const heading = within(part(c, 'form')).getByRole('heading', { level: 2 });
    const option = screen.getByRole('button', { name: /Gloss/ });
    const engraving = screen.getByLabelText(/Engraving/);
    const account = screen.getByLabelText(/Account/);
    const order = [screen.getByRole('button', { name: /Three cards/ }), heading, engraving, option, account, part(c, 'buy')];
    order.slice(1).forEach((el, i) => expect(before(order[i]!, el)).toBe(true));
    // The class hooks FORM_CLASS relies on.
    expect(engraving.closest('[data-clarity-mask]')).not.toBeNull();
    expect(engraving).toHaveClass('w-full', 'border-gray-200');

    fireEvent.click(option);
    fireEvent.change(engraving, { target: { value: 'Sara' } });
    fireEvent.click(buyButton(c));
    expect(addItem).not.toHaveBeenCalled();
    expect(account).toHaveAttribute('aria-invalid', 'true');
    expect(engraving).not.toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(account, { target: { value: 'sara' } });
    await act(async () => {
      fireEvent.click(buyButton(c));
    });
    expect(addItem).toHaveBeenCalledTimes(1);
  });

  it('sold out: the button is disabled', () => {
    // The shared state marks a tracked simple product as sold out only when it has a per-order limit.
    const simple = renderGoods(with_({ max_per_order: 5, track_inventory: true, stock_quantity: 0 }));
    expect(buyButton(simple)).toBeDisabled();
    expect(buyButton(simple)).toHaveTextContent('product.outOfStock');
    const variants = renderGoods(with_({ variants: [{ id: 'v1', price: 111, stock: 0, options: { Finish: 'Matt' } }] }));
    expect(buyButton(variants)).toBeDisabled();
  });

  it('delivery: country names and the method, never the internal zone name', () => {
    const c = renderGoods(base);
    const delivery = part(c, 'delivery');
    expect(within(delivery).getByRole('heading', { level: 2 })).toHaveTextContent('product.shippingAndDelivery');
    expect(delivery).toHaveTextContent('Sweden');
    expect(delivery).toHaveTextContent('Standard');
    expect(delivery).not.toHaveTextContent('INTERNAL');
  });

  it('no delivery section for a product that does not ship, or without zones', () => {
    expect(part(renderGoods(with_({ requires_shipping: false })), 'delivery')).toBeNull();
    expect(part(renderGoods(with_({ shipping_profile: null })), 'delivery')).toBeNull();
    expect(part(renderGoods(with_({ shipping_profile: { name: 'x', zones: [] } })), 'delivery')).toBeNull();
  });

  it('the description starts open and stays closed once the buyer closes it', () => {
    const c = renderGoods(base);
    const more = part(c, 'more') as HTMLDetailsElement;
    expect(more.open).toBe(true);
    expect(more).toHaveTextContent('Long text');
    more.open = false;
    // Any state change re-renders the page.
    fireEvent.click(screen.getByLabelText('product.viewImage:{"number":2}'));
    expect((part(c, 'more') as HTMLDetailsElement).open).toBe(false);
  });

  it('the seller phone is a left-to-right call link; without one there is no line', () => {
    const c = renderGoods(base, 'en', '000 111');
    const link = within(part(c, 'phone')).getByRole('link');
    expect(link).toHaveAttribute('href', 'tel:000111');
    expect(link).toHaveAttribute('dir', 'ltr');
    expect(part(renderGoods(base), 'phone')).toBeNull();
  });

  it('Arabic: translated texts and country names, gallery strip left to right, no physical classes of its own', () => {
    const c = renderGoods(base, 'ar');
    expect(part(c, 'intro')).toHaveTextContent('بطاقة تجريبية');
    expect(part(c, 'delivery')).toHaveTextContent('شحن عادي');
    expect(part(c, 'delivery')).toHaveTextContent('السويد');
    // Arrows, swipe and counter work left to right, so the strip does too.
    expect(part(c, 'gallery')).toHaveAttribute('dir', 'ltr');
    expect(part(c, 'purchase').closest('[dir]')).toHaveAttribute('dir', 'rtl');
    const own = [part(c, 'gallery'), part(c, 'purchase'), part(c, 'price'), part(c, 'form'), ...part(c, 'intro').querySelectorAll('[class]'), ...part(c, 'more').querySelectorAll('[class]')];
    const physical = own
      .flatMap((el) => (el.getAttribute('class') ?? '').split(/\s+/))
      // `rtl:` classes are the corrections themselves.
      .filter((cls) => !cls.startsWith('rtl:') && /^(?:[a-z-]+:)*-?(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r|rounded-l|rounded-r)-/.test(cls));
    expect(physical).toEqual([]);
  });
});
