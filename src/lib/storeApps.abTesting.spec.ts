import { describe, expect, it } from 'vitest';
import { AB_TESTING_APP_KEY } from '@multi-stores/core/ab-testing';
import { STORE_APP_KEYS, isAppEnabled, isStoreAppKey, normalizeStoreApps } from './storeApps';

// M181: the storefront registry knows the `ab_testing` app, under the same
// key the shared module and the API use.
describe('store app ab_testing', () => {
  it('is a registered key, equal to the shared constant', () => {
    expect(AB_TESTING_APP_KEY).toBe('ab_testing');
    expect(isStoreAppKey(AB_TESTING_APP_KEY)).toBe(true);
    expect(STORE_APP_KEYS).toContain('ab_testing');
  });

  it('is off unless the store payload carries it as enabled', () => {
    expect(isAppEnabled({ apps: normalizeStoreApps(undefined) }, 'ab_testing')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ reviews: { enabled: true } }) }, 'ab_testing')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ ab_testing: { enabled: false } }) }, 'ab_testing')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ ab_testing: { enabled: true } }) }, 'ab_testing')).toBe(true);
  });

  it('a payload without the app normalizes exactly as before', () => {
    expect(normalizeStoreApps({ reviews: { enabled: true } })).toEqual({ reviews: { enabled: true } });
  });
});
