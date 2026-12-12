import { describe, expect, it } from 'vitest';
import { NAMEZ_EU, NAMEZ_SE } from '../localePaths.fixtures';
import { injectReviewLocales } from '@/test/reviewLocales';
import {
  blogAlternates,
  blogHref,
  blogLocalePrefix,
  blogPathByLocale,
  blogPostAlternates,
  blogPostPath,
  blogSlugRedirect,
  servedLocales,
  switcherPathByLocale,
} from './paths';

// M184 6.1 / 6.4: canonical, hreflang (only existing translations), x-default
// and the slug redirect fixed point.

const plain = { custom_domain: 'anna.se', language_config: { primary_locale: 'sv', secondary_locales: ['en', 'ar'] } };
const euStore = {
  custom_domain: null,
  language_config: { primary_locale: 'en', secondary_locales: NAMEZ_EU.locales },
  market: NAMEZ_EU,
  markets: [NAMEZ_SE, NAMEZ_EU],
};

describe('paths', () => {
  it('hrefs encode slug segments under the link prefix', () => {
    expect(blogHref('/ar', blogPostPath('مرحبا'))).toBe(`/ar/blog/${encodeURIComponent('مرحبا').toLowerCase()}`);
    expect(blogHref('', '/blog?s=x')).toBe('/blog?s=x');
  });

  it('pathByLocale skips degenerate and missing slugs', () => {
    expect(blogPathByLocale([{ locale: 'sv', slug: 'hej' }, { locale: 'en', slug: '-' }, { locale: null, slug: 'x' }], blogPostPath)).toEqual({
      sv: '/blog/hej',
    });
  });

  it('switcher: missing translation -> blog index (never a dead link)', () => {
    expect(switcherPathByLocale({ sv: '/blog/hej' }, ['sv', 'en'])).toEqual({ sv: '/blog/hej', en: '/blog' });
  });

  it('served locales: market default first, else store primary', () => {
    expect(servedLocales(plain)).toEqual(['sv', 'en', 'ar']);
    expect(servedLocales(euStore)[0]).toBe(NAMEZ_EU.default_locale);
  });
});

describe('blogPostAlternates without markets', () => {
  const translations = [
    { locale: 'sv', slug: 'hej-varlden' },
    { locale: 'en', slug: 'hello-world' },
  ];

  it('hreflang lists only the translations; each locale its own slug; x-default = primary', () => {
    const alt = blogPostAlternates({ storeSlug: 'anna', store: plain, translations, locale: 'en' });
    expect(alt.canonical).toBe('https://anna.se/en/blog/hello-world');
    expect(alt.languages).toEqual({
      sv: 'https://anna.se/blog/hej-varlden',
      en: 'https://anna.se/en/blog/hello-world',
      'x-default': 'https://anna.se/blog/hej-varlden',
    });
  });

  it('every listed page emits the same alternates (reciprocity)', () => {
    const a = blogPostAlternates({ storeSlug: 'anna', store: plain, translations, locale: 'sv' });
    const b = blogPostAlternates({ storeSlug: 'anna', store: plain, translations, locale: 'en' });
    expect(a.languages).toEqual(b.languages);
    expect(a.canonical).toBe('https://anna.se/blog/hej-varlden');
  });

  it('x-default = first listed locale when the primary has no translation', () => {
    const alt = blogPostAlternates({ storeSlug: 'anna', store: plain, translations: [{ locale: 'en', slug: 'hello' }, { locale: 'ar', slug: 'marhaba' }], locale: 'en' });
    expect(alt.languages['x-default']).toBe('https://anna.se/en/blog/hello');
    expect(alt.languages.sv).toBeUndefined();
  });

  it('noindex: self canonical, no hreflang', () => {
    const alt = blogPostAlternates({ storeSlug: 'anna', store: plain, translations, locale: 'en', noindex: true });
    expect(alt.languages).toEqual({});
  });

  it('blog index lists only index locales', () => {
    const alt = blogAlternates({ storeSlug: 'anna', store: plain, locale: 'sv', locales: ['sv', 'ar'] });
    expect(alt.canonical).toBe('https://anna.se/blog');
    expect(Object.keys(alt.languages).sort()).toEqual(['ar', 'sv', 'x-default']);
    expect(alt.languages.ar).toBe('https://anna.se/ar/blog');
  });
});

describe('blogPostAlternates with a review locale (ku)', () => {
  injectReviewLocales('ku');
  it('ku is never advertised', () => {
    const store = { custom_domain: 'anna.se', language_config: { primary_locale: 'sv', secondary_locales: ['en', 'ku'] } };
    const alt = blogPostAlternates({
      storeSlug: 'anna',
      store,
      translations: [{ locale: 'sv', slug: 'a' }, { locale: 'ku', slug: 'b' }],
      locale: 'sv',
    });
    expect(Object.keys(alt.languages)).not.toContain('ku');
  });
});

describe('blogPostAlternates on markets with M156 locale paths', () => {
  const translations = [
    { locale: 'sv', slug: 'hej' },
    { locale: 'en', slug: 'hello' },
    { locale: 'de', slug: 'hallo' },
  ];

  it('/de-at canonical uses the de slug; French (no translation) is not advertised', () => {
    const alt = blogPostAlternates({ storeSlug: 'namez-se', store: euStore, translations, locale: 'de', pathPrefix: '/de-at' });
    expect(alt.canonical).toBe('https://namez.shop/de-at/blog/hallo');
    expect(alt.languages['de-AT']).toBe('https://namez.shop/de-at/blog/hallo');
    expect(alt.languages['sv-SE']).toBe('https://namez.se/blog/hej');
    expect(alt.languages.en).toBe('https://namez.shop/blog/hello');
    expect(Object.keys(alt.languages).some((k) => k.startsWith('fr'))).toBe(false);
    expect(Object.keys(alt.languages).some((k) => k.startsWith('ar'))).toBe(false);
    expect(alt.languages['x-default']).toBe('https://namez.shop/blog/hello');
  });

  it('x-default falls back to a listed slot when the default locale has no translation', () => {
    const alt = blogPostAlternates({ storeSlug: 'namez-se', store: euStore, translations: [{ locale: 'de', slug: 'hallo' }], locale: 'de', pathPrefix: '/de-de' });
    expect(alt.languages['x-default']).toMatch(/\/blog\/hallo$/);
    expect(alt.languages.en).toBeUndefined();
  });
});

describe('blogLocalePrefix (D5 307 target)', () => {
  it('legacy store: /<locale>, primary empty', () => {
    expect(blogLocalePrefix(plain, 'en')).toBe('/en');
    expect(blogLocalePrefix(plain, 'sv')).toBe('');
  });
  it('M156 market: the locale path row (keeps the country)', () => {
    expect(blogLocalePrefix(euStore, 'de', 'AT')).toBe('/de-at');
    expect(blogLocalePrefix(euStore, NAMEZ_EU.default_locale, 'AT')).toBe('');
  });
});

describe('blogSlugRedirect', () => {
  it('locale redirect to the served slug', () => {
    expect(blogSlugRedirect({ rawSlug: 'hello', servedSlug: 'hej', slugs: ['hej', 'hello'], allowLocaleRedirect: true })).toBe('hej');
  });
  it('already canonical: null (fixed point)', () => {
    expect(blogSlugRedirect({ rawSlug: 'hej', servedSlug: 'hej', slugs: ['hej'], allowLocaleRedirect: true })).toBeNull();
    const raw = encodeURIComponent('café');
    expect(blogSlugRedirect({ rawSlug: raw, servedSlug: 'café', slugs: ['café'], allowLocaleRedirect: true })).toBeNull();
  });
  it('without locale redirect only the case rule applies', () => {
    expect(blogSlugRedirect({ rawSlug: 'Hej', servedSlug: 'hello', slugs: ['hej', 'hello'], allowLocaleRedirect: false })).toBe('hej');
    expect(blogSlugRedirect({ rawSlug: 'hej', servedSlug: 'hello', slugs: ['hej', 'hello'], allowLocaleRedirect: false })).toBeNull();
  });
  it('never towards a degenerate or %xx slug', () => {
    expect(blogSlugRedirect({ rawSlug: 'x', servedSlug: '-', slugs: [], allowLocaleRedirect: true })).toBeNull();
    expect(blogSlugRedirect({ rawSlug: 'x', servedSlug: 'a%20b', slugs: [], allowLocaleRedirect: true })).toBeNull();
  });
});
