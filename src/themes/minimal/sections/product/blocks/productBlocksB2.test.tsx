import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { ProductData } from '@/components/product/ProductDetailClient';
import type { ProductContext, SectionRenderProps } from '../../../../types';

// B2 product blocks (product template layout, wave 2): every block reads the
// shared product page state, so they are rendered inside a real
// ProductPageStateProvider with a product fixture. The personalization app,
// its forms and the designer session are stubbed (they have their own tests).

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/en/products/mug',
  useParams: () => ({ storeSlug: 'demo' }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (k: string, vals?: Record<string, unknown>) => (vals ? `${k} ${JSON.stringify(vals)}` : k),
}));
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ addItem: vi.fn(() => Promise.resolve()) }) }));

const app = {
  advanced: null as unknown,
  legacyFields: [] as unknown[],
};
vi.mock('@/components/product/personalization/usePersonalizationApp', () => ({
  usePersonalizationApp: () => ({
    appOn: false,
    appSettings: { validation_summary: false },
    market: null,
    storeSlug: 'demo',
    fields: {
      fields: app.legacyFields,
      values: {},
      onChange: () => undefined,
      validateAll: () => ({ ok: true }),
      buildPayload: () => ({ fields: {}, display: [] }),
      applyServerError: () => null,
      errors: {},
      showAllErrors: false,
      fillable: undefined,
      onFill: undefined,
    },
    advanced: app.advanced,
    cardsConfig: undefined,
    priceDelta: 0,
    deltaInCart: false,
  }),
}));
let pieceKeys: string[] = [];
vi.mock('@/components/product/personalization/model', () => ({
  pieceOneRepeater: (defs: unknown) => (pieceKeys.length ? { id: 'rep', defs } : null),
  pieceOneOptionKeys: () => pieceKeys,
  visibleFieldsAt: () => ['f1'],
}));
vi.mock('@/components/product/personalization/PersonalizationForm', () => ({
  PersonalizationForm: ({ placement, pieceOne, anchor }: { placement: string; pieceOne?: ReactNode; anchor?: boolean }) => (
    <div data-testid={`pform-${placement}`} data-anchor={anchor ? '1' : '0'}>
      {pieceOne}
    </div>
  ),
}));
vi.mock('@/components/product/CustomFieldsForm', () => ({
  CustomFieldsForm: ({ fields }: { fields: unknown[] }) => <div data-testid="custom-fields">{fields.length}</div>,
}));
vi.mock('@/components/product/VariantSelector', () => ({
  VariantSelector: ({ optionFilter }: { optionFilter?: (k: string) => boolean }) => (
    <div data-testid="piece-one-variants">{['Color', 'Size'].filter((k) => !optionFilter || optionFilter(k)).join(',')}</div>
  ),
}));
let designerOn = false;
vi.mock('@/components/designer/DesignerSession', () => ({
  useDesignerSession: () => (designerOn ? { productId: 'p1', session: null } : null),
  useDesignerAddonsTotal: () => 0,
  DesignerFormSlot: ({ totalLabel, quantitySelector }: { totalLabel: string; quantitySelector?: ReactNode }) => (
    <div data-testid="designer-form">
      <span data-testid="designer-total">{totalLabel}</span>
      {quantitySelector}
    </div>
  ),
}));

import { ProductPageStateProvider, useProductPageState } from '@/components/product/state/ProductPageState';
import { ProductBreadcrumbBlock } from './ProductBreadcrumbBlock.client';
import { ProductShortDescriptionBlock } from './ProductShortDescriptionBlock.client';
import { ProductPromotionsBlock } from './ProductPromotionsBlock.client';
import { ProductBundlesBlock } from './ProductBundlesBlock.client';
import { ProductPersonalizationBlock } from './ProductPersonalizationBlock.client';
import { ProductTrustBlock } from './ProductTrustBlock.client';
import { ProductShippingBlock, shippingRowsForZone } from './ProductShippingBlock.client';
import { HandlingDaysProvider } from '@/hooks/useHandlingDays';
import { ProductTabsBlock, formatAttributeText } from './ProductTabsBlock.client';
import { ProductTabsMagic } from '../ProductTabsMagic.client';
import { productBlocksB2 } from './registryB2';

function makeProduct(overrides: Partial<ProductData> = {}): ProductData {
  return {
    id: 'p1',
    base_price: 100,
    translations: [
      { locale: 'en', title: 'Mug', slug: 'mug', description: '<p>Long text</p>', short_description: '<p><em>Short</em> text</p>' },
    ],
    images: [{ id: 'i1', url: 'https://cdn.test/a.jpg' }],
    variants: [],
    ...overrides,
  };
}

function props(overrides: Partial<SectionRenderProps> = {}): SectionRenderProps {
  return { settings: {}, content: {}, locale: 'en', primaryLocale: 'en', storeSlug: 'demo', ...overrides };
}

/** Props as the storefront product route passes them (product in context). */
function live(overrides: Partial<SectionRenderProps> = {}): SectionRenderProps {
  return props({ product: { id: 'p1' } as unknown as ProductContext, ...overrides });
}

function withState(product: ProductData, ui: ReactNode, locale = 'en') {
  return render(
    <ProductPageStateProvider product={product} locale={locale} primaryLocale="en" currency="EUR">
      {ui}
    </ProductPageStateProvider>,
  );
}

/** Shows the shared state's quantity and price so tests can see what other blocks would. */
function StateProbe() {
  const s = useProductPageState();
  return (
    <div data-testid="probe">
      {s.quantity}|{s.displayPrice}|{s.selectedBundleOfferId ?? '-'}
    </div>
  );
}

beforeEach(() => {
  app.advanced = null;
  app.legacyFields = [];
  pieceKeys = [];
  designerOn = false;
});

describe('registryB2', () => {
  it('registers every B2 block on the product template only, in the product category', () => {
    expect(Object.keys(productBlocksB2).sort()).toEqual(
      [
        'product-breadcrumb',
        'product-bundles',
        'product-personalization',
        'product-promotions',
        'product-shipping',
        'product-short-description',
        'product-tabs',
        'product-trust',
      ].sort(),
    );
    for (const [key, def] of Object.entries(productBlocksB2)) {
      expect(def.schema.id).toBe(key);
      expect(def.schema.pageTypes).toEqual(['PRODUCT_TEMPLATE']);
      expect(def.schema.category).toBe('product');
      expect(def.schema.label.en).toBeTruthy();
      expect(def.schema.label.ar).toBeTruthy();
      for (const t of def.schema.translatable) expect(def.schema.schema.some((f) => f.key === t)).toBe(true);
    }
  });

  it('product-tabs keeps every original setting name', () => {
    const keys = productBlocksB2['product-tabs'].schema.schema.map((f) => f.key);
    for (const k of [
      'show_description', 'show_faqs', 'show_shipping', 'show_returns',
      'tab_description_label', 'tab_faqs_label', 'tab_shipping_label', 'tab_returns_label',
      'shipping_html', 'returns_html',
    ]) {
      expect(keys).toContain(k);
    }
  });
});

describe('placeholders outside a provider', () => {
  const blocks = [
    ProductBreadcrumbBlock, ProductShortDescriptionBlock, ProductPromotionsBlock, ProductBundlesBlock,
    ProductPersonalizationBlock, ProductTrustBlock, ProductShippingBlock, ProductTabsBlock,
  ];
  it('render nothing on the storefront (product in context, no builder preview)', () => {
    for (const Block of blocks) {
      const { container, unmount } = render(<Block {...props({ product: {} as ProductContext })} />);
      expect(container.innerHTML).toBe('');
      unmount();
    }
  });
  it('render a dashed placeholder in the builder preview', () => {
    for (const Block of blocks) {
      const { container, unmount } = render(<Block {...props({ builderPreview: true, locale: 'ar' })} />);
      expect(container.querySelector('[data-product-block-placeholder]')).not.toBeNull();
      unmount();
    }
  });
  it('treat a missing product context as the builder (no sample product yet)', () => {
    for (const Block of blocks) {
      const { container, unmount } = render(<Block {...props()} />);
      expect(container.querySelector('[data-product-block-placeholder]')).not.toBeNull();
      unmount();
    }
  });
});

describe('product-breadcrumb', () => {
  it('links home, the primary collection chain and ends on the product title', () => {
    const product = makeProduct({
      primary_collection_path: [
        { id: 'c1', slug: 'kitchen', path: ['kitchen'], translations: [{ locale: 'en', name: 'Kitchen' }] },
        { id: 'c2', slug: 'mugs', path: ['kitchen', 'mugs'], translations: [{ locale: 'en', name: 'Mugs' }] },
      ],
    });
    withState(product, <ProductBreadcrumbBlock {...live()} />);
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const links = Array.from(nav.querySelectorAll('a')).map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links[0]).toEqual(['common.home', '/']);
    expect(links[1][0]).toBe('Kitchen');
    expect(links[2][0]).toBe('Mugs');
    expect(links[2][1]).toContain('mugs');
    expect(nav.textContent).toContain('Mug');
  });

  it('falls back to Products, prefixes secondary locales and can hide the current crumb', () => {
    const product = makeProduct({ translations: [{ locale: 'ar', title: 'كوب', slug: 'kob' }] });
    withState(product, <ProductBreadcrumbBlock {...live({ settings: { show_current: false }, locale: 'ar' })} />, 'ar');
    const nav = screen.getByRole('navigation');
    const hrefs = Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    // next/link drops the trailing slash of `/ar/`.
    expect(hrefs).toEqual(['/ar', '/ar/products']);
    expect(nav.textContent).not.toContain('كوب');
  });
});

describe('product-short-description', () => {
  it('renders the short description HTML', () => {
    const { container } = withState(makeProduct(), <ProductShortDescriptionBlock {...live()} />);
    expect(container.querySelector('em')?.textContent).toBe('Short');
  });
  it('adds the monolith divider (20px apart) only when show_divider is true', () => {
    const { container, unmount } = withState(
      makeProduct(),
      <ProductShortDescriptionBlock {...live({ settings: { show_divider: true } })} />,
    );
    const divider = container.querySelector('[data-short-description-divider]');
    expect(divider?.className).toBe('border-t border-gray-100');
    expect(divider?.parentElement?.className).toBe('flex flex-col gap-5');
    unmount();
    // Saved sections have no key: unchanged markup (no divider, no gap wrapper class).
    for (const settings of [{}, { show_divider: false }]) {
      const off = withState(makeProduct(), <ProductShortDescriptionBlock {...live({ settings })} />);
      expect(off.container.querySelector('[data-short-description-divider]')).toBeNull();
      expect(off.container.querySelector('.gap-5')).toBeNull();
      expect(off.container.querySelector('em')?.textContent).toBe('Short');
      off.unmount();
    }
  });
  it('renders nothing without one (placeholder in the builder)', () => {
    const product = makeProduct({ translations: [{ locale: 'en', title: 'Mug', slug: 'mug' }] });
    const { container } = withState(product, <ProductShortDescriptionBlock {...live()} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('product-promotions', () => {
  const product = makeProduct({
    promotions: [
      { id: 'pr1', type: 'FLASH_SALE', value: 20, expires_at: '2026-12-01T00:00:00Z', translations: [{ locale: 'en', title: 'Flash!' }] },
      { id: 'pr2', type: 'FREE_SHIPPING', value: 0, translations: [] },
      { id: 'pr3', type: 'PERCENTAGE', value: 15, translations: [{ locale: 'en', title: '', description: '<b>Only today</b>' }] },
    ],
  });
  it('renders one card per promotion with its title or a typed label', () => {
    const { container } = withState(product, <ProductPromotionsBlock {...live()} />);
    const cards = container.querySelectorAll('[data-promotion-type]');
    expect(cards).toHaveLength(3);
    expect(cards[0].textContent).toContain('Flash!');
    expect(cards[0].textContent).toContain('product.endsOn');
    expect(cards[1].textContent).toContain('checkout.freeShippingLabel');
    expect(cards[2].textContent).toContain('product.percentOff {"percent":15}');
    expect(cards[2].querySelector('b')?.textContent).toBe('Only today');
  });
  // M182: the API no longer sends a FREE_SHIPPING promotion (with or without
  // a code); the block only renders what the payload carries.
  it('adds no free-shipping card of its own when the payload has none', () => {
    const sent = makeProduct({
      promotions: [{ id: 'pr3', type: 'PERCENTAGE', value: 15, translations: [] }],
    });
    const { container } = withState(sent, <ProductPromotionsBlock {...live()} />);
    const cards = container.querySelectorAll('[data-promotion-type]');
    expect(cards).toHaveLength(1);
    expect(cards[0].getAttribute('data-promotion-type')).toBe('PERCENTAGE');
    expect(container.textContent).not.toContain('checkout.freeShippingLabel');
    const none = withState(makeProduct({ promotions: [] }), <ProductPromotionsBlock {...live()} />);
    expect(none.container.querySelector('[data-promotion-type]')).toBeNull();
    expect(none.container.textContent).not.toContain('checkout.freeShippingLabel');
  });
  it('can hide the end date', () => {
    const { container } = withState(product, <ProductPromotionsBlock {...live({ settings: { show_end_date: false } })} />);
    expect(container.textContent).not.toContain('product.endsOn');
  });
});

describe('product-bundles', () => {
  const product = makeProduct({
    bundles: [
      {
        id: 'b1',
        status: 'ACTIVE',
        translations: [{ locale: 'en', name: 'Bundle' }],
        offers: [
          { id: 'o3', quantity: 3, discount_type: 'PERCENTAGE', discount_value: 10, sort_order: 1, translations: [{ locale: 'en', title: 'Buy 3', sticker_text: 'Popular' }] },
          { id: 'o2', quantity: 2, discount_type: 'FIXED', discount_value: 10, sort_order: 0, translations: [] },
        ],
      },
    ],
  });
  it('lists offers in sort order and picking one forces the shared quantity and price', () => {
    withState(product, (
      <>
        <ProductBundlesBlock {...live()} />
        <StateProbe />
      </>
    ));
    const buttons = screen.getAllByRole('button');
    expect(buttons[0].textContent).toContain('product.buyQuantity {"count":2}');
    expect(buttons[1].textContent).toContain('Buy 3');
    expect(buttons[1].textContent).toContain('Popular');
    expect(screen.getByTestId('probe').textContent).toBe('1|100|-');
    act(() => fireEvent.click(buttons[1]));
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('probe').textContent).toBe('3|270|o3');
    // A second click clears the offer.
    act(() => fireEvent.click(buttons[1]));
    expect(screen.getByTestId('probe').textContent).toContain('|-');
  });
});

describe('product-personalization', () => {
  it('legacy custom fields render under the heading, with the customer upload', () => {
    app.legacyFields = [{ id: 'f1' }, { id: 'f2' }];
    withState(makeProduct({ allow_customer_upload: true }), <ProductPersonalizationBlock {...live()} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('product.customizeYourProduct');
    expect(screen.getByTestId('custom-fields').textContent).toBe('2');
    expect(screen.getByText('product.fileUploads')).toBeInTheDocument();
  });

  it('the heading can be hidden', () => {
    app.legacyFields = [{ id: 'f1' }];
    withState(makeProduct(), <ProductPersonalizationBlock {...live({ settings: { show_heading: false } })} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByTestId('custom-fields')).toBeInTheDocument();
  });

  it('the personalization app renders both placements and the piece-1 colour picker', () => {
    app.advanced = { defs: [], result: { visibleIds: [] }, ctx: {} };
    pieceKeys = ['Color'];
    withState(makeProduct(), <ProductPersonalizationBlock {...live()} />);
    expect(screen.getByTestId('pform-before_variants').getAttribute('data-anchor')).toBe('1');
    expect(screen.getByTestId('pform-after_variants')).toBeInTheDocument();
    // Only the piece-1 option renders inside the piece-1 box.
    expect(screen.getByTestId('piece-one-variants').textContent).toBe('Color');
    expect(screen.queryByTestId('custom-fields')).toBeNull();
  });

  it("placement 'before_variants' shows only the app's before-variants fields", () => {
    app.advanced = { defs: [], result: { visibleIds: [] }, ctx: {} };
    app.legacyFields = [{ id: 'f1' }];
    pieceKeys = ['Color'];
    withState(
      makeProduct({ allow_customer_upload: true }),
      <ProductPersonalizationBlock {...live({ settings: { placement: 'before_variants' } })} />,
    );
    expect(screen.getByTestId('pform-before_variants').getAttribute('data-anchor')).toBe('1');
    expect(screen.queryByTestId('pform-after_variants')).toBeNull();
    expect(screen.queryByTestId('piece-one-variants')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByText('product.fileUploads')).toBeNull();
  });

  it("placement 'after_variants' leaves the before-variants fields out", () => {
    app.advanced = { defs: [], result: { visibleIds: [] }, ctx: {} };
    pieceKeys = ['Color'];
    withState(makeProduct({ allow_customer_upload: true }), <ProductPersonalizationBlock {...live({ settings: { placement: 'after_variants' } })} />);
    expect(screen.queryByTestId('pform-before_variants')).toBeNull();
    expect(screen.getByTestId('pform-after_variants')).toBeInTheDocument();
    expect(screen.getByTestId('piece-one-variants').textContent).toBe('Color');
    expect(screen.getByText('product.fileUploads')).toBeInTheDocument();
  });

  it("placement 'before_variants' renders nothing without the personalization app or with the designer", () => {
    app.legacyFields = [{ id: 'f1' }];
    const { container } = withState(makeProduct(), <ProductPersonalizationBlock {...live({ settings: { placement: 'before_variants' } })} />);
    expect(container.innerHTML).toBe('');
    cleanup();
    designerOn = true;
    app.advanced = { defs: [], result: { visibleIds: [] }, ctx: {} };
    const second = withState(makeProduct(), <ProductPersonalizationBlock {...live({ settings: { placement: 'before_variants' } })} />);
    expect(second.container.innerHTML).toBe('');
  });

  it('the designer form replaces the forms and shows the line total', () => {
    designerOn = true;
    app.legacyFields = [{ id: 'f1' }];
    withState(makeProduct({ allow_customer_upload: true }), <ProductPersonalizationBlock {...live()} />);
    expect(screen.getByTestId('designer-form')).toBeInTheDocument();
    expect(screen.getByTestId('designer-total').textContent).toMatch(/100/);
    expect(screen.queryByTestId('custom-fields')).toBeNull();
    expect(screen.queryByText('product.fileUploads')).toBeNull();
  });

  it('renders nothing for a product without personalization', () => {
    const { container } = withState(makeProduct(), <ProductPersonalizationBlock {...live()} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('product-trust', () => {
  it('renders only the owner badges with labels', () => {
    const { container } = render(
      <ProductTrustBlock {...live({
          content: { trust_badges: [{ icon: 'truck', label: 'Fast delivery', description: '1-2 days' }, { icon: 'shield' }] },
        })}
      />,
    );
    expect(container.textContent).toContain('Fast delivery');
    expect(container.textContent).toContain('1-2 days');
    expect(container.querySelectorAll('.grid > div')).toHaveLength(1);
    expect(container.querySelector('.grid')?.className).toContain('grid-cols-2');
  });
  it('honours the one-column option', () => {
    const { container } = render(
      <ProductTrustBlock {...live({ settings: { columns: '1' }, content: { trust_badges: [{ label: 'Returns' }] } })} />,
    );
    expect(container.querySelector('.grid')?.className).toContain('grid-cols-1');
  });
});

describe('product-shipping', () => {
  const product = makeProduct({
    shipping_profile: {
      name: 'Default',
      zones: [
        {
          id: 'z1', name: 'Sweden', countries: ['SE'], base_cost: 49, per_item_cost: 0,
          estimated_days_min: 1, estimated_days_max: 3,
          methods: [
            { id: 'm1', name: 'Postnord', translations: { en: 'PostNord home' }, type: 'DELIVERY', base_cost: 59, free_threshold: 500, estimated_days_min: 1, estimated_days_max: 2 },
            { id: 'm2', name: 'Pickup', type: 'PICKUP', base_cost: 0, estimated_days_min: 0, estimated_days_max: 0 },
          ],
        },
        { id: 'z2', name: 'EU', countries: ['DE', 'FR', 'NL', 'BE'], base_cost: 99, per_item_cost: 0, estimated_days_min: 3, estimated_days_max: 7 },
      ],
    },
  });
  it('renders one row per method, the legacy zone row and the heading', () => {
    const { container } = withState(product, <ProductShippingBlock {...live()} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('product.shippingAndDelivery');
    const rows = container.querySelectorAll('[data-shipping-row]');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('PostNord home');
    expect(rows[0].textContent).toContain('product.freeShippingOver');
    expect(rows[1].textContent).toContain('product.pickup');
    expect(rows[1].textContent).toContain('product.freeShipping');
    expect(rows[2].textContent).toContain('DE, FR, NL +1');
  });
  it('can hide the heading; zone rows fall back to the legacy cost', () => {
    withState(product, <ProductShippingBlock {...live({ settings: { show_heading: false } })} />);
    expect(screen.queryByRole('heading')).toBeNull();
    const zone = product.shipping_profile!.zones[1];
    expect(shippingRowsForZone(zone, 'en')).toEqual([
      { key: 'z2', title: 'EU', pickup: false, cost: 99, freeOver: null, daysMin: 3, daysMax: 7, daysHidden: false },
    ]);
  });

  describe('country_names', () => {
    const named = live({ settings: { country_names: true } });

    it('absent or not literally true: codes and zone names as before', () => {
      const today = withState(product, <ProductShippingBlock {...live()} />).container.innerHTML;
      for (const value of [undefined, false, 'true']) {
        cleanup();
        expect(withState(product, <ProductShippingBlock {...live({ settings: { country_names: value } })} />).container.innerHTML).toBe(today);
      }
    });

    it('names instead of codes, no internal zone name; a long list opens on request', () => {
      const rows = withState(product, <ProductShippingBlock {...named} />).container.querySelectorAll('[data-shipping-row]');
      expect(rows[0].textContent).toContain('PostNord home');
      // One "Sweden": the country, not the zone of the same name.
      expect(rows[0].textContent!.match(/Sweden/g)).toHaveLength(1);
      expect(rows[0].querySelector('details')).toBeNull();
      // Legacy zone without methods: a neutral label, not the zone name.
      expect(rows[2].textContent).toContain('product.shippingHeading');
      expect(rows[2].textContent).not.toContain('EU');
      const more = rows[2].querySelector('details')!;
      expect(more.open).toBe(false);
      expect(more.querySelector('summary')!.textContent).toBe('Germany, France, Netherlands+1');
      expect(more.textContent).toContain('Belgium');
    });

    it('names follow the page language', () => {
      const { container } = withState(product, <ProductShippingBlock {...named} />, 'ar');
      expect(container.textContent).toContain('السويد');
      expect(container.textContent).toContain('ألمانيا، فرنسا، هولندا');
    });

    it('handling days: a method name with its own delivery time still shows the countries', () => {
      const p = makeProduct({
        shipping_profile: {
          name: 'D',
          zones: [{ ...product.shipping_profile!.zones[0]!, methods: [{ id: 'm3', name: 'Standard (2–4 days)', type: 'DELIVERY', base_cost: 59, estimated_days_min: 2, estimated_days_max: 4 }] }],
        },
      });
      const { container } = withState(p, <HandlingDaysProvider value={{ min: 1, max: 3 }}><ProductShippingBlock {...named} /></HandlingDaysProvider>);
      expect(container.textContent).not.toContain('product.estimatedDays');
      expect(container.textContent).toContain('Sweden');
    });
  });

  describe('M178: handling days', () => {
    const [z1, z2] = product.shipping_profile!.zones;
    // The rows as they were before M178, plus the new flag.
    const TODAY_Z1 = [
      { key: 'm1', title: 'PostNord home', pickup: false, cost: 59, freeOver: 500, daysMin: 1, daysMax: 2, daysHidden: false },
      { key: 'm2', title: 'Pickup', pickup: true, cost: 0, freeOver: null, daysMin: 0, daysMax: 0, daysHidden: false },
    ];
    const named = {
      ...z1!,
      methods: [
        { id: 'm3', name: 'Standard (2–4 days)', type: 'DELIVERY' as const, base_cost: 59, estimated_days_min: 2, estimated_days_max: 4 },
      ],
    };

    it('no handling: the rows are exactly the rows of today', () => {
      expect(shippingRowsForZone(z1!, 'en')).toEqual(TODAY_Z1);
      expect(shippingRowsForZone(z1!, 'en', null)).toEqual(TODAY_Z1);
      expect(shippingRowsForZone(z1!, 'en', undefined)).toEqual(TODAY_Z1);
    });

    it('handling is added to a delivery method (min + min, max + max)', () => {
      const rows = shippingRowsForZone({ ...z1!, methods: [{ ...z1!.methods![0]!, estimated_days_min: 2, estimated_days_max: 4 }] }, 'en', { min: 1, max: 3 });
      expect(rows[0]).toMatchObject({ daysMin: 3, daysMax: 7, daysHidden: false });
    });

    it('a pickup row never shows a figure, with or without handling', () => {
      const rows = shippingRowsForZone(z1!, 'en', { min: 1, max: 3 });
      expect(rows[1]).toMatchObject({ pickup: true, daysHidden: false });
      const html = (handling: { min: number; max: number } | null) =>
        withState(product, <HandlingDaysProvider value={handling}><ProductShippingBlock {...live()} /></HandlingDaysProvider>)
          .container.querySelectorAll('[data-shipping-row]')[1]!.outerHTML;
      const without = html(null);
      cleanup();
      expect(html({ min: 1, max: 3 })).toBe(without);
    });

    it('a method whose name states a delivery time gets no second figure, only with handling', () => {
      expect(shippingRowsForZone(named, 'en')[0]!.daysHidden).toBe(false);
      expect(shippingRowsForZone(named, 'en', null)[0]!.daysHidden).toBe(false);
      expect(shippingRowsForZone(named, 'en', { min: 1, max: 3 })[0]!.daysHidden).toBe(true);
    });

    it('the legacy zone row gets the sum too', () => {
      expect(shippingRowsForZone(z2!, 'en', { min: 1, max: 3 })).toEqual([
        { key: 'z2', title: 'EU', pickup: false, cost: 99, freeOver: null, daysMin: 4, daysMax: 10, daysHidden: false },
      ]);
    });

    it('renders identical markup without a provider and with no handling', () => {
      const bare = withState(product, <ProductShippingBlock {...live()} />).container.innerHTML;
      cleanup();
      const unset = withState(
        product,
        <HandlingDaysProvider value={null}><ProductShippingBlock {...live()} /></HandlingDaysProvider>,
      ).container.innerHTML;
      expect(unset).toBe(bare);
      expect(bare).toContain('product.estimatedDays {"min":1,"max":2}');
      expect(bare).toContain('product.estimatedDays {"min":3,"max":7}');
    });

    it('renders the total when the store has handling days', () => {
      const { container } = withState(
        product,
        <HandlingDaysProvider value={{ min: 1, max: 3 }}><ProductShippingBlock {...live()} /></HandlingDaysProvider>,
      );
      const rows = container.querySelectorAll('[data-shipping-row]');
      expect(rows[0]!.textContent).toContain('product.estimatedDays {"min":2,"max":5}');
      expect(rows[0]!.textContent).not.toContain('"min":1,"max":2');
      expect(rows[1]!.textContent).toContain('product.pickup');
      expect(rows[1]!.textContent).not.toContain('product.estimatedDays');
      expect(rows[2]!.textContent).toContain('product.estimatedDays {"min":4,"max":10}');
    });

    it('a name that states a time: the range shows without handling, no figure with it', () => {
      const p = makeProduct({ shipping_profile: { name: 'Default', zones: [named] } });
      const row = (handling: { min: number; max: number } | null) =>
        withState(p, <HandlingDaysProvider value={handling}><ProductShippingBlock {...live()} /></HandlingDaysProvider>)
          .container.querySelector('[data-shipping-row]')!;
      expect(row(null).textContent).toContain('product.estimatedDays {"min":2,"max":4} · SE');
      cleanup();
      const hidden = row({ min: 1, max: 3 });
      expect(hidden.textContent).toContain('Standard (2–4 days)');
      expect(hidden.textContent).not.toContain('product.estimatedDays');
      // The countries stay, without the leading separator.
      expect(hidden.querySelector('p.text-xs')!.textContent).toBe('SE');
    });
  });
});

describe('product-tabs', () => {
  const product = makeProduct({
    attributes: [
      { id: 'a1', value: '#ff0000', template: { name: 'color', type: 'COLOR', translations: [{ locale: 'en', label: 'Colour' }] } },
      { id: 'a2', value: true, template: { name: 'dishwasher', type: 'BOOLEAN', translations: [{ locale: 'en', label: 'Dishwasher safe' }] } },
      { id: 'a3', value: { w: 10, h: 12 }, template: { name: 'size', type: 'DIMENSIONS', unit: 'cm', translations: [] } },
      { id: 'a4', value: ['Gift', 'Kitchen'], template: { name: 'tags', type: 'MULTI_SELECT', translations: [] } },
      { id: 'a5', value: 350, template: { name: 'volume', type: 'NUMBER', unit: 'ml', translations: [] } },
    ],
    faqs: [{ id: 'q1', sort_order: 0, translations: [{ locale: 'en', question: 'Microwave?', answer: '<p><strong>Yes</strong>, it is.</p>' }] }],
  });

  it('shows description, specifications and FAQ tabs; specs render by type', () => {
    const { container } = withState(product, <ProductTabsBlock {...live()} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['product.description', 'product.specifications', 'product.faq(1)']);
    expect(container.textContent).toContain('Long text');
    act(() => fireEvent.click(tabs[1]));
    const cells = Array.from(container.querySelectorAll('tbody tr')).map((tr) => tr.textContent);
    expect(cells).toEqual(['Colour#ff0000', 'Dishwasher safecommon.yes', 'size10cm × 12cm', 'tagsGift, Kitchen', 'volume350 ml']);
  });

  it('FAQ answers render as HTML', () => {
    const { container } = withState(product, <ProductTabsBlock {...live()} />);
    act(() => fireEvent.click(screen.getAllByRole('tab')[2]));
    expect(container.querySelector('details strong')?.textContent).toBe('Yes');
  });

  it('old settings and labels still apply; shipping / returns content tabs', () => {
    withState(
      product,
      <ProductTabsMagic {...live({
          settings: { show_description: false, show_faqs: false, show_shipping: true, show_returns: true },
          content: { tab_shipping_label: 'Delivery', shipping_html: '<p>Ships in 2 days</p>', returns_html: '' },
        })}
      />,
    );
    const tabs = screen.getAllByRole('tab');
    // Returns has no content, so it is left out.
    expect(tabs.map((t) => t.textContent)).toEqual(['product.specifications', 'Delivery']);
    act(() => fireEvent.click(tabs[1]));
    expect(screen.getByText('Ships in 2 days')).toBeInTheDocument();
  });

  it('formats attribute text values', () => {
    expect(formatAttributeText({ id: 'x', value: 'Steel', template: { name: 'm', translations: [] } })).toBe('Steel');
    expect(formatAttributeText({ id: 'x', value: 2, template: { name: 'w', unit: 'kg', translations: [] } })).toBe('2 kg');
  });

  it('renders nothing without any tab data', () => {
    const bare = makeProduct({ translations: [{ locale: 'en', title: 'Mug', slug: 'mug' }] });
    const { container } = withState(bare, <ProductTabsBlock {...live()} />);
    expect(container.innerHTML).toBe('');
  });
});
