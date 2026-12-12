import { describe, expect, it } from 'vitest';
import { normalizeCheckoutSettings } from './checkoutSettings';
import { focusRedirectTarget, focusRouteKind } from './focusedStorefront';

// M184 D14: the blog is browsing content; a focused storefront sends it to the external site.

const SITE = 'https://mollstrands.example/';
const settings = normalizeCheckoutSettings({ external_site_url: SITE, external_focus: true });

describe('focused storefront and the blog', () => {
  it.each(['/blog', '/blog/', '/blog/hej', '/blog/category/nyheter', '/blog/tag/red', '/blog/feed', '/blog?s=x', '/Blog'])('%s -> blog', (path) => {
    expect(focusRouteKind(path)).toBe('blog');
  });

  it('every blog URL redirects to the external site', () => {
    for (const path of ['/blog', '/blog/hej', '/blog/tag/red', '/blog/feed']) {
      expect(focusRedirectTarget({ settings, requestHost: 'mollstrands.shopsdoor.com', gate: 'live', ownerPreview: false, path })).toBe(SITE);
    }
  });

  it('a content page named like the blog prefix stays a content page', () => {
    expect(focusRouteKind('/blogg')).toBe('content-page');
  });
});
