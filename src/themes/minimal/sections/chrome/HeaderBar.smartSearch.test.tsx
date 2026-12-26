import { fireEvent, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SectionRenderProps, StoreContext } from '../../../types';

// The standard header and the smart search app: off = the stored header,
// byte for byte; on = its search link opens the search panel.

const harness = vi.hoisted(() => ({ sheet: null as Record<string, unknown> | null }));

vi.mock('next-intl', () => ({
  useTranslations: (ns?: string) => (k: string) => (ns ? `${ns}.${k}` : k),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }));
vi.mock('./HeaderBarMobileMenu.client', () => ({ HeaderBarMobileMenu: () => <i data-stub="mobile-menu" /> }));
vi.mock('./HeaderBarDesktopNav.client', () => ({ HeaderBarDesktopNav: () => <i data-stub="desktop-nav" /> }));
vi.mock('./ActiveLink.client', () => ({
  ActiveLink: ({ href, children }: { href: string; children?: React.ReactNode }) => (
    <a data-stub="active-link" href={href}>
      {children}
    </a>
  ),
}));
vi.mock('./HeaderLocaleControl.client', () => ({ HeaderLocaleControl: () => <i data-stub="locale-switcher" /> }));
vi.mock('./HeaderCartButton.client', () => ({ HeaderCartButton: () => <i data-stub="cart" /> }));
vi.mock('./BlurOnNavigate.client', () => ({ BlurOnNavigate: () => null }));
vi.mock('@/components/search/lazySearch', () => ({
  SearchDropdownLazy: () => null,
  SearchSheetLazy: (props: Record<string, unknown>) => {
    harness.sheet = props;
    return <div data-stub="sheet" />;
  },
  preloadSearchPanel: () => undefined,
  preloadSearchPanelWhenIdle: () => () => undefined,
}));

import { resetSuggestOffForTest } from '@/lib/smartSearch/suggest';
import type { StorefrontApps } from '@/lib/storeApps';
import { headerBarSection } from './HeaderBar';

const HeaderBar = headerBarSection.Component;

const ctx = (apps?: StorefrontApps | null): StoreContext => ({
  storeName: 'Demo Store',
  logoUrl: '/uploads/stores/logo.png',
  primaryLocale: 'en',
  secondaryLocales: ['ar'],
  pages: [{ slug: 'about', translations: [{ locale: 'en', title: 'About' }] }],
  ...(apps === undefined ? {} : { apps: apps as StorefrontApps }),
});
const props = (apps?: StorefrontApps | null, over: Partial<SectionRenderProps> = {}): SectionRenderProps => ({
  settings: {},
  content: { items: [{ label: 'Shop', url: '/products' }, { label: 'Bags', url: '/collections/bags' }] },
  locale: 'en',
  primaryLocale: 'en',
  storeSlug: 'demo',
  storeContext: ctx(apps),
  ...over,
});
const html = (apps?: StorefrontApps | null, over: Partial<SectionRenderProps> = {}) => renderToStaticMarkup(<HeaderBar {...props(apps, over)} />);
const searchLink = (markup: string) => markup.match(/<a[^>]*aria-label="common\.search"[^>]*>/)?.[0] ?? '';

beforeEach(() => {
  window.sessionStorage.clear();
  resetSuggestOffForTest();
  harness.sheet = null;
});

describe('header-bar search with the smart search app off', () => {
  it('is the stored header whatever the apps block says', () => {
    const before = html();
    for (const apps of [null, {}, { smart_search: { enabled: false } as unknown as StorefrontApps['smart_search'] }, { reviews: { enabled: true } }] as const) {
      expect(html(apps as StorefrontApps | null)).toBe(before);
    }
    expect(before).not.toContain('data-smart-search-host');
    expect(searchLink(before)).toBe(
      '<a aria-label="common.search" class="size-9 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition" href="/products">',
    );
  });
});

describe('header-bar search with the smart search app on', () => {
  const ON: StorefrontApps = { smart_search: { enabled: true } };

  it('the link still leads to the listing (no JavaScript needed) and is the search host; the rest of the header is unchanged', () => {
    const on = html(ON);
    const link = searchLink(on);
    expect(link).toContain('href="/products"');
    expect(link).toContain('data-smart-search-host=""');
    expect(link).toContain('class="size-9 inline-flex items-center justify-center rounded-md hover:bg-black/5 transition"');
    expect(on.replace(link, '')).toBe(html().replace(searchLink(html()), ''));
  });

  it('a click opens the search dialog with the header menu as shortcuts and the locale prefix', () => {
    const { container } = render(<HeaderBar {...props(ON, { locale: 'ar' })} />);
    fireEvent.click(container.querySelector('[data-smart-search-host]')!);
    expect(container.querySelector('[data-stub="sheet"]')).not.toBeNull();
    expect(harness.sheet).toMatchObject({ action: '/ar/products', dir: 'rtl', placeholder: 'product.searchPlaceholder' });
    expect((harness.sheet!.panel as { config: unknown }).config).toMatchObject({
      storeSlug: 'demo',
      locale: 'ar',
      lp: '/ar',
      // The menu's links to collections.
      shortcuts: [{ label: 'Bags', url: '/ar/collections/bags' }],
    });
  });

  it('a header without search shows none', () => {
    expect(html(ON, { settings: { show_search: false } })).not.toContain('common.search');
  });
});
