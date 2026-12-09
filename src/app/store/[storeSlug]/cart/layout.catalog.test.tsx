import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

// Store app `catalog_quote` on the CART layout (plans/namez-business/
// PHASE6-DESIGN.md, section 6.2 W2):
//  - app off: the same single store read, the same output and no header read
//    as before the app existed. The baseline was recorded from the unedited
//    layout.tsx (web commit 134e1b0) with CATALOG_BASELINE_RECORD=1;
//  - app on: a temporary redirect to the request basket, in the visitor's
//    locale / path prefix, and the cart is never rendered.

const BASELINE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/cart-layout-catalog-off-baseline.json');
const RECORD = process.env.CATALOG_BASELINE_RECORD === '1';

const state = {
  store: {} as unknown,
  storeFails: false,
  pathPrefix: undefined as string | undefined,
  locale: null as string | null,
};
/** Every server read of a render: store reads, header reads, prefix reads. */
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
  cookies: async () => {
    calls.push(['cookies']);
    return { get: () => undefined };
  },
  headers: async () => {
    calls.push(['headers']);
    return { get: (name: string) => (name === 'x-locale' ? state.locale : null) };
  },
}));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
vi.mock('@/lib/api', () => ({
  storefront: {
    getStore: async (...args: unknown[]) => {
      calls.push(['getStore', ...args]);
      if (state.storeFails) throw new Error('503');
      return state.store;
    },
  },
}));
vi.mock('@/lib/market.server', () => ({
  getRequestMarket: async () => {
    calls.push(['getRequestMarket']);
    return undefined;
  },
  getRequestPathPrefix: async () => {
    calls.push(['getRequestPathPrefix']);
    return state.pathPrefix;
  },
}));
vi.mock('@/components/cart/FlowMotion', () => ({
  FlowMotionProvider: ({ children }: { children: ReactNode }) => <div data-testid="flow-motion">{children}</div>,
}));

import CartLayout from './layout';

const STORE = { id: 's1', name: 'Demo Store', language_config: { primary_locale: 'sv' } };
const MOTION = { ...STORE, theme_customizations: { motion: { creative: { enabled: true } } } };
const catalog = (store: Record<string, unknown>) => ({ ...store, apps: { catalog_quote: { enabled: true, settings: {} } } });

const SCENARIOS: { name: string; store: unknown; fails?: boolean }[] = [
  { name: 'plain', store: STORE },
  { name: 'motion', store: MOTION },
  { name: 'other-apps', store: { ...STORE, apps: { b2b: { enabled: true }, markets: { enabled: true } } } },
  { name: 'store-read-fails', store: STORE, fails: true },
];

async function render(store: unknown, fails = false) {
  state.store = store;
  state.storeFails = fails;
  calls = [];
  const element = await CartLayout({
    children: <main id="cart-page">cart</main>,
    params: Promise.resolve({ storeSlug: 'demo' }),
  });
  return { html: renderToStaticMarkup(element), calls: JSON.parse(JSON.stringify(calls)) as unknown[][] };
}

type Baseline = Record<string, { html: string; calls: unknown[][] }>;
const baseline = (): Baseline => JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline;

beforeEach(() => {
  state.pathPrefix = undefined;
  state.locale = null;
});

describe.runIf(RECORD)('record the baseline (unedited layout only)', () => {
  it('writes the output and the reads of every scenario', async () => {
    const out: Baseline = {};
    for (const s of SCENARIOS) out[s.name] = await render(s.store, s.fails);
    mkdirSync(dirname(BASELINE_FILE), { recursive: true });
    writeFileSync(BASELINE_FILE, `${JSON.stringify(out, null, 2)}\n`);
    expect(Object.keys(out)).toHaveLength(SCENARIOS.length);
  });
});

describe.skipIf(RECORD)('app off: the layout of before the app', () => {
  it('has a recorded baseline for every scenario', () => {
    expect(existsSync(BASELINE_FILE)).toBe(true);
    expect(Object.keys(baseline()).sort()).toEqual(SCENARIOS.map((s) => s.name).sort());
  });

  it.each(SCENARIOS.map((s) => [s.name, s] as const))('%s: identical output and identical reads', async (_name, s) => {
    const recorded = baseline()[s.name];
    const now = await render(s.store, s.fails);
    expect(now.html).toBe(recorded.html);
    expect(now.calls).toEqual(recorded.calls);
  });

  it('one store read, no header read and no path-prefix read', async () => {
    for (const store of [STORE, MOTION, { ...STORE, apps: { catalog_quote: { enabled: false } } }, { ...STORE, apps: null }]) {
      const { calls: made, html } = await render(store);
      expect(made.filter((c) => c[0] === 'getStore')).toHaveLength(1);
      expect(made.map((c) => c[0])).not.toContain('headers');
      expect(made.map((c) => c[0])).not.toContain('getRequestPathPrefix');
      expect(html).toContain('id="cart-page"');
    }
  });

  it('a failed store read still renders the cart (never a redirect)', async () => {
    const { html } = await render(catalog(STORE), true);
    expect(html).toBe('<main id="cart-page">cart</main>');
  });
});

describe.skipIf(RECORD)('app on: the cart is the request basket', () => {
  it('redirects to the request basket with the same single store read', async () => {
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /request/basket');
    expect(calls.filter((c) => c[0] === 'getStore')).toHaveLength(1);
  });

  it('keeps the locale of the URL', async () => {
    state.locale = 'de';
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /de/request/basket');
  });

  it('keeps the path prefix of a locale-path market (it wins over the locale)', async () => {
    state.pathPrefix = '/de-at';
    state.locale = 'de';
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /de-at/request/basket');
    state.pathPrefix = '';
    await expect(render(catalog(STORE))).rejects.toThrow('REDIRECT /request/basket');
  });

  it('with the motion style on too: still the redirect', async () => {
    await expect(render(catalog(MOTION))).rejects.toThrow('REDIRECT /request/basket');
  });
});
