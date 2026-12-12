import { describe, expect, it } from 'vitest';
import { isAppEnabled, normalizeStoreApps, STORE_APP_KEYS } from './storeApps';

// M184: the blog is a store app (off by default).
describe('blog store app', () => {
  it('is a known key, enabled only when the payload says so', () => {
    expect(STORE_APP_KEYS).toContain('blog');
    expect(isAppEnabled({ apps: normalizeStoreApps({ blog: { enabled: true } }) }, 'blog')).toBe(true);
    expect(isAppEnabled({ apps: normalizeStoreApps({ blog: { enabled: false } }) }, 'blog')).toBe(false);
    expect(isAppEnabled({ apps: null }, 'blog')).toBe(false);
  });
});
