import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import type { StorefrontApps } from '@/lib/storeApps';
import type { ProductData } from '@/components/product/ProductDetailClient';
import type { MotionProp } from '@/themes/creative/recipes';
import storeContext from '@/test/fixtures/products/namez-store-context.json';
import beforeVariants from '@/test/fixtures/products/before-variants-fields-cards.json';
import multiPieceCards from '@/test/fixtures/products/multi-piece-cards-compare-at.json';

// The booking look of the focused product page, frozen before the goods look
// was added: a store without `focus_product_layout` must keep exactly this
// DOM. A change here is a regression for the booking stores, so do not update
// these snapshots for goods work.

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/products/testlektion',
  useParams: () => ({ storeSlug: 'demo' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-intl', () => {
  const t = Object.assign(
    (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k),
    { rich: (k: string) => k, markup: (k: string) => k, raw: (k: string) => k, has: () => true },
  );
  return { useLocale: () => 'sv', useTranslations: () => t };
});
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ addItem: vi.fn(() => Promise.resolve()) }) }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/lib/storeMedia', () => ({
  // `sizes` stays visible: it decides which image file the buyer downloads.
  responsiveImgProps: (src: string, sizes?: string) => ({ src, sizes }),
  isSvgSrc: (src: string) => src.endsWith('.svg'),
  optimizedImageUrl: (src: string) => src,
}));

import { ProductPageStateProvider } from '@/components/product/state/ProductPageState';
import { FocusedProductLayout } from './FocusedProductLayout';

const FOCUSED = normalizeCheckoutSettings({ external_site_url: 'https://mollstrands.example/', external_focus: true });
const APPS = storeContext.apps as unknown as StorefrontApps;

const field = (id: string, label: string, type = 'TEXT', required = true) => ({
  id,
  name: id,
  type,
  is_required: required,
  sort_order: 0,
  translations: [{ locale: 'sv', label }],
});

const plain = {
  id: 'p1',
  base_price: 499,
  max_per_order: 1,
  translations: [
    { locale: 'sv', title: 'Testlektion 60 min', slug: 'testlektion-60-min', short_description: '<p>Kort text</p>', description: '<h2>Lång text</h2>' },
  ],
  images: [
    { id: 'i1', url: '/uploads/bil.webp', alt_text: 'Bil' },
    { id: 'i2', url: '/uploads/bil-2.webp', alt_text: 'Bil 2' },
  ],
  variants: [],
  custom_fields: [],
  primary_collection_path: [{ id: 'c1', slug: 'b-korkort', path: ['b-korkort'], translations: [{ locale: 'sv', name: 'B-körkort' }] }],
} as unknown as ProductData;

const withFields = {
  ...plain,
  custom_fields: [field('f1', 'Förnamn'), field('f2', 'Efternamn'), field('f3', 'Meddelande', 'TEXTAREA', false)],
  attributes: [{ id: 'a1', value: '60 min', template: { name: 'Längd', type: 'TEXT', translations: [{ locale: 'sv', label: 'Längd' }] } }],
  faqs: [{ id: 'q1', sort_order: 0, translations: [{ locale: 'sv', question: 'Fråga?', answer: '<p>Svar</p>' }] }],
} as unknown as ProductData;

const withVariants = {
  ...plain,
  max_per_order: null,
  variants: [
    { id: 'v1', price: 499, stock: 5, options: { Växellåda: 'Manuell' } },
    { id: 'v2', price: 549, stock: 5, options: { Växellåda: 'Automat' }, images: [{ url: '/uploads/automat.webp' }] },
  ],
} as unknown as ProductData;

const withBundles = {
  ...plain,
  max_per_order: null,
  promotions: [{ id: 'pr1', type: 'PERCENTAGE', value: 10, translations: [{ locale: 'sv', title: 'Kampanj' }] }],
  bundles: [
    {
      id: 'b1',
      status: 'ACTIVE',
      translations: [{ locale: 'sv', name: 'Paket' }],
      offers: [{ id: 'o3', quantity: 3, discount_type: 'PERCENTAGE', discount_value: 10, sort_order: 0, translations: [{ locale: 'sv', title: 'Köp 3' }] }],
    },
  ],
} as unknown as ProductData;

interface Options {
  sellerPhone?: string | null;
  motion?: MotionProp;
  apps?: StorefrontApps;
}

function renderBooking(product: ProductData, { apps, ...props }: Options = {}) {
  return render(
    <CheckoutSettingsProvider value={FOCUSED}>
      <StoreAppsProvider value={apps}>
        <ProductPageStateProvider product={product} locale="sv" primaryLocale="sv" currency="SEK">
          <FocusedProductLayout storeSlug="demo" {...props} />
        </ProductPageStateProvider>
      </StoreAppsProvider>
    </CheckoutSettingsProvider>,
  ).container;
}

// `useId` counts over the whole file: number the ids per snapshot instead, so
// one test alone gives the same output as the full run.
function dom(container: HTMLElement): HTMLElement {
  const copy = container.cloneNode(true) as HTMLElement;
  const ids = new Map<string, string>();
  copy.innerHTML = copy.innerHTML.replace(/_r_[0-9a-z]+_/g, (id) => {
    if (!ids.has(id)) ids.set(id, `_id${ids.size + 1}_`);
    return ids.get(id)!;
  });
  return copy;
}

const buyButton = (container: HTMLElement) =>
  within(container.querySelector('[data-focused-buy]') as HTMLElement).getAllByRole('button').pop()!;

// jsdom has no scrollIntoView (the state scrolls to the first field with an error).
Element.prototype.scrollIntoView = vi.fn();

describe('FocusedProductLayout booking look (DOM snapshot)', () => {
  it('plain product', () => {
    expect(dom(renderBooking(plain))).toMatchSnapshot();
  });

  it('no image, no texts', () => {
    const bare = { ...plain, images: [], primary_collection_path: [], translations: [{ locale: 'sv', title: 'T', slug: 't' }] } as unknown as ProductData;
    expect(dom(renderBooking(bare))).toMatchSnapshot();
  });

  it('fields, seller phone, specifications and FAQ', () => {
    expect(dom(renderBooking(withFields, { sellerPhone: '042-10 61 11' }))).toMatchSnapshot();
  });

  it('required fields missing after a click', () => {
    const container = renderBooking(withFields);
    fireEvent.click(buyButton(container));
    expect(screen.getByLabelText(/Förnamn/)).toHaveAttribute('aria-invalid', 'true');
    expect(dom(container)).toMatchSnapshot();
  });

  it('customer upload', () => {
    expect(dom(renderBooking({ ...plain, allow_customer_upload: true } as ProductData))).toMatchSnapshot();
  });

  it('variants, nothing picked', () => {
    expect(dom(renderBooking(withVariants))).toMatchSnapshot();
  });

  it('variants, options missing after a click', () => {
    const container = renderBooking(withVariants);
    fireEvent.click(buyButton(container));
    expect(container.querySelector('[data-variant-hint]')).not.toBeNull();
    expect(dom(container)).toMatchSnapshot();
  });

  it('variants, one with its own image picked', () => {
    const container = renderBooking(withVariants);
    fireEvent.click(screen.getByRole('button', { name: /Automat/ }));
    expect(container.querySelector('[data-focused-summary]')!.textContent).toMatch(/549/);
    expect(dom(container)).toMatchSnapshot();
  });

  it('bundles and a promotion', () => {
    expect(dom(renderBooking(withBundles))).toMatchSnapshot();
  });

  it('sold out', () => {
    const container = renderBooking({ ...plain, track_inventory: true, stock_quantity: 0 } as ProductData);
    expect(buyButton(container)).toBeDisabled();
    expect(dom(container)).toMatchSnapshot();
  });

  it('store motion style on', () => {
    expect(dom(renderBooking(withVariants, { motion: 'intro' }))).toMatchSnapshot();
  });

  it('personalization app: fields before the variants', () => {
    const container = renderBooking(beforeVariants as unknown as ProductData, { apps: APPS });
    expect(container.querySelector('#focused-details-heading')).not.toBeNull();
    expect(dom(container)).toMatchSnapshot();
  });

  it('personalization app: several pieces', () => {
    expect(dom(renderBooking(multiPieceCards as unknown as ProductData, { apps: APPS }))).toMatchSnapshot();
  });
});
