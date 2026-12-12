import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STORE_APP_KEYS, getStoreApp, isAppEnabled, isStoreAppKey, normalizeStoreApps } from './storeApps';

// Store app `catalog_quote` (plans/namez-business/PHASE6-DESIGN.md, sections
// 1.1 and 6.2 W1): the storefront registry knows the key, in the same order
// as the shared list, and a store without the app behaves exactly as before.

const here = dirname(fileURLToPath(import.meta.url));
// The shared repo is a sibling checkout; without it (a lone checkout of this
// repo) the parity case is skipped, never silently passed.
const SHARED_KEYS_FILE = resolve(here, '../../../multi-stores-shared/src/constants/store-apps.ts');

describe('store app catalog_quote', () => {
  it('is a registered key', () => {
    expect(isStoreAppKey('catalog_quote')).toBe(true);
    // Later apps (M184 `blog`) are appended after it.
    expect(STORE_APP_KEYS.indexOf('catalog_quote')).toBe(STORE_APP_KEYS.indexOf('supplier_sync') + 1);
  });

  it.skipIf(!existsSync(SHARED_KEYS_FILE))('the key list equals the shared list (source of truth), in order', () => {
    const shared = readFileSync(SHARED_KEYS_FILE, 'utf8');
    const block = shared.match(/export const STORE_APP_KEYS = \[([\s\S]*?)\] as const;/);
    expect(block).not.toBeNull();
    const keys = [...block![1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect([...STORE_APP_KEYS]).toEqual(keys);
  });

  it('is off unless the store payload carries it as enabled', () => {
    expect(isAppEnabled(null, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({}, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({ apps: null }, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps(undefined) }, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ supplier_sync: { enabled: true } }) }, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ catalog_quote: { enabled: false } }) }, 'catalog_quote')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ catalog_quote: { enabled: true } }) }, 'catalog_quote')).toBe(true);
  });

  it('carries the public settings of the payload', () => {
    const apps = normalizeStoreApps({ catalog_quote: { enabled: true, settings: { mode: 'catalog', org_number_required: true } } });
    expect(getStoreApp({ apps }, 'catalog_quote')).toEqual({ enabled: true, settings: { mode: 'catalog', org_number_required: true } });
  });

  it('a payload without the app normalizes exactly as before', () => {
    expect(normalizeStoreApps({})).toEqual({});
    expect(normalizeStoreApps({ reviews: { enabled: true } })).toEqual({ reviews: { enabled: true } });
    expect(Object.keys(normalizeStoreApps({ b2b: { enabled: true }, markets: { enabled: true } }))).toEqual(['markets', 'b2b']);
  });
});
