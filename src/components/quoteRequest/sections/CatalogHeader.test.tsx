import { act, fireEvent, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The catalog header (`catalog-header`, store app `catalog_quote`; plans/
// namez-business/PHASE7-DESIGN.md, section 5.2): nothing with the app off, no
// way to the cart or the checkout, the centred logo, the menu, the search
// (code detection only for a store with the supplier app) and the request
// button with its live count.

const harness = vi.hoisted(() => ({
  cartReads: 0,
  push: vi.fn(),
  drawer: null as Record<string, unknown> | null,
  mobile: null as Record<string, unknown> | null,
  desktop: null as Record<string, unknown> | null,
}));

// The lazy boundary is the real islands here.
vi.mock('./lazyCatalog', async () => {
  const mod = await import('./catalogHeader.client');
  const None = () => null;
  return {
    CatalogHeaderSearchLazy: mod.CatalogHeaderSearch,
    CatalogBasketButtonLazy: mod.CatalogBasketButton,
    CatalogGridLazy: None,
    CatalogTiersLazy: None,
    CatalogFactsLazy: None,
    CatalogVersionsLazy: None,
  };
});
// The one dynamic import of the islands is the phase 6 drawer.
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    harness.drawer = props;
    return <div data-testid="drawer" data-open={String(props.open)} />;
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: harness.push }), usePathname: () => '/' }));
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useCart', () => ({
  useCart: () => {
    harness.cartReads += 1;
    return { storeId: '7a1d3c4e-0000-4000-8000-00000000aaaa' };
  },
}));
vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api', resolveMediaUrl: (url: string) => url }));
vi.mock('@/components/StoreImage', () => ({
  StoreImage: ({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: React.CSSProperties }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} style={style} />
  ),
}));
// The two reused islands of the existing header are not under test: each is a stub that records its props.
vi.mock('@/themes/minimal/sections/chrome/HeaderBarMobileMenu.client', () => ({
  HeaderBarMobileMenu: (props: Record<string, unknown>) => {
    harness.mobile = props;
    return <button type="button" data-stub="mobile-menu" aria-label={String(props.ariaLabel)} />;
  },
}));
vi.mock('@/themes/minimal/sections/chrome/HeaderBarDesktopNav.client', () => ({
  HeaderBarDesktopNav: (props: Record<string, unknown>) => {
    harness.desktop = props;
    return <nav data-stub="desktop-nav" />;
  },
}));

import { quoteBasket, resetQuoteBasketsForTest } from '@/lib/quoteRequest/basketStore';
import type { StorefrontApps } from '@/lib/storeApps';
import { hrefs, physicalClasses } from '@/themes/minimal/sections/_shared/testHelpers';
import type { SectionRenderProps, StoreContext } from '@/themes/types';
import { searchTarget } from './CatalogHeaderSearch.client';
import { catalogHeaderSection } from './registry';
import { APPS_ON, PRODUCT_ID, Providers, STORE_ID, vid } from './__fixtures__/catalogFixture';

const Header = catalogHeaderSection.Component;
const fetchMock = vi.fn();

const BOTH: StorefrontApps = { ...APPS_ON, supplier_sync: { enabled: true } };

const MENU = {
  id: 'm1',
  key: 'main',
  name: 'Main',
  items: [
    { id: 'a', label: 'Kläder', label_i18n: { en: 'Clothing' }, url: '/collections/klader' },
    { id: 'b', parent_id: 'a', label: 'T-shirts', url: '/collections/t-shirts' },
    { id: 'c', parent_id: 'b', label: 'Dam', url: '/collections/t-shirts-dam' },
    { id: 'd', label: 'Varumärken', url: '/collections/varumarken' },
  ],
};

const ctx = (apps: StorefrontApps | null, over: Partial<StoreContext> = {}): StoreContext => ({
  storeName: 'Namez Business',
  logoUrl: '/uploads/stores/nb-logo.svg',
  primaryLocale: 'sv',
  secondaryLocales: ['en'],
  pages: [{ slug: 'om-oss', translations: [{ locale: 'sv', title: 'Om oss' }] }],
  menus: [MENU],
  ...(apps ? { apps } : null),
  ...over,
});

const props = (apps: StorefrontApps | null = APPS_ON, over: Partial<SectionRenderProps> = {}): SectionRenderProps => ({
  settings: { menu_key: 'main' },
  content: {},
  locale: 'sv',
  primaryLocale: 'sv',
  storeSlug: 'demo',
  storeContext: ctx(apps),
  ...over,
});

/** The header as the browser shows it, inside the storefront providers. */
function draw(apps: StorefrontApps | null = APPS_ON, over: Partial<SectionRenderProps> = {}) {
  return render(
    <Providers apps={apps}>
      <Header {...props(apps, over)} />
    </Providers>,
  ).container;
}
const serverHtml = (apps: StorefrontApps | null = APPS_ON, over: Partial<SectionRenderProps> = {}) =>
  renderToStaticMarkup(
    <Providers apps={apps}>
      <Header {...props(apps, over)} />
    </Providers>,
  );

const add = (colour: string, size: string, quantity: number) =>
  act(() => {
    quoteBasket.add(STORE_ID, { variant_id: vid(colour, size), product_id: PRODUCT_ID, quantity });
  });

function submit(container: HTMLElement, text: string, which = 0) {
  const form = container.querySelectorAll<HTMLFormElement>('form[role="search"]')[which];
  const input = form.querySelector<HTMLInputElement>('input[name="search"]')!;
  input.value = text;
  fireEvent.submit(form);
}

beforeEach(() => {
  window.localStorage.clear();
  resetQuoteBasketsForTest();
  harness.cartReads = 0;
  harness.push.mockReset();
  harness.drawer = null;
  harness.mobile = null;
  harness.desktop = null;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

describe('app off: the header outputs nothing', () => {
  const OFF: (StorefrontApps | null)[] = [
    // null = a store context without an `apps` key at all.
    null,
    {},
    { supplier_sync: { enabled: true } },
    { product_layout: { enabled: true }, b2b: { enabled: true } },
    { catalog_quote: { enabled: false } as unknown as StorefrontApps['catalog_quote'] },
    { catalog_quote: { enabled: 'true' } as unknown as StorefrontApps['catalog_quote'] },
  ];

  it('empty output on the server and in the browser, whatever its settings', async () => {
    for (const apps of OFF) {
      for (const settings of [{}, { menu_key: 'main', show_account: true, basket_action: 'page' }]) {
        expect(serverHtml(apps, { settings, content: { notice: 'Endast för företag.' } }), JSON.stringify(apps)).toBe('');
        const container = draw(apps, { settings });
        await act(async () => undefined);
        expect(container.innerHTML, JSON.stringify(apps)).toBe('');
      }
    }
    // Nothing was read, asked or stored on the way.
    expect(harness.cartReads).toBe(0);
    expect(harness.mobile).toBeNull();
    expect(harness.desktop).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
  });

  it('nothing without a store context (a header section placed on a content page)', () => {
    expect(serverHtml(APPS_ON, { storeContext: undefined })).toBe('');
  });

  it('the islands gate themselves too: the page apps decide, not only the section props', () => {
    // Store context says "on", the providers of the page say "off".
    const container = render(
      <Providers apps={{}}>
        <Header {...props(APPS_ON)} />
      </Providers>,
    ).container;
    expect(container.querySelector('[data-catalog-basket]')).toBeNull();
    expect(container.querySelector('form[role="search"]')).toBeNull();
    expect(harness.cartReads).toBe(0);
  });

  it('the definition: a header section of the app that asks for the store context', () => {
    expect(catalogHeaderSection.schema.id).toBe('catalog-header');
    expect(catalogHeaderSection.schema.requiresApp).toBe('catalog_quote');
    expect(catalogHeaderSection.schema.pageTypes).toEqual(['HEADER']);
    expect(catalogHeaderSection.schema.category).toBe('header');
    expect(catalogHeaderSection.schema.translatable).toEqual(['notice']);
    expect(catalogHeaderSection.needsStoreContext).toBe(true);
    const keys = catalogHeaderSection.schema.schema.map((f) => f.key);
    expect(keys).not.toContain('show_cart');
    expect(keys).not.toContain('cart_action');
    expect(catalogHeaderSection.defaultSettings).toMatchObject({ show_account: false, basket_action: 'drawer' });
  });
});

describe('no way to the cart', () => {
  const SETTINGS: Record<string, unknown>[] = [
    { menu_key: 'main' },
    { menu_key: 'main', show_account: true, basket_action: 'page' },
    { menu_key: 'main', show_cart: true, cart_action: 'popup' },
    { show_search: false, sticky_mode: 'none' },
  ];

  it('no link to the cart or the checkout, no cart button, on the server and in the browser', async () => {
    for (const settings of SETTINGS) {
      for (const markup of [serverHtml(BOTH, { settings }), draw(BOTH, { settings }).innerHTML]) {
        expect(markup).not.toBe('');
        for (const href of hrefs(markup)) expect(href, href).not.toMatch(/\/(cart|checkout)(\/|\?|#|$)/);
        expect(markup).not.toMatch(/cart|checkout|shopping-bag|shopping-cart/i);
      }
    }
    await add('Svart', 'M', 12);
    const container = draw(BOTH);
    expect(container.innerHTML).not.toMatch(/cart|checkout/i);
    // The cart context is read for the store id only (the app's one reader).
    expect(harness.cartReads).toBeGreaterThan(0);
    expect(window.localStorage.getItem('guest_cart')).toBeNull();
  });

  it('the menu handed to the drawer and to the desktop menu holds no cart entry of its own', () => {
    draw(BOTH, { settings: { menu_key: 'main', show_account: true } });
    expect(JSON.stringify(harness.mobile!.items)).not.toMatch(/cart|checkout/i);
    expect(JSON.stringify(harness.desktop!.items)).not.toMatch(/cart|checkout/i);
  });
});

describe('logo, menu and bar', () => {
  it('the logo stands in the middle cell and links to the start page', () => {
    const container = draw();
    const header = container.querySelector('header')!;
    expect(header.hasAttribute('data-catalog-header')).toBe(true);
    const row = header.querySelector<HTMLElement>('.grid')!;
    expect(row.style.gridTemplateColumns).toBe('minmax(0, 1fr) auto minmax(0, 1fr)');
    expect(row.children).toHaveLength(3);
    const home = row.children[1] as HTMLAnchorElement;
    expect(home.tagName).toBe('A');
    expect(home.getAttribute('href')).toBe('/');
    expect(home.getAttribute('aria-label')).toBe('Namez Business, startsida');
    const img = home.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/uploads/stores/nb-logo.svg');
    expect(img.getAttribute('alt')).toBe('Namez Business');
    // Narrow phones: the logo gives way so the two side cells keep their buttons.
    expect(home.style.maxInlineSize).toContain('45vw');
  });

  it('the section logo wins over the store logo; without any logo the store name is shown', () => {
    expect(draw(APPS_ON, { settings: { logo_url: '/uploads/own.png' } }).querySelector('img')!.getAttribute('src')).toBe('/uploads/own.png');
    const container = render(
      <Providers apps={APPS_ON}>
        <Header {...props(APPS_ON, { storeContext: ctx(APPS_ON, { logoUrl: undefined }) })} />
      </Providers>,
    ).container;
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('header a')!.textContent).toBe('Namez Business');
  });

  it('the chosen menu goes to both menus as a tree, in the page locale', () => {
    draw();
    const tree = [
      {
        label: 'Kläder',
        url: '/collections/klader',
        children: [{ label: 'T-shirts', url: '/collections/t-shirts', children: [{ label: 'Dam', url: '/collections/t-shirts-dam', children: [] }] }],
      },
      { label: 'Varumärken', url: '/collections/varumarken', children: [] },
    ];
    expect(harness.desktop!.items).toMatchObject(tree);
    expect(harness.mobile!.items).toMatchObject(tree);
    expect(harness.mobile!.ariaLabel).toBe('Öppna menyn');

    draw(APPS_ON, { locale: 'en' });
    const english = harness.desktop!.items as { label: string; url: string }[];
    expect(english[0].label).toBe('Clothing');
    expect(english[0].url).toBe('/en/collections/klader');
    expect(harness.mobile!.ariaLabel).toBe('Open menu');
  });

  it('no menu chosen: no menu row and no menu button (never the page list of the store)', () => {
    const container = draw(APPS_ON, { settings: {} });
    expect(harness.desktop).toBeNull();
    expect(harness.mobile).toBeNull();
    expect(container.innerHTML).not.toContain('om-oss');
  });

  it('the account link is off unless switched on; on phones it lives in the menu drawer', () => {
    const off = draw();
    expect(off.querySelector('a[href$="/account"]')).toBeNull();
    expect(JSON.stringify(harness.mobile!.items)).not.toContain('/account');

    const on = draw(APPS_ON, { settings: { menu_key: 'main', show_account: true } });
    const link = on.querySelector<HTMLAnchorElement>('a[href="/account"]')!;
    expect(link.getAttribute('aria-label')).toBe('Mitt konto');
    expect(link.className).toContain('hidden');
    expect(link.className).toContain('md:inline-flex');
    const items = harness.mobile!.items as { label: string; url: string }[];
    expect(items.at(-1)).toEqual({ label: 'Mitt konto', url: '/account' });
    // The desktop menu row does not get it.
    expect(JSON.stringify(harness.desktop!.items)).not.toContain('/account');
  });

  it('the notice line is shown only when written', () => {
    expect(draw().querySelector('header p')).toBeNull();
    expect(draw(APPS_ON, { content: { notice: '   ' } }).querySelector('header p')).toBeNull();
    const notice = draw(APPS_ON, { content: { notice: 'Endast för företag. Priser exkl. moms.' }, settings: { accent_color: '#ffd400' } }).querySelector<HTMLElement>('header p')!;
    expect(notice.textContent).toBe('Endast för företag. Priser exkl. moms.');
    // Dark text on the yellow accent, not white.
    expect(notice.style.backgroundColor).toBe('rgb(255, 212, 0)');
    expect(notice.style.color).not.toBe('rgb(255, 255, 255)');
  });

  it('sticky by default, plain when switched off', () => {
    expect(draw().querySelector('header')!.className).toBe('sticky top-0 z-40');
    expect(draw(APPS_ON, { settings: { sticky_mode: 'none' } }).querySelector('header')!.className).toBe('relative z-40');
  });

  it('uses logical classes only, and every control is at least 44 px', () => {
    const markup = draw(BOTH, { settings: { menu_key: 'main', show_account: true }, content: { notice: 'x' } }).innerHTML;
    expect(physicalClasses(markup)).toEqual([]);
    const container = draw(BOTH, { settings: { menu_key: 'main', show_account: true } });
    for (const control of container.querySelectorAll('[data-catalog-basket], [data-catalog-search-toggle], form[role="search"] button, a[href="/account"]')) {
      expect(control.className, control.outerHTML).toMatch(/\b(size-11|h-11)\b/);
    }
    // The reused phone menu button is enlarged from outside (its file is not edited).
    expect(container.querySelector('[data-stub="mobile-menu"]')!.parentElement!.className).toContain('[&>button]:size-11');
  });
});

describe('search', () => {
  it('a plain GET form to the listing, so it works without JavaScript', () => {
    const markup = serverHtml();
    const forms = [...markup.matchAll(/<form\b[^>]*>/g)].map((m) => m[0]);
    expect(forms).toHaveLength(1);
    expect(forms[0]).toContain('role="search"');
    expect(forms[0]).toContain('method="get"');
    expect(forms[0]).toContain('action="/products"');
    expect(markup).toMatch(/<input[^>]*type="search"[^>]*name="search"/);
    expect(markup).toContain('Sök produkter eller artikelnummer');
    // Phones, before hydration: the search button is a link to the listing.
    expect(markup).toMatch(/<a href="\/products" aria-label="Sök"[^>]*data-catalog-search-toggle=""/);
    // Another locale keeps its prefix.
    expect(serverHtml(APPS_ON, { locale: 'en' })).toContain('action="/en/products"');
    expect(serverHtml(APPS_ON, { locale: 'de', pathPrefix: '/de-at' })).toContain('action="/de-at/products"');
  });

  it('the field has a label, a search keyboard and no browser suggestions', () => {
    const input = draw().querySelector<HTMLInputElement>('form[role="search"] input')!;
    expect(input.labels![0].textContent).toBe('Sök produkter eller artikelnummer');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.maxLength).toBe(100);
    expect(input.placeholder).toBe('Produkt eller art.nr');
  });

  it('a text that reads as a code asks the code page, only for a store with the supplier app', () => {
    const withSupplier = draw(BOTH);
    submit(withSupplier, ' CA6502-01-3 ');
    expect(harness.push).toHaveBeenLastCalledWith('/go/CA6502-01-3?from=search');
    submit(withSupplier, 'ca6502');
    expect(harness.push).toHaveBeenLastCalledWith('/go/ca6502?from=search');
    submit(withSupplier, 'hoodie svart');
    expect(harness.push).toHaveBeenLastCalledWith('/products?search=hoodie%20svart');
    submit(withSupplier, 't-shirt');
    expect(harness.push).toHaveBeenLastCalledWith('/products?search=t-shirt');
    submit(withSupplier, '   ');
    expect(harness.push).toHaveBeenLastCalledWith('/products');

    // No supplier app: the same code is an ordinary search.
    for (const apps of [APPS_ON, { ...APPS_ON, supplier_sync: { enabled: false } } as unknown as StorefrontApps]) {
      const without = draw(apps);
      submit(without, 'CA6502-01-3');
      expect(harness.push).toHaveBeenLastCalledWith('/products?search=CA6502-01-3');
    }
    // The search itself asks nothing from the API.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the locale prefix on both targets', () => {
    const container = draw(BOTH, { locale: 'en' });
    submit(container, 'CA6502');
    expect(harness.push).toHaveBeenLastCalledWith('/en/go/CA6502?from=search');
    submit(container, 'polo');
    expect(harness.push).toHaveBeenLastCalledWith('/en/products?search=polo');
  });

  it('searchTarget: encoded, capped, and a code only when codes are on', () => {
    const on = { action: '/products', goBase: '/go', codes: true };
    expect(searchTarget('CA6502', on)).toBe('/go/CA6502?from=search');
    expect(searchTarget('CA6502', { ...on, codes: false })).toBe('/products?search=CA6502');
    expect(searchTarget('a&b=c/d?e#f', on)).toBe('/products?search=a%26b%3Dc%2Fd%3Fe%23f');
    expect(searchTarget('../CA6502', on)).toBe('/products?search=..%2FCA6502');
    expect(searchTarget('x'.repeat(300), on)).toBe(`/products?search=${'x'.repeat(100)}`);
    expect(searchTarget('', on)).toBe('/products');
  });

  it('phones: the button opens the field as a row under the bar; Escape closes it and returns the focus', () => {
    const container = draw(BOTH);
    const toggle = container.querySelector<HTMLButtonElement>('button[data-catalog-search-toggle]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Öppna sökningen');
    const panel = container.querySelector<HTMLElement>(`#${CSS.escape(toggle.getAttribute('aria-controls')!)}`)!;
    expect(panel.hidden).toBe(true);
    expect(panel.querySelector('form')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Stäng sökningen');
    expect(panel.hidden).toBe(false);
    const input = panel.querySelector<HTMLInputElement>('input[name="search"]')!;
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);

    // Submitting from the row closes it.
    fireEvent.click(toggle);
    submit(container, 'CA6502', 1);
    expect(harness.push).toHaveBeenLastCalledWith('/go/CA6502?from=search');
    expect(panel.hidden).toBe(true);
  });

  it('switched off: no form and no button', () => {
    const container = draw(BOTH, { settings: { menu_key: 'main', show_search: false } });
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('[data-catalog-search-toggle]')).toBeNull();
  });
});

describe('request button', () => {
  it('server and first render: no count, the same for every visitor', async () => {
    await add('Svart', 'M', 12);
    const markup = serverHtml();
    expect(markup).toContain('data-catalog-basket=""');
    expect(markup).not.toContain('data-catalog-basket-count');
    expect(markup).toContain('aria-label="Offertförfrågan"');
  });

  it('shows the pieces of the request and follows the basket live', async () => {
    const container = draw();
    const button = container.querySelector<HTMLButtonElement>('[data-catalog-basket]')!;
    expect(container.querySelector('[data-catalog-basket-count]')).toBeNull();
    expect(button.getAttribute('aria-label')).toBe('Offertförfrågan');

    await add('Svart', 'M', 12);
    await add('Röd', 'L', 24);
    expect(container.querySelector('[data-catalog-basket-count]')!.textContent).toBe('36');
    expect(button.getAttribute('aria-label')).toBe('Offertförfrågan, 36 st');

    await add('Vit', 'S', 964);
    expect(container.querySelector('[data-catalog-basket-count]')!.textContent).toBe('999+');
    expect(button.getAttribute('aria-label')).toBe('Offertförfrågan, 1000 st');

    act(() => quoteBasket.clear(STORE_ID));
    expect(container.querySelector('[data-catalog-basket-count]')).toBeNull();
    // The count is the request basket of this store, never the cart.
    expect(Object.keys(window.localStorage).every((key) => key.startsWith('ms-quote-basket:'))).toBe(true);
  });

  it('opens the request panel, loaded on the first opening; closing returns the focus', async () => {
    const container = draw();
    const button = container.querySelector<HTMLButtonElement>('button[data-catalog-basket]')!;
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    expect(container.querySelector('[data-testid="drawer"]')).toBeNull();
    expect(harness.drawer).toBeNull();

    fireEvent.click(button);
    expect(container.querySelector('[data-testid="drawer"]')!.getAttribute('data-open')).toBe('true');
    expect(harness.drawer).toMatchObject({ open: true, storeId: STORE_ID, storeSlug: 'demo', locale: 'sv', basketHref: '/request/basket' });
    expect((harness.drawer!.labels as { title: string }).title).toBe('Din förfrågan');

    act(() => (harness.drawer!.onClose as () => void)());
    expect(container.querySelector('[data-testid="drawer"]')!.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('page mode: a link to the request page, with the locale prefix', () => {
    const link = draw(APPS_ON, { settings: { basket_action: 'page' }, locale: 'en' }).querySelector<HTMLAnchorElement>('a[data-catalog-basket]')!;
    expect(link.getAttribute('href')).toBe('/en/request/basket');
    expect(link.getAttribute('aria-label')).toBe('Quote request');
    expect(harness.drawer).toBeNull();
  });
});
