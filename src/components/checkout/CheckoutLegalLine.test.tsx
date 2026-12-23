import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import { StorePathPrefixProvider } from '@/hooks/useStorePathPrefix';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import ar from '@/i18n/messages/ar.json';
import en from '@/i18n/messages/en.json';
import tr from '@/i18n/messages/tr.json';
import { CheckoutLegalLine } from './CheckoutLegalLine';

// Legal links at the pay button: opt-in, in the buyer's language, new tab.

const nav = vi.hoisted(() => ({ pathname: '/checkout' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const MESSAGES = { ar, en, tr };
type Items = ComponentProps<typeof CheckoutLegalLine>['items'];

function renderLine(
  { raw = { checkout_legal_links: true }, items = [{}], locale = 'en', prefix }:
  { raw?: Record<string, unknown>; items?: Items; locale?: keyof typeof MESSAGES; prefix?: string } = {},
) {
  const line = <CheckoutLegalLine items={items} />;
  return render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      <CheckoutSettingsProvider value={normalizeCheckoutSettings(raw)}>
        {prefix === undefined ? line : <StorePathPrefixProvider value={prefix}>{line}</StorePathPrefixProvider>}
      </CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  ).container;
}

const hrefs = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));

beforeEach(() => {
  nav.pathname = '/checkout';
});

describe('CheckoutLegalLine', () => {
  it.each([{}, { checkout_legal_links: false }, { checkout_legal_links: null }, { checkout_legal_links: 'true' }])(
    'renders nothing for %j',
    (raw) => {
      expect(renderLine({ raw, items: [{ customFields: { name: 'Sara' } }] })).toBeEmptyDOMElement();
    },
  );

  it('links to the three legal pages in a new tab', () => {
    const root = renderLine();
    expect(root.textContent).toBe('By ordering you accept the terms of sale and the returns policy. Read our privacy policy.');
    expect(screen.getByRole('link', { name: 'terms of sale' })).toHaveAttribute('href', '/legal/terms');
    expect(screen.getByRole('link', { name: 'returns policy' })).toHaveAttribute('href', '/legal/refund');
    expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute('href', '/legal/privacy');
    for (const a of screen.getAllByRole('link')) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener');
    }
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('keeps the language prefix of the page', () => {
    nav.pathname = '/ar/checkout';
    renderLine({ locale: 'ar' });
    expect(hrefs().sort()).toEqual(['/ar/legal/privacy', '/ar/legal/refund', '/ar/legal/terms']);
    expect(screen.getByRole('link', { name: ar.checkout.legalTerms })).toHaveAttribute('href', '/ar/legal/terms');
  });

  it('Arabic as the primary language has no prefix', () => {
    renderLine({ locale: 'ar' });
    expect(hrefs().sort()).toEqual(['/legal/privacy', '/legal/refund', '/legal/terms']);
  });

  it('uses the path prefix of a locale-path market', () => {
    renderLine({ prefix: '/de-at' });
    expect(hrefs()).toEqual(['/de-at/legal/terms', '/de-at/legal/refund', '/de-at/legal/privacy']);
  });

  it('adds no space around a link (Turkish case suffix)', () => {
    const root = renderLine({ locale: 'tr' });
    expect(root.textContent).toBe(
      tr.checkout.legalLine
        .replace('{terms}', tr.checkout.legalTerms)
        .replace('{returns}', tr.checkout.legalReturns)
        .replace('{privacy}', tr.checkout.legalPrivacy),
    );
  });

  it.each<[string, Items, boolean]>([
    ['no fields', [{}], false],
    ['empty fields', [{ customFields: {}, customFieldDisplay: [] }], false],
    ['blank values', [{ customFields: { name: '  ', logo: [] } }], false],
    ['an unticked checkbox', [{ customFields: { wrap: false }, customFieldDisplay: [{ id: 'wrap', value: 'false' }] }], false],
    ['a ticked checkbox', [{ customFields: { wrap: true } }], true],
    ['variant option rows only', [{ customFieldDisplay: [{ id: 'option:Size', source: 'OPTION' }] }], false],
    ['a value on one of the lines', [{}, { customFields: { name: 'Sara' } }], true],
    ['resolved display rows only', [{ customFieldDisplay: [{ id: 'n' }] }], true],
  ])('personalised sentence: %s', (_name, items, shown) => {
    expect(renderLine({ items }).textContent!.includes(en.checkout.personalisedNotice)).toBe(shown);
  });
});

// Terms-acceptance checkbox (M190): the checkbox replaces the plain line.
describe('CheckoutLegalLine with the terms checkbox', () => {
  const TERMS = {
    terms_checkbox: true,
    terms_url: 'https://mollstrands.se/kopvillkor',
    privacy_url: '/legal/privacy',
    terms_version: '1',
  };

  it('is hidden when the checkbox is on (no duplicate of the terms)', () => {
    const root = renderLine({ raw: { checkout_legal_links: true, ...TERMS } });
    expect(root).toBeEmptyDOMElement();
  });

  it('keeps only the made-to-order sentence for a personalised line', () => {
    const root = renderLine({ raw: { checkout_legal_links: true, ...TERMS }, items: [{ customFields: { name: 'Sara' } }] });
    expect(screen.queryByTestId('checkout-legal')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(root.textContent).toBe(en.checkout.personalisedNotice);
  });

  it('nothing at all without the legal-links setting', () => {
    expect(renderLine({ raw: TERMS, items: [{ customFields: { name: 'Sara' } }] })).toBeEmptyDOMElement();
  });

  it('an incomplete checkbox setting is off: the plain line stays', () => {
    renderLine({ raw: { checkout_legal_links: true, ...TERMS, terms_version: '' } });
    expect(screen.getByTestId('checkout-legal')).toBeInTheDocument();
  });
});
