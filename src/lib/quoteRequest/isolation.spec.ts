import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Isolation of the `catalog_quote` store app in the storefront (plans/
// namez-business/PHASE6-DESIGN.md, sections 6.1, 6.2 and 10). Static scans of
// the source tree: which shared files know the app, what they import from it,
// and that the cart, the providers, the store layout and the theme code do
// not know it at all.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const posix = (p: string) => p.split(sep).join('/');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|json|css|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

const ALL = walk(SRC).map((full) => ({ path: posix(relative(SRC, full)), text: readFileSync(full, 'utf8') }));
const isTest = (path: string) => /\.(spec|test)\.tsx?$/.test(path) || path.includes('/__fixtures__/') || path.startsWith('test/');

/** Folders and files that ARE the app. */
const OWN = [/^lib\/quoteRequest\//, /^components\/quoteRequest\//, /^i18n\/quoteRequest\//, /^app\/store\/\[storeSlug\]\/request\//];
const isOwn = (path: string) => OWN.some((re) => re.test(path));

/**
 * The shared files the designs allow to know the app: the five of phase 6
 * (W1 to W5) and, since phase 7, the theme's section map, which imports the
 * one map of the app's sections (PHASE7-DESIGN.md, S2).
 */
const SHARED = [
  'lib/storeApps.ts',
  'app/store/[storeSlug]/cart/layout.tsx',
  'app/store/[storeSlug]/(checkout)/layout.tsx',
  'lib/productJsonLd.ts',
  'app/store/[storeSlug]/products/[slug]/page.tsx',
  'themes/minimal/theme.ts',
];

// (`QuoteRequest` alone is not a mark: the cart price quote has a type of that name.)
const MENTION = /catalog_quote|quoteRequest\/|QuoteRequestForm|catalogMode|AddToRequest|RequestBasket|ms-quote-basket|\/request\/(basket|sent)/;

describe('who knows the app', () => {
  it('outside its own folders, exactly the shared files of the designs mention it', () => {
    const knowing = ALL.filter((f) => !isOwn(f.path) && !isTest(f.path) && MENTION.test(f.text)).map((f) => f.path).sort();
    expect(knowing).toEqual([...SHARED].sort());
  });

  it('each shared file imports only what the design lists', () => {
    const imports = (path: string) => {
      const text = ALL.find((f) => f.path === path)!.text;
      return [...text.matchAll(/from '(@\/(?:lib|components)\/quoteRequest\/[^']+)'/g)].map((m) => m[1]);
    };
    expect(imports('lib/storeApps.ts')).toEqual([]);
    expect(imports('lib/productJsonLd.ts')).toEqual([]);
    expect(imports('app/store/[storeSlug]/cart/layout.tsx')).toEqual(['@/lib/quoteRequest/redirect']);
    expect(imports('app/store/[storeSlug]/(checkout)/layout.tsx')).toEqual(['@/lib/quoteRequest/redirect']);
    expect(imports('app/store/[storeSlug]/products/[slug]/page.tsx')).toEqual(['@/components/quoteRequest/AddToRequestSlot']);
    expect(imports('themes/minimal/theme.ts')).toEqual(['@/components/quoteRequest/sections/registry']);
  });

  it('the theme map: one import and one spread of the sections, nothing else of the app', () => {
    const theme = ALL.find((f) => f.path === 'themes/minimal/theme.ts')!.text;
    expect(theme.match(/catalogQuoteSections/g)).toHaveLength(2);
    expect(theme).toContain("import { catalogQuoteSections } from '@/components/quoteRequest/sections/registry';");
    expect(theme).toContain('    ...catalogQuoteSections,');
    expect(theme.match(/quoteRequest\//g)).toHaveLength(1);
  });

  it('the files the design says are not edited do not mention it', () => {
    const untouched = [
      'hooks/useCart.ts',
      'lib/guestCart.ts',
      'components/providers/StoreProviders.tsx',
      'app/store/[storeSlug]/layout.tsx',
      'app/store/[storeSlug]/cart/page.tsx',
      'components/cart/CartDrawer.tsx',
      'themes/SectionRenderer.tsx',
      'themes/minimal/sections/product/blocks/productBlocks.client.tsx',
      'themes/minimal/sections/product/blocks/productBlockKeys.ts',
      'themes/minimal/sections/chrome/HeaderBar.tsx',
      'components/product/ProductDetailClient.tsx',
      'components/product/state/ProductPageState.tsx',
      'lib/productCard/settings.ts',
      'components/product/card/ProductCardEnhanced.tsx',
      'lib/api.ts',
      'proxy.ts',
    ];
    for (const path of untouched) {
      const file = ALL.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(MENTION.test(file!.text), path).toBe(false);
    }
    // Every other theme file (the renderer, the types, the block maps, the
    // other themes) still does not know the app. Spec files are not shipped.
    for (const file of ALL.filter((f) => f.path.startsWith('i18n/messages/') || f.path.startsWith('themes/'))) {
      if (file.path === 'themes/minimal/theme.ts' || isTest(file.path)) continue;
      expect(MENTION.test(file.text), file.path).toBe(false);
    }
    // The optional schema field is typed by the app-key union, not by this app.
    const types = ALL.find((f) => f.path === 'themes/types.ts')!.text;
    expect(types.match(/requiresApp/g)).toHaveLength(1);
    expect(types).toContain('  requiresApp?: StoreAppKey;');
  });
});

describe('the product page carries no code of the app', () => {
  const text = (path: string) => ALL.find((f) => f.path === path)!.text.replace(/\r\n/g, '\n');

  it('the slot reaches the client bar through the lazy boundary only', () => {
    const slot = text('components/quoteRequest/AddToRequestSlot.tsx');
    // A type import is erased; a value import would put the bar into the page's JavaScript.
    expect(slot).toContain("import type { RequestBarVariant } from './AddToRequestBar';");
    expect(slot.match(/from '\.\/AddToRequestBar'/g)).toHaveLength(1);
    expect(slot).toContain("import { AddToRequestLazy } from './AddToRequestLazy';");
    expect(slot).not.toMatch(/<AddToRequestBar\b/);
    // No server file of the app imports a client component of it by value, except through the boundary.
    for (const file of ALL.filter((f) => isOwn(f.path) && !isTest(f.path) && f.path.startsWith('components/quoteRequest/') && !/^'use client';/.test(f.text))) {
      expect(file.text, file.path).not.toMatch(/import \{[^}]*\} from '\.\/(AddToRequestBar|RequestBasketDrawer|QuantityField)'/);
    }
  });

  it('the boundary is a client file that holds one dynamic import and nothing else of the app', () => {
    const lazy = text('components/quoteRequest/AddToRequestLazy.tsx');
    expect(lazy.startsWith("'use client';")).toBe(true);
    const imports = [...lazy.matchAll(/^import .*$/gm)].map((m) => m[0]);
    expect(imports).toEqual(["import dynamic from 'next/dynamic';"]);
    expect(lazy).toContain("dynamic(() => import('./AddToRequestBar').then((m) => m.AddToRequestBar))");
    // No basket key, no label, no store code in the file a product page loads.
    expect(lazy).not.toMatch(/basketStore|ms-quote-basket|labels|useQuoteBasket/);
  });
});

describe('what the shared edits may do', () => {
  const text = (path: string) => ALL.find((f) => f.path === path)!.text.replace(/\r\n/g, '\n');

  it('cart layout: still one store read; the redirect helper is awaited only inside the app branch', () => {
    const cart = text('app/store/[storeSlug]/cart/layout.tsx');
    const layout = cart.slice(cart.indexOf('export default async function CartLayout'));
    expect(layout.match(/storefront\.getStore\(/g)).toHaveLength(1);
    expect(layout.match(/catalogBasketRedirect\(/g)).toHaveLength(1);
    expect(layout).toContain('if (catalog) redirect(await catalogBasketRedirect());');
    expect(layout).not.toMatch(/headers\(|cookies\(|getRequestPathPrefix\(/);
  });

  it('checkout layout: no store read added; the redirect helper is awaited only inside the app branch', () => {
    const checkout = text('app/store/[storeSlug]/(checkout)/layout.tsx');
    const layout = checkout.slice(checkout.indexOf('export default async function CheckoutLayout'), checkout.indexOf('const robots'));
    expect(layout.match(/storefront\.getStore\(/g)).toHaveLength(1);
    expect(layout.match(/catalogBasketRedirect\(/g)).toHaveLength(1);
    expect(layout).toContain("if (isAppEnabled(store, 'catalog_quote')) redirect(await catalogBasketRedirect());");
  });

  it('product page: one property read, one spread, two guarded slots, no read of the app', () => {
    const page = text('app/store/[storeSlug]/products/[slug]/page.tsx');
    expect(page.match(/isAppEnabled\(storeData, 'catalog_quote'\)/g)).toHaveLength(1);
    expect(page).toContain("const catalogOn = isAppEnabled(storeData, 'catalog_quote');");
    expect(page.match(/\.\.\.\(catalogOn \? \{ catalogMode: true \} : null\)/g)).toHaveLength(1);
    expect(page.match(/\{catalogOn && \(/g)).toHaveLength(2);
    expect(page.match(/<AddToRequestSlot /g)).toHaveLength(2);
    // Every use of the flag is one of the four above.
    expect(page.match(/catalogOn/g)).toHaveLength(4);
    // The Promise.all of the page reads still holds its six reads.
    const reads = page.slice(page.indexOf('await Promise.all(['), page.indexOf('storeCurrency = storeData?.currency'));
    expect(reads).not.toMatch(/catalog|quote/i);
  });

  it('JSON-LD: the catalog branch is taken only for the literal true', () => {
    const ld = text('lib/productJsonLd.ts');
    expect(ld.match(/catalogMode/g)).toHaveLength(2);
    expect(ld).toContain('if (input.catalogMode === true) {');
  });
});

describe('the card prefix and the code page stay outside the app', () => {
  const text = (path: string) => ALL.find((f) => f.path === path)!.text.replace(/\r\n/g, '\n');

  it('the shared card gained one optional key and one conditional element, nothing of the app', () => {
    const settings = text('lib/productCard/settings.ts');
    const card = text('components/product/card/ProductCardEnhanced.tsx');
    expect(settings.match(/price_prefix/g)).toHaveLength(4);
    expect(settings).toContain("    ...(stored.price_prefix === 'from' ? { price_prefix: 'from' as const } : null),");
    expect(card.match(/price_prefix/g)).toHaveLength(1);
    expect(card).toContain(`{settings.price_prefix === 'from' ? <span className="pcard-price-from">{tList('priceFrom')} </span> : null}`);
    // The word comes from the existing listing text; no band maths and no app setting in the card.
    expect(card).toContain("const tList = useTranslations('listing');");
    for (const file of [settings, card]) expect(file).not.toMatch(/quote|tier|supplierGo|useStoreApp/i);
    // The classic card is not touched by the prefix.
    expect(text('components/product/ProductCard.tsx')).not.toMatch(/price_prefix|pcard-price-from/);
  });

  it('the code page and its helpers belong to the supplier app and do not know this one', () => {
    const files = ALL.filter((f) => f.path.startsWith('lib/supplierGo/') || f.path.startsWith('app/store/[storeSlug]/go/'));
    expect(files.filter((f) => !isTest(f.path)).map((f) => f.path).sort()).toEqual([
      'app/store/[storeSlug]/go/[code]/page.tsx',
      'lib/supplierGo/api.ts',
      'lib/supplierGo/code.ts',
      'lib/supplierGo/go.ts',
      'lib/supplierGo/useSupplierFacts.ts',
    ]);
    for (const file of files.filter((f) => !isTest(f.path))) expect(MENTION.test(file.text), file.path).toBe(false);
    const page = text('app/store/[storeSlug]/go/[code]/page.tsx');
    expect(page).toContain("if (!store || !isAppEnabled(store, 'supplier_sync')) notFound();");
    // The app gate stands before the one read of the code.
    expect(page.indexOf("isAppEnabled(store, 'supplier_sync')")).toBeLessThan(page.indexOf('await fetchSupplierGo('));
    expect(page.match(/fetchSupplierGo\(/g)).toHaveLength(1);
    // Only GET reads of the two public supplier routes, without credentials.
    const api = text('lib/supplierGo/api.ts');
    const lookup = text('lib/supplierGo/go.ts');
    for (const source of [api, lookup]) {
      expect(source.match(/\bfetch\(/g)).toHaveLength(1);
      expect(source).not.toMatch(/POST|PUT|PATCH|DELETE|Authorization|credentials: /);
    }
    // The code lookup uses the server cache: the code page is its only
    // importer, and the browser read (`api.ts`) stays free of server code.
    expect(api).not.toMatch(/next\/cache|unstable_cache|\.\/go'/);
    const importers = ALL.filter((f) => !isTest(f.path) && /supplierGo\/go'|from '\.\/go'/.test(f.text)).map((f) => f.path);
    expect(importers).toEqual(['app/store/[storeSlug]/go/[code]/page.tsx']);
    expect(page).not.toMatch(/^'use client'/);
    // Outside the app and these files, nothing of the storefront reads or links to the code page.
    const others = ALL.filter((f) => !isOwn(f.path) && !isTest(f.path) && !files.includes(f) && /supplierGo|supplier\/go\//.test(f.text)).map((f) => f.path);
    expect(others).toEqual([]);
  });
});

describe('inside the app', () => {
  const own =ALL.filter((f) => isOwn(f.path) && !isTest(f.path));

  it('never touches the shopping cart', () => {
    // One exception since phase 7: `lib/quoteRequest/storeKey.ts` reads the
    // store id the cart context holds (the product blocks get no store
    // payload). It reads that single value and nothing else.
    const KEY_FILE = 'lib/quoteRequest/storeKey.ts';
    for (const file of own) {
      if (file.path === KEY_FILE) continue;
      expect(file.text, file.path).not.toMatch(/useCart|guestCart|guest_cart|CartProvider|@\/components\/cart\//);
    }
    const key = own.find((f) => f.path === KEY_FILE)!.text.replace(/\r\n/g, '\n');
    const code = key.replace(/^\s*\/\/.*$/gm, '');
    expect(code.match(/useCart/g)).toHaveLength(3);
    expect(code).toContain("import { useCart } from '@/hooks/useCart';");
    expect(code).toContain('const { storeId } = useCart();');
    expect(code).not.toMatch(/guestCart|guest_cart|CartProvider|addItem|items|coupon/i);
  });

  it('the locale files are imported by the server-side label loader only', () => {
    const importers = ALL.filter((f) => !isTest(f.path) && /from '@\/i18n\/quoteRequest\/(?!en\.json')/.test(f.text)).map((f) => f.path);
    expect(importers).toEqual(['lib/quoteRequest/labels.ts']);
    // Client components take the texts as props and never load them.
    for (const file of own.filter((f) => /^'use client';/.test(f.text))) {
      expect(file.text, file.path).not.toContain('quoteRequest/labels');
      expect(file.text, file.path).not.toMatch(/import (?!type )[^;]*from '@\/i18n\/quoteRequest\//);
    }
  });

  it('the product blocks: definitions reach the client code through the lazy boundary only', () => {
    const text = (path: string) => own.find((f) => f.path === path)!.text.replace(/\r\n/g, '\n');
    const registry = text('components/quoteRequest/sections/registry.ts');
    const wrappers = text('components/quoteRequest/sections/CatalogSections.tsx');
    const lazy = text('components/quoteRequest/sections/lazyCatalog.tsx');
    const header = text('components/quoteRequest/sections/CatalogHeader.tsx');
    // Server-safe files: no client directive, no value import of a block.
    for (const file of [registry, wrappers, header]) {
      expect(file.startsWith("'use client'")).toBe(false);
      expect(file).not.toMatch(/from '\.\/(Catalog\w+\.client|catalogSections\.client|catalogHeader\.client|gridStore|catalogShared)'/);
    }
    expect([...registry.matchAll(/^import (?!type ).*$/gm)].map((m) => m[0])).toEqual([
      "import { CatalogHeaderSection } from './CatalogHeader';",
      "import { CatalogFactsSection, CatalogGridSection, CatalogTiersSection, CatalogVersionsSection } from './CatalogSections';",
    ]);
    expect([...wrappers.matchAll(/^import (?!type ).*$/gm)].map((m) => m[0])).toEqual([
      "import { loadQuoteLabels } from '@/lib/quoteRequest/labels';",
      "import { CatalogFactsLazy, CatalogGridLazy, CatalogTiersLazy, CatalogVersionsLazy } from './lazyCatalog';",
    ]);
    // The whole product never crosses the boundary: the blocks read the page state.
    expect(wrappers).not.toMatch(/product=\{|\{\.\.\.props\}/);
    // The boundary: dynamic imports of the one grouped module, nothing else.
    expect(lazy.startsWith("'use client';")).toBe(true);
    expect([...lazy.matchAll(/^import .*$/gm)].map((m) => m[0])).toEqual(["import dynamic from 'next/dynamic';"]);
    expect(lazy.match(/import\('\.\/catalogSections\.client'\)/g)).toHaveLength(4);
    // The header islands are a second module: a catalog store loads them on
    // every page, the grid only on product pages.
    expect(lazy.match(/import\('\.\/catalogHeader\.client'\)/g)).toHaveLength(2);
    expect(lazy.match(/import\(/g)).toHaveLength(6);
    expect(lazy).not.toMatch(/basketStore|labels|useQuoteBasket|quote-bands/);
    // Each block gates itself on the app before anything else is rendered.
    for (const name of ['CatalogGrid', 'CatalogTierTable', 'CatalogFacts', 'CatalogVersions']) {
      const block = text(`components/quoteRequest/sections/${name}.client.tsx`);
      expect(block, name).toContain("const app = useStoreApp('catalog_quote');");
      expect(block, name).toContain('if (!app) return null;');
    }
  });

  it('the catalog header: its own section, gated, without any cart code', () => {
    const text = (path: string) => own.find((f) => f.path === path)!.text.replace(/\r\n/g, '\n');
    const header = text('components/quoteRequest/sections/CatalogHeader.tsx');
    // Comments may say "no cart button"; the code may not hold the word.
    const code = (source: string) => source.replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    // The gate stands before anything is read or rendered.
    expect(header).toContain('const app = ctx?.apps?.catalog_quote;');
    expect(header).toContain('if (!ctx || !app || app.enabled !== true) return null;');
    expect(header.indexOf('return null;')).toBeLessThan(header.indexOf('loadQuoteLabels(locale)'));
    // Server-safe markup: no hook and no stylesheet (a stylesheet imported
    // here would be attached to every store page through the theme map).
    expect(code(header)).not.toMatch(/\buse[A-Z]\w*\(/);
    expect(header).not.toMatch(/import '[^']+\.css'/);
    // From the existing header only the two menu islands and two pure helpers
    // are reused; the header bar itself and its cart button never.
    const chrome = [...header.matchAll(/from '@\/themes\/minimal\/sections\/chrome\/([^']+)'/g)].map((m) => m[1]).sort();
    expect(chrome).toEqual(['HeaderBarDesktopNav.client', 'HeaderBarMobileMenu.client', 'headerLogo', 'navActiveLook']);
    // The islands are reached through the lazy boundary only.
    expect(header).toContain("import { CatalogBasketButtonLazy, CatalogHeaderSearchLazy } from './lazyCatalog';");
    const islands = ['CatalogHeaderSearch', 'CatalogBasketButton'].map((name) => text(`components/quoteRequest/sections/${name}.client.tsx`));
    for (const island of islands) {
      expect(island.startsWith("'use client';")).toBe(true);
      expect(island).toContain("const app = useStoreApp('catalog_quote');");
      expect(island).toContain('if (!app) return null;');
    }
    // No cart: no link, no component, no hook, no icon of it in the code.
    for (const source of [header, ...islands]) {
      expect(code(source)).not.toMatch(/cart|checkout|ShoppingBag|ShoppingCart/i);
    }
    // The code search knows the supplier app by its switch only and asks nothing itself.
    expect(islands[0]).toContain("useStoreApp('supplier_sync')");
    expect(islands[0]).toContain("import { looksLikeArticleCode } from '@/lib/supplierGo/code';");
    expect(islands[0]).not.toMatch(/\bfetch\(/);
  });

  it('the band maths comes from the shared package only', () => {
    const importers = own.filter((f) => f.text.includes('@multi-stores/core/quote-bands')).map((f) => f.path).sort();
    expect(importers).toEqual(['lib/quoteRequest/bands.ts', 'lib/quoteRequest/settings.ts']);
    // No file of the app computes a discount itself.
    for (const file of own) {
      expect(file.text, file.path).not.toMatch(/1 - \w*pct|pct \/ 100|\* ?\(100 - /i);
    }
    // No shared file of the storefront imports the band module.
    const outside = ALL.filter((f) => !isOwn(f.path) && !isTest(f.path) && f.text.includes('quote-bands')).map((f) => f.path);
    expect(outside).toEqual([]);
  });

  it('talks to the two public routes of the app only, and sends no price', () => {
    const api = own.find((f) => f.path === 'lib/quoteRequest/api.ts')!.text;
    expect(api).toContain('/quote-requests');
    expect(api).not.toMatch(/\/orders|\/payments|\/cart|Authorization|credentials/);
    for (const file of own.filter((f) => f.path !== 'lib/quoteRequest/api.ts')) {
      expect(file.text, file.path).not.toMatch(/\bfetch\(/);
    }
    const input = api.slice(api.indexOf('export interface QuoteLineInput'), api.indexOf('export interface QuotePreviewLine'));
    expect(input.replace(/\s+/g, ' ')).toBe('export interface QuoteLineInput { variant_id: string; quantity: number; } ');
  });

  it('writes no log line (personal data never reaches the console)', () => {
    for (const file of own) expect(file.text, file.path).not.toMatch(/console\.(log|info|warn|error|debug)/);
  });
});
