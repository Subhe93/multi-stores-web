import { describe, expect, it } from 'vitest';
import { PRODUCT_CONTENT_APP_KEY } from '@multi-stores/core/product-content';
import { STORE_APP_KEYS, isAppEnabled, isStoreAppKey, normalizeStoreApps } from './storeApps';

// M180: the storefront registry knows the `product_content` app, under the
// same key the shared module and the API use.
describe('store app product_content', () => {
  it('is a registered key, equal to the shared constant', () => {
    expect(PRODUCT_CONTENT_APP_KEY).toBe('product_content');
    expect(isStoreAppKey(PRODUCT_CONTENT_APP_KEY)).toBe(true);
    expect(STORE_APP_KEYS).toContain('product_content');
  });

  it('is off unless the store payload carries it as enabled', () => {
    expect(isAppEnabled({ apps: normalizeStoreApps(undefined) }, 'product_content')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ reviews: { enabled: true } }) }, 'product_content')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ product_content: { enabled: false } }) }, 'product_content')).toBe(false);
    expect(isAppEnabled({ apps: normalizeStoreApps({ product_content: { enabled: true } }) }, 'product_content')).toBe(true);
  });

  it('a payload without the app normalizes exactly as before', () => {
    expect(normalizeStoreApps({ reviews: { enabled: true } })).toEqual({ reviews: { enabled: true } });
  });
});
