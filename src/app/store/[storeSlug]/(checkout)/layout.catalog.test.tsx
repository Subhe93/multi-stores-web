import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// Store app `catalog_quote` on the CHECKOUT layout (plans/namez-business/
// PHASE6-DESIGN.md, section 6.2 W3):
//  - app off: the same reads and the same markup as before the app existed.
//    The baseline was recorded from the unedited layout.tsx (web commit
//    134e1b0) with CATALOG_BASELINE_RECORD=1; the tests below only read it;
//  - app on: a temporary redirect to the request basket before anything of
//    the checkout is rendered, with no read added.
// Client components of the layout are replaced by markers that print the
// props they were given, so a changed prop would show as changed markup.

const BASELINE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/checkout-layout-catalog-off-baseline.json');
const RECORD = process.env.CATALOG_BASELINE_RECORD === '1';

const state = {
  store: {} as unknown,
  pathPrefix: undefined as string | undefined,
  locale: null as string | null,
};
/** Every server read of a render, in call order. */
let calls: unknown[][] = [];

vi.mock('next/navigation', () => ({
  redirect: (href: string) => {
    throw new Error(`REDIRECT ${href}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({
    get: (name: string) => (name === 'x-locale' ? state.locale : name === 'host' ? 'demo.example.com' : null),
  }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children, locale }: { children: ReactNode; locale: string }) => <div data-intl={locale}>{children}</div>,
}));
vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  getTranslations: async () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async (...args: unknown[]) => {
      calls.push(['getStore', ...args]);
      return state.store;
    },
  },
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => {
    calls.push(['getRequestMarket']);
    return undefined;
  },
  getRequestNoindex: async () => {
    calls.push(['getRequestNoindex']);
    return false;
  },
  getRequestPathCountry: async () => {
    calls.push(['getRequestPathCountry']);
    return null;
  },
  getRequestPathPrefix: async () => {
    calls.push(['getRequestPathPrefix']);
    return state.pathPrefix;
  },
}));
vi.mock('@/components/providers/StoreProviders', () => ({
  StoreProviders: ({ children, ...props }: { children: ReactNode }) => (
    <div data-testid="store-providers" data-props={JSON.stringify(props)}>
      {children}
    </div>
  ),
}));
vi.mock('@/components/layout/FocusedHeader', () => ({ FocusedHeader: () => <div data-testid="focused-header" /> }));
vi.mock('@/components/layout/MarketPreviewBanner', () => ({ MarketPreviewBanner: () => <div data-testid="preview-banner" /> }));
vi.mock('@/components/tracking/CookieSettingsLink', () => ({ CookieSettingsLink: () => <span data-testid="cookie-link" /> }));
vi.mock('@/components/cart/FlowMotion', () => ({
  FlowMotionProvider: ({ children }: { children: ReactNode }) => <div data-testid="flow-motion">{children}</div>,
}));

import CheckoutLayout from './layout';

const STORE = {
  id: 's1',
  name: 'Demo Store',
  currency: 'SEK',
  language_config: { primary_locale: 'sv', secondary_locales: ['en'] },
  theme: { primaryColor: '#123456' },
};
const catalog = (store: Record<string, unknown>) => ({ ...store, apps: { catalog_quote: { enabled: true, settings: {} } } });

const SCENARIOS: { name: string; store: unknown }[] = [
  { name: 'plain', store: STORE },
  { name: 'logo', store: { ...STORE, logo_url: '/uploads/logo.png' } },
  { name: 'b2b', store: { ...STORE, apps: { b2b: { enabled: true, settings: {} } } } },
  { name: 'motion', store: { ...STORE, theme_customizations: { motion: { creative: { enabled: true } } } } },
];

async function render(store: unknown) {
  state.store = store;
  calls = [];
  const element = await CheckoutLayout({
    children: <section id="checkout-page">checkout</section>,
    params: Promise.resolve({ storeSlug: 'demo' }),
  });
  // The footer prints the current year.
  const html = renderToStaticMarkup(element).replace(/© \d{4}/, '© YEAR');
  return { html, calls: JSON.parse(JSON.stringify(calls)) as unknown[][] };
}

type Baseline = Record<string, { html: string; calls: unknown[][] }>;
const baseline = (): Baseline => JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline;

beforeEach(() => {
  state.pathPrefix = undefined;
  state.locale = null;
});

describe.runIf(RECORD)('record the baseline (unedited layout only)', () => {
  it('writes the markup and the reads of every scenario', async () => {
    const out: Baseline = {};
    for (const s of SCENARIOS) out[s.name] = await render(s.store);
    mkdirSync(dirname(BASELINE_FILE), { recursive: true });
    writeFileSync(BASELINE_FILE, `${JSON.stringify(out, null, 2)}\n`);
    expect(Object.keys(out)).toHaveLength(SCENARIOS.length);
  });
});

describe.skipIf(RECORD)('app off: the checkout of before the app', () => {
  it('has a recorded baseline for every scenario', () => {
    expect(existsSync(BASELINE_FILE)).toBe(true);
    expect(Object.keys(baseline()).sort()).toEqual(SCENARIOS.map((s) => s.name).sort());
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: identical markup and identical reads', async (_name, s) => {
    const recorded = baseline()[s.name];
    const now = await render(s.store);
    expect(now.html).toBe(recorded.html);
    expect(now.calls).toEqual(recorded.calls);
    expect(now.html).toContain('id="checkout-page"');
  });

  it('a disabled or malformed app entry is the plain checkout', async () => {
    const plain = await render(STORE);
    for (const apps of [{ catalog_quote: { enabled: false } }, { catalog_quote: true }]) {
      const now = await render({ ...STORE, apps });
      expect(now.html).toBe(plain.html);
      expect(now.calls).toEqual(plain.calls);
    }
  });
});

describe.skipIf(RECORD)('app on: the checkout is the request basket', () => {
  it('redirects before the checkout renders, with one store read and nothing after it', async () => {
    const off = await render(STORE);
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /request/basket');
    expect(calls.filter((c) => c[0] === 'getStore')).toHaveLength(1);
    // Reads up to the store read are the ones of every store; the only read
    // after it is the path prefix of the redirect target.
    const upToStore = off.calls.slice(0, off.calls.findIndex((c) => c[0] === 'getStore') + 1);
    expect(JSON.parse(JSON.stringify(calls))).toEqual([...upToStore, ['getRequestPathPrefix']]);
  });

  it('keeps the locale of the URL and the path prefix of a locale-path market', async () => {
    state.locale = 'en';
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /en/request/basket');
    state.pathPrefix = '/de-at';
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /de-at/request/basket');
  });
});
