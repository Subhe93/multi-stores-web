import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api' }));

import { suggestEnvelope, suggestFixture } from '@/test/fixtures/searchSuggest';
import { highlightParts, highlightWords } from './highlight';
import { smartSearchClientMessages } from './messages';
import { buildOptions, completionTexts, listingSearchHref, menuShortcuts, searchPanelSettings, stepActive } from './options';
import { emptySuggest, isSafeStorePath, suggestUrl, toSuggestResponse } from './suggest';

// Smart search panel: the tolerant parser of the suggest answer, the URL of
// the request, the title emphasis and the option list the keyboard walks.

describe('toSuggestResponse', () => {
  it('reads an answer of the contract, bare or inside the API envelope', () => {
    for (const body of [suggestFixture(), suggestEnvelope()]) {
      const r = toSuggestResponse(body, 'penna');
      expect(r.query).toBe('penna');
      expect(r.total).toBe(116);
      expect(r.products.map((p) => p.id)).toHaveLength(3);
      // Card projection: numbers, the first image only, no description.
      expect(r.products[1].base_price).toBe(12.5);
      expect(r.products[0].images).toEqual([{ url: '/uploads/presized/p1_w600.webp' }]);
      expect(r.products[0].translations[0]).toEqual({ locale: 'sv', title: 'Besky Kulspetspenna', slug: 'besky-bl8093' });
      expect(r.collections).toEqual([
        { title: 'Pennor', path: '/collections/kontor/pennor', count: 97 },
        { title: 'Pennset', path: '/collections/kontor/pennset' },
      ]);
      expect(r.completions).toEqual(['kulspetspenna', 'penna touch', 'pennset']);
      expect(r.searchMeta).toEqual({ mode: 'exact' });
    }
  });

  it('never throws: anything that is not of the contract is an empty answer', () => {
    for (const body of [null, undefined, 7, 'x', [], {}, { data: null }, { products: 'no', collections: {}, completions: 3, total: 'many' }]) {
      const r = toSuggestResponse(body, ' pen ');
      expect(r).toEqual({ query: 'pen', total: 0, products: [], collections: [], completions: [] });
    }
  });

  it('drops malformed entries and keeps the good ones', () => {
    const good = suggestFixture().products[0];
    const r = toSuggestResponse(
      {
        total: -4,
        products: [null, 'x', { id: 5 }, { id: 'no-translations' }, { ...good, images: 'none', promotions: null, vendor: 'x', base_price: 'abc', future_field: { a: 1 } }],
        collections: [
          { title: 'Ok', path: '/collections/ok', count: -1 },
          { title: 'Off site', path: '//evil.example/x' },
          { title: 'Scheme', path: 'https://evil.example' },
          { title: '', path: '/collections/x' },
          { path: '/collections/y' },
          7,
        ],
        completions: ['pennor', 'Pennor', ' PEN ', 5, '', 'x'.repeat(200), 'pennset'],
        search_meta: { mode: 'unknown' },
        something_new: true,
      },
      'pen',
    );
    expect(r.products).toHaveLength(1);
    expect(r.products[0].base_price).toBe(0);
    expect(r.products[0].images).toEqual([]);
    // The count never goes below what is shown.
    expect(r.total).toBe(1);
    expect(r.collections).toEqual([{ title: 'Ok', path: '/collections/ok' }]);
    // Not the typed text, no duplicate, no oversized text.
    expect(r.completions).toEqual(['pennor', 'pennset']);
    expect('searchMeta' in r).toBe(false);
  });

  it('respects the limits of the contract', () => {
    const one = suggestFixture().products[0];
    const r = toSuggestResponse({
      products: Array.from({ length: 12 }, (_, i) => ({ ...one, id: `p${i}` })),
      collections: Array.from({ length: 9 }, (_, i) => ({ title: `C${i}`, path: `/collections/c${i}` })),
      completions: Array.from({ length: 9 }, (_, i) => `word${i}`),
    });
    expect([r.products.length, r.collections.length, r.completions.length]).toEqual([6, 5, 6]);
  });

  it('keeps a correction and the suggestions of a relaxed search', () => {
    expect(toSuggestResponse(suggestFixture({ search_meta: { mode: 'corrected', corrected: 'penna' } }), 'pena').searchMeta).toEqual({
      mode: 'corrected',
      corrected: 'penna',
    });
    expect(emptySuggest(' a ')).toEqual({ query: 'a', total: 0, products: [], collections: [], completions: [] });
  });
});

describe('suggest request', () => {
  it('q and locale first, then the market of the products list', () => {
    expect(suggestUrl('namez-business', '  röd tröja ', 'sv')).toBe(
      'https://api.example.com/api/storefront/namez-business/search/suggest?q=r%C3%B6d+tr%C3%B6ja&locale=sv',
    );
    expect(suggestUrl('demo', 'pen', 'ar', { key: 'eu', preview: true })).toBe(
      'https://api.example.com/api/storefront/demo/search/suggest?q=pen&locale=ar&market=eu&preview=1',
    );
    expect(suggestUrl('demo', 'x'.repeat(300), 'sv')).toContain(`q=${'x'.repeat(100)}&`);
  });

  it('only same-site paths are followed', () => {
    expect(isSafeStorePath('/collections/a/b')).toBe(true);
    for (const bad of ['', 'collections/a', '//host/x', '/\\host', 'javascript:alert(1)', 'https://x.example']) {
      expect(isSafeStorePath(bad), bad).toBe(false);
    }
  });
});

describe('title emphasis', () => {
  const marked = (title: string, ...queries: string[]) =>
    highlightParts(title, highlightWords(...queries))
      .map((p) => (p.match ? `[${p.text}]` : p.text))
      .join('');

  it('marks the typed words, ignoring case and diacritics', () => {
    expect(marked('Röd Tröja Premium', 'troja rod')).toBe('[Röd] [Tröja] Premium');
    expect(marked('Besky Kulspetspenna', 'penna')).toBe('Besky Kulspets[penna]');
    expect(marked('Ryggsäck 20L', 'RYGGSACK')).toBe('[Ryggsäck] 20L');
  });

  it('a two-letter word only marks the start of a word', () => {
    expect(marked('Penna Open', 'pe')).toBe('[Pe]nna Open');
  });

  it('the corrected query is marked too; nothing typed marks nothing', () => {
    expect(marked('Penna Touch', 'pena', 'penna')).toBe('[Penna] Touch');
    expect(marked('Penna Touch', '')).toBe('Penna Touch');
    expect(highlightParts('', ['x'])).toEqual([]);
  });
});

describe('panel options', () => {
  const ctx = { lp: '/ar', action: '/ar/products', locale: 'sv', fallbackLocale: 'sv' };
  const shortcuts = [
    { label: 'Kläder', url: '/ar/collections/klader' },
    { label: 'Väskor', url: '/ar/collections/vaskor' },
  ];
  const data = toSuggestResponse(suggestFixture(), 'penna');

  it('before typing: recent searches, then the shortcuts', () => {
    const options = buildOptions('start', { typed: '', data: null, recents: ['mugg', 'penna'], shortcuts }, ctx);
    expect(options.map((o) => o.kind)).toEqual(['recent', 'recent', 'shortcut', 'shortcut']);
  });

  it('results: completions, collections, products, then "show all"', () => {
    const options = buildOptions('results', { typed: 'penna', data, recents: ['x'], shortcuts }, ctx);
    expect(options.map((o) => o.kind)).toEqual(['completion', 'completion', 'completion', 'collection', 'collection', 'product', 'product', 'product', 'all']);
    const product = options.find((o) => o.kind === 'product');
    expect(product).toMatchObject({ href: '/ar/products/besky-bl8093', title: 'Besky Kulspetspenna' });
    expect(options.find((o) => o.kind === 'collection')).toMatchObject({ href: '/ar/collections/kontor/pennor', count: 97 });
    expect(options.at(-1)).toEqual({ kind: 'all', href: '/ar/products?search=penna', total: 116 });
  });

  it('nothing found: the suggested words and the shortcuts, no "show all"', () => {
    const none = toSuggestResponse({ products: [], completions: ['penna'], search_meta: { mode: 'relaxed', suggestions: ['penna', 'pennor'] } }, 'pnena');
    const options = buildOptions('empty', { typed: 'pnena', data: none, recents: [], shortcuts }, ctx);
    expect(options.map((o) => (o.kind === 'completion' ? o.text : o.kind))).toEqual(['penna', 'pennor', 'shortcut', 'shortcut']);
    expect(completionTexts(none, 'penna')).toEqual(['pennor']);
  });

  it('an error or a missing answer offers nothing to walk', () => {
    expect(buildOptions('error', { typed: 'pen', data, recents: [], shortcuts }, ctx)).toEqual([]);
    expect(buildOptions('loading', { typed: 'pen', data: null, recents: [], shortcuts }, ctx)).toEqual([]);
  });

  it('the arrow keys wrap through the field itself', () => {
    expect(stepActive(-1, 3, 'ArrowDown')).toBe(0);
    expect(stepActive(2, 3, 'ArrowDown')).toBe(-1);
    expect(stepActive(-1, 3, 'ArrowUp')).toBe(2);
    expect(stepActive(0, 3, 'ArrowUp')).toBe(-1);
    expect(stepActive(1, 0, 'ArrowDown')).toBe(-1);
    expect(listingSearchHref('/products', ' röd tröja ')).toBe('/products?search=r%C3%B6d%20tr%C3%B6ja');
  });
});

describe('shortcuts of a header menu', () => {
  it('the links to collections: the top level first, then the level below, at most eight, no duplicate', () => {
    const tree = [
      { label: 'Everything', url: '/products' },
      { label: 'Categories', url: '#', children: [
        { label: 'T-shirts', url: '/collections/t-shirts', children: [{ label: 'Women', url: '/collections/t-shirts/women' }] },
        { label: 'Bags', url: '/sv/collections/bags' },
        { label: 'Bags again', url: '/sv/collections/bags' },
      ] },
      { label: 'Sale', url: '/collections/sale' },
      { label: 'About', url: '/about' },
    ];
    expect(menuShortcuts(tree)).toEqual([
      { label: 'Sale', url: '/collections/sale' },
      { label: 'T-shirts', url: '/collections/t-shirts' },
      { label: 'Bags', url: '/sv/collections/bags' },
    ]);
    const many = Array.from({ length: 12 }, (_, i) => ({ label: `C${i}`, url: `/collections/c${i}` }));
    expect(menuShortcuts(many)).toHaveLength(8);
  });

  it('a menu without collection links offers its top-level entries; an empty menu nothing', () => {
    expect(menuShortcuts([{ label: 'Shop', url: '/products' }, { label: '', url: '/x' }, { label: 'Hash', url: '#' }, { label: 'About', url: '/about' }])).toEqual([
      { label: 'Shop', url: '/products' },
      { label: 'About', url: '/about' },
    ]);
    expect(menuShortcuts([])).toEqual([]);
  });
});

describe('panel settings of a store', () => {
  it('no panel without the app, or with its suggestions switched off (the endpoint answers 404 then)', () => {
    expect(searchPanelSettings(undefined)).toBeNull();
    expect(searchPanelSettings({})).toBeNull();
    expect(searchPanelSettings({ smart_search: { enabled: false } })).toBeNull();
    expect(searchPanelSettings({ smart_search: { enabled: true, settings: { suggest: false } } })).toBeNull();
  });

  it('the shortest text comes from the app setting, 2 when it is absent or out of range', () => {
    expect(searchPanelSettings({ smart_search: { enabled: true } })).toEqual({ minChars: 2 });
    expect(searchPanelSettings({ smart_search: { enabled: true, settings: { suggest: true, min_chars: 4 } } })).toEqual({ minChars: 4 });
    expect(searchPanelSettings({ smart_search: { enabled: true, settings: { min_chars: 9 } } })).toEqual({ minChars: 2 });
    expect(searchPanelSettings({ smart_search: { enabled: true, settings: { min_chars: '3' } } })).toEqual({ minChars: 2 });
  });
});

describe('request and page payload', () => {
  it('the request carries the card payload of the listing when the store has one', () => {
    expect(suggestUrl('demo', 'penna', 'sv', undefined, '2')).toBe('https://api.example.com/api/storefront/demo/search/suggest?q=penna&locale=sv&card=2');
    expect(suggestUrl('demo', 'penna', 'sv')).toBe('https://api.example.com/api/storefront/demo/search/suggest?q=penna&locale=sv');
  });

  it('the texts of the panel reach the client only with the app on', () => {
    const messages = { common: { close: 'Close' }, smartSearch: { recent: 'Recent' } };
    expect(smartSearchClientMessages(messages, true)).toBe(messages);
    const off = smartSearchClientMessages(messages, false);
    expect(off).toEqual({ common: { close: 'Close' } });
    expect(off.common).toBe(messages.common);
    expect(messages.smartSearch).toBeDefined();
    const none = { common: {} };
    expect(smartSearchClientMessages(none, false)).toBe(none);
  });
});
