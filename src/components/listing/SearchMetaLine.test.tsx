import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ar from '@/i18n/messages/ar.json';
import en from '@/i18n/messages/en.json';
import tr from '@/i18n/messages/tr.json';
import { searchMetaLabels, type SearchMeta } from '@/lib/searchMeta';
import { SearchMetaLine } from './SearchMetaLine';

// Smart search line of a product listing, with the real texts.

const labelsOf = (messages: { listing: Record<string, string> }) => () =>
  searchMetaLabels({ raw: (k) => messages.listing[k] });
const href = (q: string) => `/products?search=${encodeURIComponent(q)}`;

function draw(meta: SearchMeta | undefined, props: Partial<Parameters<typeof SearchMetaLine>[0]> = {}) {
  return render(<SearchMetaLine meta={meta} labels={labelsOf(en)} hrefFor={href} {...props} />).container;
}

describe('SearchMetaLine', () => {
  it('renders nothing without a block or for an exact match, and reads no text', () => {
    const labels = vi.fn(labelsOf(en));
    expect(draw(undefined, { labels }).innerHTML).toBe('');
    expect(draw({ mode: 'exact' }, { labels }).innerHTML).toBe('');
    expect(draw({ mode: 'relaxed' }, { labels, empty: true }).innerHTML).toBe('');
    expect(labels).not.toHaveBeenCalled();
  });

  it('corrected: "Showing results for" with the query set apart', () => {
    const c = draw({ mode: 'corrected', corrected: 'troja' });
    const line = c.querySelector('p')!;
    expect(line.textContent).toBe('Showing results for troja');
    expect(line.getAttribute('data-search-meta')).toBe('corrected');
    expect(line.querySelector('bdi')!.textContent).toBe('troja');
    expect(c.querySelector('a')).toBeNull();
    // Also above an empty listing.
    expect(draw({ mode: 'corrected', corrected: 'troja' }, { empty: true }).textContent).toBe('Showing results for troja');
  });

  it('relaxed: the closest-matches sentence, then the suggestion as a link', () => {
    const c = draw({ mode: 'relaxed', suggestions: ['svart mugg'] });
    expect(c.textContent).toBe('No product matches all of your words. Showing the closest matches. Did you mean svart mugg?');
    const link = c.querySelector('a')!;
    expect(link.textContent).toBe('svart mugg');
    expect(link.getAttribute('href')).toBe('/products?search=svart%20mugg');
    expect(draw({ mode: 'relaxed' }).textContent).toBe('No product matches all of your words. Showing the closest matches.');
  });

  it('empty listing: only the suggestion remains', () => {
    const c = draw({ mode: 'relaxed', suggestions: ['mugg', 'kopp'] }, { empty: true });
    expect(c.textContent).toBe('Did you mean mugg, kopp?');
    expect([...c.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/products?search=mugg', '/products?search=kopp']);
  });

  it('in-page listing: the suggestion is a button that hands the query over', () => {
    const onPick = vi.fn();
    const c = draw({ mode: 'relaxed', suggestions: ['mugg'] }, { hrefFor: undefined, onPick });
    expect(c.querySelector('a')).toBeNull();
    const button = c.querySelector('button')!;
    expect(button.getAttribute('type')).toBe('button');
    fireEvent.click(button);
    expect(onPick).toHaveBeenCalledWith('mugg');
  });

  it('without a way to follow a suggestion none is offered', () => {
    expect(draw({ mode: 'relaxed', suggestions: ['mugg'] }, { hrefFor: undefined, empty: true }).innerHTML).toBe('');
  });

  it('the query is text, never markup', () => {
    const c = draw({ mode: 'corrected', corrected: '<img src=x onerror=alert(1)>' });
    expect(c.querySelector('img')).toBeNull();
    expect(c.querySelector('bdi')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('word order follows the language (query first in Turkish, isolated in Arabic)', () => {
    expect(draw({ mode: 'corrected', corrected: 'troja' }, { labels: labelsOf(tr) }).textContent).toBe('troja için sonuçlar gösteriliyor');
    const c = draw({ mode: 'relaxed', suggestions: ['mugg'] }, { labels: labelsOf(ar), empty: true });
    expect(c.textContent).toBe('هل تقصد mugg؟');
    expect(c.querySelector('a bdi')!.textContent).toBe('mugg');
  });
});
