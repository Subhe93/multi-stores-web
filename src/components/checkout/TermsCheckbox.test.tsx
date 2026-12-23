import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { termsPlainText } from '@multi-stores/core/terms-acceptance';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { StorePathPrefixProvider } from '@/hooks/useStorePathPrefix';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import ar from '@/i18n/messages/ar.json';
import de from '@/i18n/messages/de.json';
import en from '@/i18n/messages/en.json';
import fr from '@/i18n/messages/fr.json';
import ku from '@/i18n/messages/ku.json';
import sv from '@/i18n/messages/sv.json';
import tr from '@/i18n/messages/tr.json';
import { TermsCheckbox } from './TermsCheckbox';

// Terms-acceptance checkbox (M190): opt-in, never pre-ticked, the sentence of
// the shared table with two links that open in a new tab.

const nav = vi.hoisted(() => ({ pathname: '/checkout' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const MESSAGES = { ar, de, en, fr, ku, sv, tr };
type Locale = keyof typeof MESSAGES;

const ON = {
  terms_checkbox: true,
  terms_url: 'https://mollstrands.se/kopvillkor',
  privacy_url: 'https://mollstrands.se/integritetspolicy',
  terms_version: '2026-12',
};

function Harness({ error = false, initial = false }: { error?: boolean; initial?: boolean }) {
  const [checked, setChecked] = useState(initial);
  return <TermsCheckbox checked={checked} onChange={setChecked} error={error} />;
}

function renderBox(
  { raw = ON, locale = 'sv', error = false, prefix, count = 1 }:
  { raw?: Record<string, unknown>; locale?: Locale; error?: boolean; prefix?: string; count?: number } = {},
) {
  const boxes = Array.from({ length: count }, (_, i) => <Harness key={i} error={error} />);
  return render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      <CheckoutSettingsProvider value={normalizeCheckoutSettings(raw)}>
        {prefix === undefined ? boxes : <StorePathPrefixProvider value={prefix}>{boxes}</StorePathPrefixProvider>}
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  ).container;
}

beforeEach(() => {
  nav.pathname = '/checkout';
});

describe('TermsCheckbox', () => {
  it.each([
    {},
    { ...ON, terms_checkbox: false },
    { ...ON, terms_checkbox: 'true' },
    { ...ON, terms_url: undefined },
    { ...ON, privacy_url: 'http://mollstrands.se/p' },
    { ...ON, terms_version: '' },
  ])('renders nothing for %j', (raw) => {
    expect(renderBox({ raw })).toBeEmptyDOMElement();
  });

  it('is unticked by default and toggles', () => {
    renderBox();
    const box = screen.getByRole('checkbox');
    expect(box).not.toBeChecked();
    expect(box).not.toHaveAttribute('required');
    expect(box).toHaveAttribute('aria-required', 'true');
    expect(box).not.toHaveAttribute('aria-invalid');
    fireEvent.click(box);
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
  });

  it('Swedish: the reference sentence, two links in a new tab', () => {
    const root = renderBox();
    expect(root.textContent).toBe('Jag godkänner köpvillkoren och har tagit del av integritetspolicyn');
    const terms = screen.getByRole('link', { name: 'köpvillkoren' });
    const privacy = screen.getByRole('link', { name: 'integritetspolicyn' });
    expect(terms).toHaveAttribute('href', ON.terms_url);
    expect(privacy).toHaveAttribute('href', ON.privacy_url);
    for (const a of screen.getAllByRole('link')) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener');
    }
    // The label names the checkbox.
    expect(screen.getByRole('checkbox', { name: 'Jag godkänner köpvillkoren och har tagit del av integritetspolicyn' })).toBeInTheDocument();
  });

  it.each(Object.keys(MESSAGES) as Locale[])('%s: shows exactly the text the order records', (locale) => {
    const root = renderBox({ locale });
    expect(root.querySelector('label')!.textContent).toBe(termsPlainText(locale));
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('never says the privacy policy is accepted (English wording)', () => {
    const root = renderBox({ locale: 'en' });
    expect(root.textContent).toBe('I accept the purchase terms and have read the privacy policy');
  });

  it('relative links go through the locale path; absolute links are untouched', () => {
    nav.pathname = '/ar/checkout';
    renderBox({ locale: 'ar', raw: { ...ON, terms_url: '/legal/terms', refund_url: '/legal/refund' } });
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/ar/legal/terms', ON.privacy_url, '/ar/legal/refund']);
  });

  it('relative links keep the path prefix of a locale-path market', () => {
    renderBox({ prefix: '/de-at', locale: 'de', raw: { ...ON, terms_url: '/kopvillkor' } });
    expect(screen.getAllByRole('link')[0]).toHaveAttribute('href', '/de-at/kopvillkor');
  });

  it('adds the returns link only when the store set one', () => {
    renderBox();
    expect(screen.queryByRole('link', { name: sv.checkout.termsReturnsLink })).toBeNull();
    renderBox({ raw: { ...ON, refund_url: 'https://mollstrands.se/retur' } });
    const returns = screen.getByRole('link', { name: sv.checkout.termsReturnsLink });
    expect(returns).toHaveAttribute('href', 'https://mollstrands.se/retur');
    expect(returns).toHaveAttribute('target', '_blank');
  });

  it('error state: aria-invalid, described by a visible alert', () => {
    renderBox({ error: true });
    const box = screen.getByRole('checkbox');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(sv.checkout.termsCheckboxRequired);
    expect(box.getAttribute('aria-describedby')).toBe(alert.id);
  });

  it('two instances (desktop + mobile) have distinct ids', () => {
    const root = renderBox({ count: 2, error: true });
    const ids = Array.from(root.querySelectorAll('input'), (el) => el.id);
    expect(new Set(ids).size).toBe(2);
    const alertIds = screen.getAllByRole('alert').map((el) => el.id);
    expect(new Set(alertIds).size).toBe(2);
  });

  it('RTL-safe: logical classes only', () => {
    const root = renderBox({ locale: 'ar', error: true, raw: { ...ON, refund_url: '/legal/refund' } });
    expect(root.textContent).toContain('أوافق على شروط الشراء واطّلعت على سياسة الخصوصية');
    const classes = Array.from(root.querySelectorAll('[class]'), (el) => el.getAttribute('class')!).join(' ');
    expect(classes).not.toMatch(/(^|\s)(ml|mr|pl|pr|left|right)-|text-(left|right)/);
    expect(root.querySelector('[data-testid="checkout-terms"]')!.className).toContain('text-start');
  });
});
