import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { QUOTE_LABEL_LOCALES, loadQuoteLabels } from './labels';
import { fill } from './text';

// Texts of the `catalog_quote` app (plans/namez-business/PHASE6-DESIGN.md,
// sections 0 and 6.1): six complete locale files of their own, and NOTHING in
// `src/i18n/messages/*.json`, which is serialized into every store page.

const here = dirname(fileURLToPath(import.meta.url));
const i18n = resolve(here, '../../i18n');

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out[`${prefix}${key}`] = value;
    else Object.assign(out, flatten(value, `${prefix}${key}.`));
  }
  return out;
}
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const en = flatten(loadQuoteLabels('en') as unknown as Tree);

describe('locale files', () => {
  it('there are exactly the six storefront locales', () => {
    expect([...QUOTE_LABEL_LOCALES].sort()).toEqual(['ar', 'de', 'en', 'fr', 'sv', 'tr']);
    expect(readdirSync(resolve(i18n, 'quoteRequest')).sort()).toEqual(['ar.json', 'de.json', 'en.json', 'fr.json', 'sv.json', 'tr.json']);
  });

  for (const locale of QUOTE_LABEL_LOCALES) {
    it(`${locale}: the same keys as English, every text filled, the same placeholders`, () => {
      const own = flatten(loadQuoteLabels(locale) as unknown as Tree);
      expect(Object.keys(own).sort()).toEqual(Object.keys(en).sort());
      for (const [key, text] of Object.entries(own)) {
        expect(text.trim(), key).not.toBe('');
        expect(placeholders(text), key).toEqual(placeholders(en[key]));
      }
    });
  }

  it('the translated files are translated', () => {
    for (const locale of QUOTE_LABEL_LOCALES) {
      if (locale === 'en') continue;
      const own = flatten(loadQuoteLabels(locale) as unknown as Tree);
      const same = Object.keys(en).filter((key) => own[key] === en[key]);
      // A few words are the same across languages (Variant, Total, optional).
      expect(same.length, `${locale}: ${same.join(', ')}`).toBeLessThan(8);
    }
  });

  it('the band term for screen readers is its own text, the same in the three places, without a slot', () => {
    for (const locale of QUOTE_LABEL_LOCALES) {
      const labels = loadQuoteLabels(locale);
      const terms = [labels.grid.bandLabel, labels.drawer.bandLabel, labels.basket.bandLabel];
      expect(new Set(terms).size, locale).toBe(1);
      expect(terms[0], locale).not.toMatch(/[{}:]/);
      // The neutral "could not add" text is not the "request is full" text.
      expect(labels.grid.addFailed, locale).not.toBe(labels.grid.linesLimit);
    }
  });

  it('the privacy line has exactly one link slot', () => {
    for (const locale of QUOTE_LABEL_LOCALES) {
      expect(loadQuoteLabels(locale).form.privacy.split('{link}')).toHaveLength(2);
    }
  });
});

describe('loadQuoteLabels', () => {
  it('a locale without its own file gets English (the rule of loadMessages)', () => {
    const english = loadQuoteLabels('en');
    for (const locale of ['ku', 'xx', '', null, undefined]) expect(loadQuoteLabels(locale)).toBe(english);
  });

  it('a regional code uses its base language', () => {
    expect(loadQuoteLabels('de-AT')).toBe(loadQuoteLabels('de'));
    expect(loadQuoteLabels('SV')).toBe(loadQuoteLabels('sv'));
  });

  it('is not fooled by object keys', () => {
    expect(loadQuoteLabels('constructor')).toBe(loadQuoteLabels('en'));
    expect(loadQuoteLabels('__proto__')).toBe(loadQuoteLabels('en'));
  });
});

describe('fill', () => {
  it('replaces known placeholders only', () => {
    expect(fill('Open request ({count})', { count: 12 })).toBe('Open request (12)');
    expect(fill('{a} and {b}', { a: 'x' })).toBe('x and {b}');
    expect(fill('no slots', { a: 1 })).toBe('no slots');
  });
});

describe('the shared message files stay as they were', () => {
  const files = readdirSync(resolve(i18n, 'messages')).filter((f) => f.endsWith('.json'));

  it('no quote-request namespace, key or text was added to src/i18n/messages', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const raw = readFileSync(resolve(i18n, 'messages', file), 'utf8');
      const top = Object.keys(JSON.parse(raw) as object);
      for (const namespace of ['quoteRequest', 'quote_request', 'quoteRequests', 'catalogQuote', 'catalog_quote', 'request']) {
        expect(top, file).not.toContain(namespace);
      }
      expect(raw, file).not.toMatch(/catalog_quote|quoteRequest|QUOTE_[A-Z_]+|STORE_CATALOG_MODE/);
    }
  });
});
