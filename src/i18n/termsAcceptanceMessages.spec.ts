import { createTranslator } from 'next-intl';
import { TERMS_LOCALES } from '@multi-stores/core/terms-acceptance';
import { describe, expect, it } from 'vitest';
import ar from './messages/ar.json';
import de from './messages/de.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import ku from './messages/ku.json';
import sv from './messages/sv.json';
import tr from './messages/tr.json';

// Terms-acceptance checkbox (M190): every message exists in every locale
// file, and the locale files match the shared checkbox text table.
const LOCALES = { ar, de, en, fr, ku, sv, tr };
const PLAIN_KEYS = [
  'termsCheckboxRequired', 'termsReturnsLink', 'termsLinkTerms', 'termsLinkPrivacy', 'termsOrderNotAccepted',
] as const;

describe('terms acceptance messages', () => {
  it('the locale files are the locales of the shared text table', () => {
    expect(Object.keys(LOCALES).sort()).toEqual([...TERMS_LOCALES].sort());
  });

  for (const [locale, messages] of Object.entries(LOCALES)) {
    it(`${locale}: every key is a non-empty text without placeholders`, () => {
      const values = [
        ...PLAIN_KEYS.map((key) => messages.checkout[key]),
        messages.checkout.kustomValidationReasons.termsNotAccepted,
        messages.errors.CHECKOUT_TERMS_NOT_ACCEPTED,
      ];
      for (const value of values) {
        expect(typeof value).toBe('string');
        expect(value.trim()).not.toBe('');
        expect(value).not.toMatch(/[{}<>]/);
      }
    });

    it(`${locale}: the accepted line takes exactly the version and the date`, () => {
      expect(messages.checkout.termsAcceptedLine.match(/\{[^}]*\}/g)!.sort()).toEqual(['{date}', '{version}']);
      const t = createTranslator({ locale, messages: messages as typeof en });
      const text = t('checkout.termsAcceptedLine', { version: '2026-12', date: '22 December 2026' });
      expect(text).toContain('2026-12');
      expect(text).toContain('22 December 2026');
      expect(text).not.toMatch(/[{}]/);
    });
  }

  it('only English is identical to English (every other file is translated)', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      if (locale === 'en') continue;
      expect(messages.checkout.termsCheckboxRequired).not.toBe(en.checkout.termsCheckboxRequired);
      expect(messages.checkout.termsAcceptedLine).not.toBe(en.checkout.termsAcceptedLine);
    }
  });
});
