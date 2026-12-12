import { describe, expect, it } from 'vitest';
import { buildStoreAlternates } from './storeUrl';
import { NAMEZ_EU, NAMEZ_SE } from './localePaths.fixtures';

// M184: `onlyLocales` (a page that exists in some locales only) and
// `perLocalePaths` (own path per locale without markets). Both are opt-in:
// callers that pass neither get exactly the previous output.

const origin = 'https://anna.se';
const base = { origin, primaryLocale: 'sv', secondaryLocales: ['en', 'ar'], path: '/blog/x' };

describe('buildStoreAlternates opt-in options', () => {
  it('without the options: pathByLocale is ignored off markets (product pages unchanged)', () => {
    const plain = buildStoreAlternates({ ...base, locale: 'en' });
    const withMap = buildStoreAlternates({ ...base, locale: 'en', pathByLocale: { en: '/blog/y' } });
    expect(withMap).toEqual(plain);
    expect(Object.keys(plain.languages).sort()).toEqual(['ar', 'en', 'sv', 'x-default']);
  });

  it('perLocalePaths: each locale its own path, missing ones fall back to path', () => {
    const out = buildStoreAlternates({ ...base, locale: 'en', pathByLocale: { en: '/blog/y' }, perLocalePaths: true });
    expect(out.canonical).toBe('https://anna.se/en/blog/y');
    expect(out.languages.en).toBe('https://anna.se/en/blog/y');
    expect(out.languages.sv).toBe('https://anna.se/blog/x');
  });

  it('onlyLocales: unlisted locales are left out; x-default = primary when listed', () => {
    const out = buildStoreAlternates({ ...base, locale: 'sv', onlyLocales: ['sv', 'ar'] });
    expect(out.languages).toEqual({ sv: 'https://anna.se/blog/x', ar: 'https://anna.se/ar/blog/x', 'x-default': 'https://anna.se/blog/x' });
  });

  it('onlyLocales without the primary: x-default = first listed', () => {
    const out = buildStoreAlternates({ ...base, locale: 'en', onlyLocales: ['en', 'ar'] });
    expect(out.languages['x-default']).toBe('https://anna.se/en/blog/x');
    expect(out.languages.sv).toBeUndefined();
  });

  it('markets: onlyLocales filters every market slot', () => {
    const out = buildStoreAlternates({
      origin: 'https://namez.shop',
      locale: 'en',
      primaryLocale: NAMEZ_EU.default_locale,
      secondaryLocales: NAMEZ_EU.locales,
      path: '/blog/x',
      markets: [NAMEZ_SE, NAMEZ_EU],
      market: NAMEZ_EU,
      storeSlug: 'namez-se',
      onlyLocales: ['en'],
    });
    expect(Object.keys(out.languages).every((k) => k === 'x-default' || k.startsWith('en'))).toBe(true);
    expect(out.languages.en).toBe('https://namez.shop/blog/x');
    expect(out.languages['en-SE']).toBe('https://namez.se/en/blog/x');
  });
});
