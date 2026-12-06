import { describe, expect, it } from 'vitest';
import { couponPlainText, couponTexts, MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH, parseCouponTranslations } from './couponTexts';

const ROWS = [
  { locale: 'en', title: 'Spring sale', description: 'Ten percent off everything.' },
  { locale: 'sv', title: 'Vårrea', description: 'Tio procent på allt.' },
  { locale: 'de', title: 'Frühlingsaktion', description: null },
];

describe('couponTexts', () => {
  it('picks the current locale', () => {
    expect(couponTexts(ROWS, 'SPRING', 'sv', 'en')).toEqual({ title: 'Vårrea', description: 'Tio procent på allt.' });
  });

  it('falls back to the primary locale, then to the first row', () => {
    expect(couponTexts(ROWS, 'SPRING', 'fr', 'sv')).toEqual({ title: 'Vårrea', description: 'Tio procent på allt.' });
    expect(couponTexts(ROWS, 'SPRING', 'fr', 'tr')).toEqual({ title: 'Spring sale', description: 'Ten percent off everything.' });
    expect(couponTexts(ROWS, 'SPRING', undefined, undefined).title).toBe('Spring sale');
  });

  it('matches locales case-insensitively', () => {
    expect(couponTexts(ROWS, 'SPRING', 'SV', 'en').title).toBe('Vårrea');
  });

  it('the current-locale row wins even when it has less text', () => {
    expect(couponTexts(ROWS, 'SPRING', 'de', 'en')).toEqual({ title: 'Frühlingsaktion', description: null });
  });

  it('hides a title that is empty or repeats the code (case-insensitive, trimmed)', () => {
    const rows = [{ locale: 'en', title: '  spring ', description: 'Text' }];
    expect(couponTexts(rows, 'SPRING', 'en')).toEqual({ title: null, description: 'Text' });
    expect(couponTexts(rows, ' Spring', 'en').title).toBeNull();
    expect(couponTexts([{ locale: 'en', title: '   ', description: null }], 'SPRING', 'en')).toEqual({ title: null, description: null });
  });

  it('hides an empty description and trims both texts', () => {
    expect(couponTexts([{ locale: 'en', title: ' Sale ', description: '  ' }], 'X', 'en')).toEqual({ title: 'Sale', description: null });
    expect(couponTexts([{ locale: 'en', title: 'Sale', description: ' Two lines\nof text ' }], 'X', 'en').description).toBe('Two lines\nof text');
  });

  it('nothing without rows (absent, null, empty)', () => {
    const none = { title: null, description: null };
    expect(couponTexts(undefined, 'X', 'en', 'en')).toEqual(none);
    expect(couponTexts(null, 'X', 'en', 'en')).toEqual(none);
    expect(couponTexts([], 'X', 'en', 'en')).toEqual(none);
  });

  it('drops markup and returns text only (callers render text nodes)', () => {
    const rows = [{ locale: 'en', title: '<b>Sale</b>', description: '<img src=x onerror=alert(1)>' }];
    expect(couponTexts(rows, 'X', 'en')).toEqual({ title: 'Sale', description: null });
  });
});

describe('parseCouponTranslations', () => {
  it('undefined when the field is absent or not an array', () => {
    expect(parseCouponTranslations(undefined)).toBeUndefined();
    expect(parseCouponTranslations(null)).toBeUndefined();
    expect(parseCouponTranslations('x')).toBeUndefined();
    expect(parseCouponTranslations({})).toBeUndefined();
  });

  it('keeps usable rows and normalizes loose fields', () => {
    expect(parseCouponTranslations([])).toEqual([]);
    expect(
      parseCouponTranslations([
        { locale: 'en', title: 'Sale', description: 'Text', extra: 1 },
        { locale: 'sv', title: 5, description: undefined },
        { locale: '', title: 'No locale' },
        { title: 'No locale' },
        null,
        'x',
      ]),
    ).toEqual([
      { locale: 'en', title: 'Sale', description: 'Text' },
      { locale: 'sv', title: '', description: null },
    ]);
  });

  it('caps the number of rows', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ locale: `l${i}`, title: 't', description: null }));
    expect(parseCouponTranslations(many)).toHaveLength(50);
  });

  it('caps the length of both texts without splitting a surrogate pair', () => {
    const rows = parseCouponTranslations([
      { locale: 'en', title: 't'.repeat(5000), description: 'd'.repeat(50000) },
      { locale: 'sv', title: 'a'.repeat(MAX_TITLE_LENGTH - 1) + '\u{1F600}', description: 'Short' },
      { locale: 'de', title: 'a'.repeat(MAX_TITLE_LENGTH), description: 'b'.repeat(MAX_DESCRIPTION_LENGTH) },
    ]);
    expect(rows?.[0].title).toBe('t'.repeat(MAX_TITLE_LENGTH));
    expect(rows?.[0].description).toBe('d'.repeat(MAX_DESCRIPTION_LENGTH));
    expect(rows?.[1]).toEqual({ locale: 'sv', title: 'a'.repeat(MAX_TITLE_LENGTH - 1), description: 'Short' });
    expect(rows?.[2].title).toHaveLength(MAX_TITLE_LENGTH);
    expect(rows?.[2].description).toHaveLength(MAX_DESCRIPTION_LENGTH);
  });
});

describe('couponPlainText', () => {
  it('turns editor HTML into plain text', () => {
    expect(couponPlainText('<p>Fri frakt</p><p>p&aring; <strong>allt</strong> &amp; mer</p>')).toBe('Fri frakt\np&aring; allt & mer');
    expect(couponPlainText('<p></p>')).toBe('');
    expect(couponPlainText('<p><br></p>')).toBe('');
  });

  it('keeps text that only looks like a tag and drops a tag cut in half', () => {
    expect(couponPlainText('3 < 5 and 7 > 2')).toBe('3 < 5 and 7 > 2');
    expect(couponPlainText('<p>Text</p><a href="https://exam')).toBe('Text');
  });

  it('hides an empty editor description and strips tags in couponTexts', () => {
    const rows = [{ locale: 'sv', title: 'Free Shipping', description: '<p></p>' }];
    expect(couponTexts(rows, 'CODE', 'sv')).toEqual({ title: 'Free Shipping', description: null });
    const html = [{ locale: 'sv', title: 'Sale', description: '<p>Hej <em>du</em></p>' }];
    expect(couponTexts(html, 'CODE', 'sv').description).toBe('Hej du');
  });
});
