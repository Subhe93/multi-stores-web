// Catalog header (`catalog-header`, store app `catalog_quote`; plans/
// namez-business/PHASE7-DESIGN.md, section 5.2): the header of a store that
// sells by quote request. Centred logo, category menu, search, optional
// account link and the request-basket button. It never renders a cart button
// or a link to the cart or the checkout.
//
// A section of its own: the existing `header-bar` is neither edited nor
// rendered here. Two of its islands (the desktop menu with mega panels, the
// phone menu drawer) are reused as they are.
//
// Server-safe markup: no hook, no state. The interactive parts (search,
// basket button) are islands behind the lazy boundary (./lazyCatalog.tsx), so
// a store without this section never requests their code. The texts come
// from the app's own locale files and reach the islands as props.
//
// Styling: utility classes and inline styles only. A stylesheet imported
// here would be attached to every store page (the theme map is shared).

import Link from 'next/link';
import { User } from 'lucide-react';
import { StoreImage } from '@/components/StoreImage';
import { resolveMediaUrl } from '@/lib/api';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { fill } from '@/lib/quoteRequest/text';
import { menuShortcuts, searchPanelSettings } from '@/lib/smartSearch/options';
import { isSvgSrc } from '@/lib/storeMedia';
import { localizeStoreUrl, storeLocalePrefix } from '@/lib/storeUrl';
import { colorOr, numberOr } from '@/themes/elementStyles';
import { HeaderBarDesktopNav, type DesktopNavItem } from '@/themes/minimal/sections/chrome/HeaderBarDesktopNav.client';
import { HeaderBarMobileMenu, type MobileMenuItem } from '@/themes/minimal/sections/chrome/HeaderBarMobileMenu.client';
import { headerLogoBox, parseLogoFit } from '@/themes/minimal/sections/chrome/headerLogo';
import { parseNavActiveStyle, pillTextColor } from '@/themes/minimal/sections/chrome/navActiveLook';
import { resolveMenuItems, type NavMenuItem, type SectionRenderProps } from '@/themes/types';
import { CatalogBasketButtonLazy, CatalogHeaderSearchLazy } from './lazyCatalog';

interface NavNode {
  label: string;
  url: string;
  open_in_new_tab?: boolean;
  children?: NavNode[];
}

/** The flat, ordered menu (with `parent_id`) as a tree of at most three levels. */
export function catalogNavTree(flat: NavMenuItem[], localePrefix: string, locale: string): NavNode[] {
  const byId = new Map<string, NavNode>();
  for (const it of flat) {
    byId.set(it.id, { label: it.label, url: localizeStoreUrl(it.url, localePrefix, locale), open_in_new_tab: it.open_in_new_tab, children: [] });
  }
  const tops: NavNode[] = [];
  for (const it of flat) {
    const node = byId.get(it.id)!;
    const parent = it.parent_id ? byId.get(it.parent_id) : undefined;
    (parent ? parent.children! : tops).push(node);
  }
  return tops;
}

/** Three equal-weight cells: the logo stays in the middle whatever stands beside it. */
const ROW_COLUMNS = 'minmax(0, 1fr) auto minmax(0, 1fr)';

export function CatalogHeaderSection({ settings, content, locale, primaryLocale, pathPrefix, storeSlug, storeContext, motion }: SectionRenderProps) {
  const ctx = storeContext;
  // The gate: without the app in effect the section outputs nothing at all.
  const app = ctx?.apps?.catalog_quote;
  if (!ctx || !app || app.enabled !== true) return null;

  const labels = loadQuoteLabels(locale);
  const text = labels.header;

  const showSearch = settings.show_search !== false;
  // Off unless switched on: the account area speaks of orders (design N3).
  const showAccount = settings.show_account === true;
  const sticky = settings.sticky_mode === 'none' ? 'relative z-40' : 'sticky top-0 z-40';
  const basketAction = settings.basket_action === 'page' ? 'page' : 'drawer';

  const bg = colorOr(settings.bg_color, 'var(--theme-colors-background)');
  const fg = colorOr(settings.text_color, 'var(--theme-colors-text)');
  const borderColor = colorOr(settings.border_color, 'var(--theme-colors-border)');
  const accent = colorOr(settings.accent_color, 'var(--theme-colors-primary)');
  // Text on the accent colour (a yellow accent needs dark text, not white).
  const onAccent = pillTextColor(accent);
  // The menu may use another colour than the accent: yellow text on a white
  // bar is not readable, a yellow pill with dark text is.
  const menuAccent = colorOr(settings.menu_accent_color, accent);
  const activeVariant = parseNavActiveStyle(settings.active_style ?? 'pill');

  const lp = storeLocalePrefix({ locale, primaryLocale, pathPrefix });
  const homeUrl = lp || '/';
  const navItems = catalogNavTree(resolveMenuItems(ctx, (settings.menu_key as string) || '', locale), lp, locale);
  // On phones the account link lives in the menu drawer, not in the bar.
  const drawerItems: NavNode[] = showAccount ? [...navItems, { label: text.account, url: `${lp}/account` }] : navItems;

  const storeName = ctx.storeName || '';
  const logoUrl = (settings.logo_url as string) || ctx.logoUrl || '';
  const logoBox = headerLogoBox(parseLogoFit(settings.logo_fit ?? 'height'), numberOr(settings.logo_size, 40));
  const notice = typeof content.notice === 'string' ? content.notice.trim() : '';

  // Store app `smart_search`: the instant search panel also needs the store,
  // the link prefix and the main menu entries (its shortcuts). Without the
  // app (or with its suggestions switched off) the search islands get
  // exactly the props of before.
  const panelSettings = searchPanelSettings(ctx.apps);
  const smart =
    panelSettings
      ? {
          storeSlug,
          minChars: panelSettings.minChars,
          locale,
          lp,
          dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const),
          shortcuts: menuShortcuts(navItems),
          accent,
          onAccent,
        }
      : null;
  const search = showSearch
    ? { action: `${lp}/products`, goBase: `${lp}/go`, labels: text, fg, bg, borderColor, ...(smart ? { smart } : {}) }
    : null;

  return (
    <header data-catalog-header="" className={sticky} style={{ backgroundColor: bg, color: fg, borderBottom: `1px solid ${borderColor}` }}>
      {notice ? (
        <p className="m-0 px-4 py-1.5 text-center text-xs font-medium" style={{ backgroundColor: accent, color: onAccent }}>
          {notice}
        </p>
      ) : null}
      <div className="mx-auto w-full px-4 sm:px-6 lg:px-8" style={{ maxWidth: 'var(--theme-container-max)' }}>
        <div className="grid items-center gap-2 h-14 md:h-16" style={{ gridTemplateColumns: ROW_COLUMNS }}>
          {/* Start: menu button (phones), search field (from md). */}
          <div className="flex items-center gap-1 min-w-0 [&>button]:size-11">
            {drawerItems.length > 0 ? (
              <HeaderBarMobileMenu items={drawerItems as MobileMenuItem[]} fg={fg} bg={bg} ariaLabel={text.openMenu} motion={motion} />
            ) : null}
            {search ? <CatalogHeaderSearchLazy mode="field" {...search} /> : null}
          </div>

          {/* Centre: the logo, else the store name. */}
          <Link
            prefetch={false}
            href={homeUrl}
            aria-label={fill(text.home, { store: storeName })}
            className="flex items-center justify-center min-w-0 hover:opacity-80 transition"
            style={{ maxInlineSize: '45vw' }}
          >
            {logoUrl ? (
              <StoreImage
                src={resolveMediaUrl(logoUrl)}
                alt={storeName}
                width={logoBox.width}
                height={logoBox.height}
                sizes={logoBox.sizes}
                loading="eager"
                unoptimized={isSvgSrc(resolveMediaUrl(logoUrl))}
                style={{ ...logoBox.style, maxWidth: '100%' }}
                className={logoBox.className}
              />
            ) : (
              <span className="text-base font-semibold truncate" style={{ fontFamily: 'var(--theme-font-heading)' }}>
                {storeName}
              </span>
            )}
          </Link>

          {/* End: search toggle (phones), account (from md), request basket. */}
          <div className="flex items-center justify-end gap-1 min-w-0">
            {search ? <CatalogHeaderSearchLazy mode="toggle" {...search} /> : null}
            {showAccount ? (
              <Link
                prefetch={false}
                href={`${lp}/account`}
                aria-label={text.account}
                className="hidden md:inline-flex size-11 items-center justify-center rounded-md hover:bg-black/5 transition"
              >
                <User className="size-5" aria-hidden="true" />
              </Link>
            ) : null}
            <CatalogBasketButtonLazy
              storeSlug={storeSlug}
              locale={locale}
              basketHref={`${lp}/request/basket`}
              action={basketAction}
              accent={accent}
              onAccent={onAccent}
              labels={{ header: text, drawer: labels.drawer }}
            />
          </div>
        </div>
      </div>

      {/* Row 2 (from md): the category menu, centred. Its full-width panels
          anchor to the header, so nothing between here and the header may be
          positioned. */}
      {navItems.length > 0 ? (
        <div className="hidden md:block border-t" style={{ borderColor }}>
          <div className="mx-auto w-full px-4 sm:px-6 lg:px-8 flex items-center justify-center h-12" style={{ maxWidth: 'var(--theme-container-max)' }}>
            <HeaderBarDesktopNav
              items={navItems as DesktopNavItem[]}
              bg={bg}
              borderColor={borderColor}
              accent={menuAccent}
              activeVariant={activeVariant}
              motion={motion}
            />
          </div>
        </div>
      ) : null}
    </header>
  );
}
