import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// X10: in the store footer (chrome) the cookie settings link sits inside the
// copyright bar, in the bar's text colour, marked so the layout's separate
// footer row hides itself. Outside the chrome the bar renders as before.

vi.mock('next-intl', () => ({
  useTranslations: () => (k: string) => (k === 'manage' ? 'Cookieinställningar' : k),
}));

import { copyrightBarSection } from './CopyrightBar';
import { COOKIE_LINK_IN_BAR_ATTR } from '@/components/tracking/CookieSettingsLink';

const Bar = copyrightBarSection.Component;
const base = { locale: 'sv', primaryLocale: 'sv', storeSlug: 's', storeContext: { storeName: 'Namez' } as never };

describe('CopyrightBar cookie settings link', () => {
  it('store footer: the link is inside the bar, inherits its colour and carries the marker', () => {
    const html = renderToStaticMarkup(
      <Bar {...base} settings={{ bg_color: '#111111', text_color: '#eeeeee' }} content={{ text: '© {year} {store}' }} chrome />,
    );
    expect(html).toContain('Cookieinställningar');
    expect(html).toContain(COOKIE_LINK_IN_BAR_ATTR);
    expect(html).toContain('text-inherit');
    expect(html).not.toContain('store-muted');
    // The link lives inside the coloured bar element.
    const bar = html.match(/^<div[^>]*style="[^"]*background-color:#111111[^"]*"[^>]*>([\s\S]*)<\/div>$/);
    expect(bar?.[1]).toContain('data-consent-settings-link');
  });

  it('outside the store chrome (no `chrome`): no link', () => {
    const html = renderToStaticMarkup(<Bar {...base} settings={{}} content={{ text: 'Demo' }} />);
    expect(html).not.toContain('data-consent-settings-link');
    expect(html).toContain('<p class="text-xs">Demo</p>');
  });
});
