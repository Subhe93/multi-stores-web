import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import ar from '@/i18n/messages/ar.json';
import en from '@/i18n/messages/en.json';
import { relatedLabels, searchMetaLabels, toSearchMeta } from '@/lib/searchMeta';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { SearchMetaLine } from '@/components/listing/SearchMetaLine';
import { RelatedDivider, gridCards } from './RelatedDivider';
import { SearchResultsHeading, searchHeadingLabels } from './SearchResultsHeading';

// Smart search stage 2: what the results page says about "related" products
// (API contract: `search_meta.semantic`, `near_only`, `near_ids`).

const rawOf = (messages: unknown) => ({
  raw: (key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages),
});
const labels = searchHeadingLabels(rawOf(en));
const text = (html: string) => html.replace(/<[^>]+>/g, '');
const lineLabels = () => ({ ...searchMetaLabels(rawOf(en), 'listing.'), nearOnly: relatedLabels(rawOf(en)).nearOnly });

// Blocks as the API sends them, read by the parser of the storefront.
const NEAR_ONLY = toSearchMeta({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['p1', 'p2'] })!;
const EXACT_PLUS_NEAR = toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['p3'] })!;
const RELAXED_PLUS_NEAR = toSearchMeta({ mode: 'relaxed', suggestions: ['mugg'], semantic: true, near_ids: ['p3'] })!;

describe('results heading with related products', () => {
  const heading = (meta: Parameters<typeof SearchResultsHeading>[0]['meta'], extra: { empty?: boolean } = {}) =>
    renderToStaticMarkup(<SearchResultsHeading term="parapluie" countText="8 products" meta={meta} labels={labels} hrefFor={(q) => `/products?search=${q}`} {...extra} />);

  it('related products only: the notice says that no product contains the words', () => {
    const html = heading(NEAR_ONLY);
    expect(html).toContain('data-search-near-only=""');
    const notice = html.match(/<p[^>]*data-search-meta[^>]*>[\s\S]*?<\/p>/)![0];
    expect(text(notice)).toBe('No product contains parapluie. Showing related products.');
    expect(notice).toContain('<bdi class="font-semibold">parapluie</bdi>');
    // Not the sentence of a relaxed match.
    expect(html).not.toContain('closest matches');
  });

  it('related products only but none listed: no notice', () => {
    expect(heading(NEAR_ONLY, { empty: true })).not.toContain('data-search-meta');
  });

  it('related products after matching ones: the heading is the one of before', () => {
    expect(heading(EXACT_PLUS_NEAR)).toBe(heading({ mode: 'exact' }));
    expect(heading(RELAXED_PLUS_NEAR)).toBe(heading({ mode: 'relaxed', suggestions: ['mugg'] }));
    expect(heading(EXACT_PLUS_NEAR)).not.toContain('data-search-near-only');
  });

  it('Arabic: the query keeps its own direction inside the sentence', () => {
    const html = renderToStaticMarkup(<SearchResultsHeading term="laptop bag" meta={NEAR_ONLY} labels={searchHeadingLabels(rawOf(ar))} />);
    expect(html).toContain('<bdi class="font-semibold">laptop bag</bdi>');
    expect(html).toContain('border-s-[3px]');
  });
});

describe('search line with related products', () => {
  const line = (meta: Parameters<typeof SearchMetaLine>[0]['meta'], extra: { empty?: boolean; term?: string } = { term: 'parapluie' }) =>
    renderToStaticMarkup(<SearchMetaLine meta={meta} labels={lineLabels} hrefFor={(q) => `/products?search=${q}`} {...extra} />);

  it('related products only: one sentence naming the query', () => {
    const html = line(NEAR_ONLY);
    expect(text(html)).toBe('No product contains parapluie. Showing related products.');
    expect(html).toContain('data-search-near-only=""');
  });

  it('nothing for an empty listing, and the line of before for the other blocks', () => {
    expect(line(NEAR_ONLY, { empty: true, term: 'parapluie' })).toBe('');
    expect(line(EXACT_PLUS_NEAR)).toBe('');
    expect(line(RELAXED_PLUS_NEAR)).toBe(line({ mode: 'relaxed', suggestions: ['mugg'] }));
    // Labels without the new text (an older caller): the line of before.
    expect(renderToStaticMarkup(<SearchMetaLine meta={{ mode: 'corrected', corrected: 'mugg' }} labels={() => searchMetaLabels(rawOf(en), 'listing.')} />)).toBe(
      renderToStaticMarkup(<SearchMetaLine meta={{ mode: 'corrected', corrected: 'mugg' }} labels={lineLabels} term="mgug" />),
    );
  });
});

describe('related divider', () => {
  it('a full-width row of the grid with the heading and what it means', () => {
    const html = renderToStaticMarkup(<RelatedDivider labels={relatedLabels(rawOf(en))} />);
    expect(html).toContain('data-related-divider=""');
    expect(html).toContain('grid-column:1 / -1');
    expect(html).toContain('<h2');
    expect(text(html)).toBe('Related products' + 'These products do not contain your search words but may be what you are looking for.');
    // Logical classes only (RTL safe).
    expect(html).not.toMatch(/\b(ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r)-/);
  });

  it('gridCards leaves the divider out, so a card keeps its product index', () => {
    const grid = document.createElement('div');
    grid.innerHTML = '<a id="a"></a><div data-related-divider=""></div><a id="b"></a>';
    expect(gridCards(grid).map((el) => el.id)).toEqual(['a', 'b']);
    expect(gridCards(null)).toEqual([]);
  });
});
