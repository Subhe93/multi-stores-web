import { fireEvent, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The catalog header and the smart search app: with the app off the header
// is exactly the header of before (markup and props of its islands); with
// it on the same field and button host the instant search panel, and the
// article-code path of the header is kept.

const harness = vi.hoisted(() => ({ smart: null as unknown, push: vi.fn(), sheet: null as Record<string, unknown> | null, dropdown: null as Record<string, unknown> | null }));

vi.mock('./lazyCatalog', async () => {
  const mod = await import('./catalogHeader.client');
  const None = () => null;
  return {
    CatalogHeaderSearchLazy: mod.CatalogHeaderSearch,
    CatalogBasketButtonLazy: None,
    CatalogGridLazy: None,
    CatalogTiersLazy: None,
    CatalogFactsLazy: None,
    CatalogVersionsLazy: None,
  };
});
// The panel itself has its own tests: here each frame is a stub that records its props.
vi.mock('@/components/search/lazySearch', () => ({
  SearchDropdownLazy: (props: Record<string, unknown>) => {
    harness.dropdown = props;
    return <div data-stub="dropdown" />;
  },
  SearchSheetLazy: (props: Record<string, unknown>) => {
    harness.sheet = props;
    return <div data-stub="sheet" />;
  },
  preloadSearchPanel: () => undefined,
  preloadSearchPanelWhenIdle: () => () => undefined,
}));
// The lazy boundary of the smart search hosts is the real module here (set
// below: the module imports the header search, which imports this boundary).
vi.mock('./lazyCatalogSmartSearch', () => ({
  CatalogSmartSearchLazy: (props: Record<string, unknown>) => {
    const Real = harness.smart as React.ComponentType<Record<string, unknown>> | null;
    return Real ? <Real {...props} /> : null;
  },
}));
vi.mock('next-intl', () => ({ useTranslations: (ns?: string) => (key: string) => `${ns}.${key}` }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: harness.push }), usePathname: () => '/' }));
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api', resolveMediaUrl: (url: string) => url }));
vi.mock('@/components/StoreImage', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  StoreImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
vi.mock('@/themes/minimal/sections/chrome/HeaderBarMobileMenu.client', () => ({ HeaderBarMobileMenu: () => <button type="button" data-stub="mobile-menu" /> }));
vi.mock('@/themes/minimal/sections/chrome/HeaderBarDesktopNav.client', () => ({ HeaderBarDesktopNav: () => <nav data-stub="desktop-nav" /> }));

import type { StorefrontApps } from '@/lib/storeApps';
import { resetSuggestOffForTest } from '@/lib/smartSearch/suggest';
import type { SectionRenderProps, StoreContext } from '@/themes/types';
import { catalogHeaderSection } from './registry';
import { CatalogSmartSearch } from './CatalogSmartSearch.client';
import { APPS_ON, Providers } from './__fixtures__/catalogFixture';

const Header = catalogHeaderSection.Component;
harness.smart = CatalogSmartSearch;
const SMART: StorefrontApps = { ...APPS_ON, smart_search: { enabled: true } };
const SMART_CODES: StorefrontApps = { ...SMART, supplier_sync: { enabled: true } };

const MENU = {
  id: 'm1',
  key: 'main',
  name: 'Main',
  items: [
    { id: 'a', label: 'Kläder', url: '/collections/klader' },
    { id: 'b', parent_id: 'a', label: 'T-shirts', url: '/collections/t-shirts' },
    { id: 'd', label: 'Väskor', url: '/collections/vaskor' },
  ],
};
const props = (apps: StorefrontApps | null, over: Partial<SectionRenderProps> = {}): SectionRenderProps => ({
  settings: { menu_key: 'main' },
  content: {},
  locale: 'sv',
  primaryLocale: 'sv',
  storeSlug: 'demo',
  storeContext: { storeName: 'Namez Business', primaryLocale: 'sv', secondaryLocales: ['ar'], pages: [], menus: [MENU], ...(apps ? { apps } : null) } as StoreContext,
  ...over,
});
const tree = (apps: StorefrontApps | null, over: Partial<SectionRenderProps> = {}) => (
  <Providers apps={apps}>
    <Header {...props(apps, over)} />
  </Providers>
);
const serverHtml = (apps: StorefrontApps | null, over: Partial<SectionRenderProps> = {}) => renderToStaticMarkup(tree(apps, over));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSuggestOffForTest();
  harness.push.mockReset();
  harness.sheet = null;
  harness.dropdown = null;
  vi.stubGlobal('fetch', vi.fn());
});

describe('catalog header with the smart search app off', () => {
  it('the server markup is the markup of before, whatever else the apps block holds', () => {
    const before = serverHtml(APPS_ON);
    const variants: StorefrontApps[] = [
      { ...APPS_ON, smart_search: { enabled: false } as unknown as StorefrontApps['smart_search'] },
      { ...APPS_ON, supplier_sync: { enabled: true } },
    ];
    for (const apps of variants) expect(serverHtml(apps)).toBe(before);
    expect(before).not.toContain('data-smart-search-host');
    expect(before).not.toContain('combobox');
    expect(before).toContain('data-catalog-search=""');
  });

  it('the app on with its suggestions switched off: the plain header of before (the suggest endpoint answers 404 then)', () => {
    const quiet: StorefrontApps = { ...APPS_ON, smart_search: { enabled: true, settings: { suggest: false, min_chars: 2 } } };
    expect(serverHtml(quiet)).toBe(serverHtml(APPS_ON));
  });

  it('the page apps decide too: section props with the app, page without it, is the header of before', () => {
    const html = renderToStaticMarkup(
      <Providers apps={APPS_ON}>
        <Header {...props(SMART)} />
      </Providers>,
    );
    expect(html).toBe(serverHtml(APPS_ON));
  });

  it('in the browser: no panel host, nothing stored, no request', () => {
    const { container } = render(tree(APPS_ON));
    const input = container.querySelector<HTMLInputElement>('input[name="search"]')!;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'penna' } });
    expect(container.querySelector('[data-smart-search-host]')).toBeNull();
    expect(container.querySelector('[data-stub]:not([data-stub="mobile-menu"]):not([data-stub="desktop-nav"])')).toBeNull();
    expect(window.fetch).not.toHaveBeenCalled();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });
});

describe('catalog header with the smart search app on', () => {
  it('server markup: the same GET form (works without JavaScript), now a combobox and the search host; the phone button is a link', () => {
    const html = serverHtml(SMART);
    const form = html.match(/<form[\s\S]*?<\/form>/)![0];
    expect(form).toContain('method="get"');
    expect(form).toContain('action="/products"');
    expect(form).toContain('data-catalog-search=""');
    expect(form).toContain('data-smart-search-host=""');
    expect(form).toContain('role="combobox"');
    expect(form).toContain('aria-expanded="false"');
    expect(form).toContain('name="search"');
    // The row keeps its measures: same classes as the plain field.
    expect(form).toContain('hidden md:flex w-full max-w-xs items-center h-11 rounded-md border');
    const toggle = html.match(/<a[^>]*data-catalog-search-toggle[^>]*>/)![0];
    expect(toggle).toContain('href="/products"');
    expect(toggle).toContain('md:hidden size-11');
  });

  it('focus opens the panel with the store, the link prefix, the menu shortcuts and the header colours', () => {
    const { container } = render(tree(SMART, { locale: 'ar', settings: { menu_key: 'main', accent_color: '#ffd400' } }));
    fireEvent.focus(container.querySelector<HTMLInputElement>('input[name="search"]')!);
    expect(container.querySelector('[data-stub="dropdown"]')).not.toBeNull();
    const panel = harness.dropdown!.panel as { config: Record<string, unknown> };
    expect(panel.config).toMatchObject({
      storeSlug: 'demo',
      locale: 'ar',
      lp: '/ar',
      action: '/ar/products',
      // The menu's links to collections: the top level, then the level below.
      shortcuts: [
        { label: 'Kläder', url: '/ar/collections/klader' },
        { label: 'Väskor', url: '/ar/collections/vaskor' },
        { label: 'T-shirts', url: '/ar/collections/t-shirts' },
      ],
    });
    expect(harness.dropdown!.dir).toBe('rtl');
    expect(harness.dropdown!.look).toMatchObject({ accent: '#ffd400', onAccent: expect.any(String) });
  });

  it('Enter keeps the header rule: a code goes to the code page only with the supplier app', () => {
    for (const [apps, target] of [
      [SMART_CODES, '/go/CA6502?from=search'],
      [SMART, '/products?search=CA6502'],
    ] as const) {
      harness.push.mockReset();
      const { container, unmount } = render(tree(apps));
      const form = container.querySelector<HTMLFormElement>('form[role="search"]')!;
      fireEvent.change(form.querySelector('input')!, { target: { value: 'CA6502' } });
      fireEvent.submit(form);
      expect(harness.push).toHaveBeenCalledWith(target);
      fireEvent.change(form.querySelector('input')!, { target: { value: 'röd tröja' } });
      fireEvent.submit(form);
      expect(harness.push).toHaveBeenLastCalledWith('/products?search=r%C3%B6d%20tr%C3%B6ja');
      unmount();
    }
  });

  it('the phone button opens the dialog; once the endpoint is gone for the session it is the old search row again', async () => {
    const { container, unmount } = render(tree(SMART));
    fireEvent.click(container.querySelector('[data-catalog-search-toggle]')!);
    expect(container.querySelector('[data-stub="sheet"]')).not.toBeNull();
    expect(harness.sheet).toMatchObject({ action: '/products', placeholder: expect.any(String), inputLabel: expect.any(String) });
    unmount();

    window.sessionStorage.setItem('ms.search.off.demo', '1');
    const again = render(tree(SMART));
    const button = await again.findByRole('button', { name: 'Öppna sökningen' });
    expect(button.hasAttribute('data-catalog-search-toggle')).toBe(true);
    fireEvent.click(button);
    expect(again.container.querySelector('[data-stub="sheet"]')).toBeNull();
    expect(again.container.querySelectorAll('form[role="search"]').length).toBe(2);
  });

  it('a header without search shows none, app or not', () => {
    const html = serverHtml(SMART, { settings: { menu_key: 'main', show_search: false } });
    expect(html).not.toContain('role="search"');
    expect(html).not.toContain('data-smart-search-host');
  });
});
