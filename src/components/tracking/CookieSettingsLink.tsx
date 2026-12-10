'use client';

import { useTranslations } from 'next-intl';
import { openConsentSettings } from '@/lib/consent';

// Permanent "Cookie settings" entry point (plans/consent-v2/CONTRACT.md §4.4 /
// D4a): rendered at the end of the store footer and in the checkout footer,
// on every screen size. It renders on the server (plain button, no state) and
// a click only opens the settings dialog through the consent manager.

/**
 * Marker on a link rendered inside a builder copyright bar. The footer-row
 * fallback hides itself whenever the store footer already holds such a link,
 * so the link never sits on a separate strip under a dark copyright bar.
 */
export const COOKIE_LINK_IN_BAR_ATTR = 'data-consent-link-in-bar';

export interface CookieSettingsLinkProps {
  /** 'footer-row': its own centred row; 'inline': inside an existing line. */
  variant?: 'footer-row' | 'inline';
  /**
   * 'muted': the theme muted colour (light surfaces). 'inherit': the colour of
   * the surrounding text (a coloured or dark bar with its own text colour).
   */
  tone?: 'muted' | 'inherit';
  /** Marks the link as living inside the copyright bar (see the attribute above). */
  inBar?: boolean;
}

export function CookieSettingsLink({ variant = 'inline', tone = 'muted', inBar = false }: CookieSettingsLinkProps) {
  const t = useTranslations('consent');
  const toneClass = tone === 'inherit' ? 'text-inherit' : 'store-muted';
  const button = (
    <button
      type="button"
      data-consent-settings-link=""
      {...(inBar ? { [COOKIE_LINK_IN_BAR_ATTR]: '' } : null)}
      aria-haspopup="dialog"
      onClick={() => openConsentSettings()}
      // Touch target: at least 24px (WCAG 2.5.8), 44px on phones, where this
      // is the only re-open entry point (the pill is md+ only).
      className={`${toneClass} inline-flex min-h-11 items-center rounded px-2 py-1 text-xs underline-offset-2 hover:underline focus-visible:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-colors-primary)] md:min-h-6`}
    >
      {t('manage')}
    </button>
  );
  if (variant === 'footer-row')
    return (
      // Hidden when the store footer already shows the link inside its
      // copyright bar (builder footers with a copyright-bar section).
      <div
        data-consent-footer-row=""
        className="flex justify-center py-1 md:py-2 [#store-nav-footer:has([data-consent-link-in-bar])_&]:hidden"
      >
        {button}
      </div>
    );
  return button;
}
