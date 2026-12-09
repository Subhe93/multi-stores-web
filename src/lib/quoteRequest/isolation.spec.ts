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

/** The five shared files the design allows to know the app (W1 to W5). */
const SHARED = [
  'lib/storeApps.ts',
  'app/store/[storeSlug]/cart/layout.tsx',
  'app/store/[storeSlug]/(checkout)/layout.tsx',
  'lib/productJsonLd.ts',
  'app/store/[storeSlug]/products/[slug]/page.tsx',
];

// (`QuoteRequest` alone is not a mark: the cart price quote has a type of that name.)
const MENTION = /catalog_quote|quoteRequest\/|QuoteRequestForm|catalogMode|AddToRequest|RequestBasket|ms-quote-basket|\/request\/(basket|sent)/;

describe('who knows the app', () => {
  it('outside its own folders, exactly the five shared files of the design mention it', () => {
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
      'lib/api.ts',
      'proxy.ts',
    ];
    for (const path of untouched) {
      const file = ALL.find((f) => f.path === path);
      expect(file, path).toBeDefined();
      expect(MENTION.test(file!.text), path).toBe(false);
    }
    for (const file of ALL.filter((f) => f.path.startsWith('i18n/messages/') || f.path.startsWith('themes/'))) {
      expect(MENTION.test(file.text), file.path).toBe(false);
    }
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

describe('inside the app', () => {
  const own = ALL.filter((f) => isOwn(f.path) && !isTest(f.path));

  it('never touches the shopping cart', () => {
    for (const file of own) {
      expect(file.text, file.path).not.toMatch(/useCart|guestCart|guest_cart|CartProvider|@\/components\/cart\//);
    }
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
