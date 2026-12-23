import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { CheckoutSettingsProvider } from '@/hooks/useCheckoutSettings';
import ar from '@/i18n/messages/ar.json';
import en from '@/i18n/messages/en.json';
import sv from '@/i18n/messages/sv.json';
import { OrderReceipt, type OrderReceiptOrder } from './OrderReceipt';
import { TermsAcceptanceNote, readTermsAcceptance } from './TermsAcceptanceNote';

// Terms-acceptance line of the receipt (M190): from the order, or from the
// Kustom confirmation answer while a guest has no order to read.

vi.mock('next/navigation', () => ({ usePathname: () => '/checkout/confirmation' }));
vi.mock('@/hooks/useStorePrimaryLocale', () => ({ useStorePrimaryLocale: () => 'sv' }));
vi.mock('@/lib/trackEvents', () => ({ whenPurchaseSettled: () => Promise.resolve() }));

const MESSAGES = { ar, en, sv };

const ACCEPTED = {
  accepted_at: '2026-12-22T10:15:30.000Z',
  terms_url: 'https://mollstrands.se/kopvillkor',
  privacy_url: 'https://mollstrands.se/integritetspolicy',
  refund_url: null,
  terms_version: '2026-12',
  text: 'Jag godkänner köpvillkoren och har tagit del av integritetspolicyn',
  locale: 'sv',
  source: 'checkbox',
};

const ORDER: OrderReceiptOrder = {
  id: 'o1', order_number: 'ORD-1', subtotal: 100, shipping_cost: 0, discount_amount: 0, total: 100, currency: 'SEK',
  items: [{ id: 'i1', quantity: 1, unit_price: 100, product: { translations: [{ locale: 'sv', title: 'Riskettan' }] } }],
};

function wrap(node: React.ReactNode, locale: keyof typeof MESSAGES = 'sv') {
  return render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      <CheckoutSettingsProvider value={null}>{node}</CheckoutSettingsProvider>
    </NextIntlClientProvider>,
  ).container;
}

const note = () => screen.queryByTestId('terms-acceptance-note');

describe('TermsAcceptanceNote', () => {
  it.each([null, undefined, 'x', [], {}, { ...ACCEPTED, accepted_at: 'nope' }, { ...ACCEPTED, terms_version: '' }])(
    'renders nothing for %j',
    (value) => {
      expect(wrap(<TermsAcceptanceNote acceptance={value} />)).toBeEmptyDOMElement();
      expect(readTermsAcceptance(value)).toBeNull();
    },
  );

  it('Swedish: version, date and time in the store time zone, two links', () => {
    wrap(<TermsAcceptanceNote acceptance={ACCEPTED} />);
    const text = note()!.textContent!;
    expect(text).toContain('Du godkände köpvillkoren (version 2026-12) den 22 december 2026');
    // 10:15 UTC is 11:15 in Stockholm (winter time).
    expect(text).toContain('11:15');
    const terms = screen.getByRole('link', { name: sv.checkout.termsLinkTerms });
    const privacy = screen.getByRole('link', { name: sv.checkout.termsLinkPrivacy });
    expect(terms).toHaveAttribute('href', ACCEPTED.terms_url);
    expect(privacy).toHaveAttribute('href', ACCEPTED.privacy_url);
    for (const a of [terms, privacy]) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener');
    }
  });

  it.each(['en', 'ar'] as const)('%s: the line is in the page language', (locale) => {
    wrap(<TermsAcceptanceNote acceptance={ACCEPTED} />, locale);
    const [before] = MESSAGES[locale].checkout.termsAcceptedLine.split('{');
    expect(note()!.textContent).toContain(before!.trim());
    expect(note()!.textContent).toContain('2026-12');
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('never prints the IP, the browser or the hash, and never links a non-http target', () => {
    wrap(
      <TermsAcceptanceNote
        acceptance={{ ...ACCEPTED, ip: '203.0.113.7', user_agent: 'Mozilla/5.0', hash: 'abc123', privacy_url: 'javascript:alert(1)' }}
      />,
    );
    const html = note()!.innerHTML;
    for (const secret of ['203.0.113.7', 'Mozilla', 'abc123', 'javascript:']) expect(html).not.toContain(secret);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

describe('OrderReceipt terms acceptance', () => {
  it('an order without an acceptance renders no note', () => {
    wrap(<OrderReceipt order={ORDER} orderId="o1" />);
    expect(note()).toBeNull();
    wrap(<OrderReceipt order={{ ...ORDER, terms_acceptance: null }} orderId="o1" />);
    expect(note()).toBeNull();
  });

  it('renders the note from the order', () => {
    wrap(<OrderReceipt order={{ ...ORDER, terms_acceptance: ACCEPTED }} orderId="o1" />);
    expect(note()!.textContent).toContain('version 2026-12');
  });

  it('guest on the Kustom confirmation: no order, the note comes from the confirmation answer', () => {
    wrap(<OrderReceipt order={null} orderId="o1" showOrderLink={false} termsAcceptance={ACCEPTED} />);
    expect(note()!.textContent).toContain('version 2026-12');
    expect(screen.getByRole('link', { name: sv.checkout.termsLinkTerms })).toHaveAttribute('href', ACCEPTED.terms_url);
  });

  it('the order wins over the confirmation answer', () => {
    wrap(
      <OrderReceipt
        order={{ ...ORDER, terms_acceptance: { ...ACCEPTED, terms_version: 'from-order' } }}
        orderId="o1"
        termsAcceptance={{ ...ACCEPTED, terms_version: 'from-answer' }}
      />,
    );
    expect(screen.getAllByTestId('terms-acceptance-note')).toHaveLength(1);
    expect(note()!.textContent).toContain('from-order');
  });
});
