import { act, fireEvent, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import en from '@/i18n/messages/en.json';
import sv from '@/i18n/messages/sv.json';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { SEARCH_HOST_ATTR, SEARCH_OPEN_EVENT, announceSearchTerm, onSearchOpen } from '@/lib/smartSearch/host';
import { ChangeSearchButton, OwnSearchField, SearchBannerGate } from './SearchPageParts.client';
import { SearchResultsHeading, SearchZeroState, searchHeadingLabels } from './SearchResultsHeading';

// The heading of a results page (store app `smart_search`): the term, the
// count, what the search did with the text, and the "nothing found" state.

const rawOf = (messages: unknown) => ({
  raw: (key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages),
});
const labels = searchHeadingLabels(rawOf(en));
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const tag = (html: string, name: string) => html.match(new RegExp(`<${name}[\\s\\S]*?</${name}>`))?.[0] ?? '';
const part = (html: string, attr: string) => html.match(new RegExp(`<(\\w+)[^>]*${attr}[^>]*>[\\s\\S]*?</\\1>`))?.[0] ?? '';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('search results heading', () => {
  it('names the term in the one h1, with the count beside it', () => {
    const html = renderToStaticMarkup(<SearchResultsHeading term="penna" countText="116 products" meta={{ mode: 'exact' }} labels={labels} />);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // Read out as a sentence, shown as the term alone.
    expect(text(tag(html, 'h1'))).toBe('Search results for “penna”');
    expect(html).toContain('<span class="sr-only">Search results for </span>');
    expect(text(part(html, 'data-search-count'))).toBe('116 products');
    expect(html).not.toContain('data-search-meta');
  });

  it('a correction: the corrected text is the title, the notice tells both', () => {
    const html = renderToStaticMarkup(
      <SearchResultsHeading term="pena" countText="116 products" meta={{ mode: 'corrected', corrected: 'penna' }} labels={labels} />,
    );
    expect(text(part(html, 'data-search-term'))).toBe('“penna”');
    expect(text(part(html, 'data-search-meta="corrected"'))).toBe('You searched for pena. Showing results for penna');
    // The API has no way to force the original spelling: no such link.
    expect(part(html, 'data-search-meta')).not.toContain('<a');
  });

  it('closest matches: the sentence and the suggestions as links that keep the filters', () => {
    const html = renderToStaticMarkup(
      <SearchResultsHeading
        term="svart mugg xyz"
        countText="5 products"
        meta={{ mode: 'relaxed', suggestions: ['svart mugg', 'mugg'] }}
        labels={labels}
        hrefFor={(q) => `/products?search=${encodeURIComponent(q)}&sort=name`}
      />,
    );
    const note = part(html, 'data-search-meta="relaxed"');
    expect(text(note)).toBe('No product matches all of your words. Showing the closest matches. Did you mean svart mugg, mugg?');
    expect(note.replace(/&amp;/g, '&')).toContain('href="/products?search=svart%20mugg&sort=name"');
  });

  it('nothing shown: no count, the "closest matches" sentence is dropped, suggestions stay', () => {
    const onPick = vi.fn();
    const { container } = render(
      <SearchResultsHeading term="xyz" meta={{ mode: 'relaxed', suggestions: ['mugg'] }} labels={labels} empty onPick={onPick} />,
    );
    expect(container.querySelector('[data-search-count]')).toBeNull();
    expect(container.querySelector('[data-search-meta]')?.textContent).toBe('Did you mean mugg?');
    fireEvent.click(container.querySelector('[data-search-meta] button')!);
    expect(onPick).toHaveBeenCalledWith('mugg');
  });

  it('every language has the texts, with one slot where a query goes', () => {
    const l = searchHeadingLabels(rawOf(sv));
    expect(l.eyebrow).toBe('Sökresultat');
    for (const slotted of [l.resultsFor, l.youSearched, l.corrected, l.didYouMean, l.noResultsTitle]) {
      expect(slotted.split('{query}')).toHaveLength(2);
    }
    expect(l.tips).toHaveLength(2);
  });

  it('the zero state names the term, gives tips and leads to the whole catalogue', () => {
    const html = renderToStaticMarkup(
      <SearchZeroState term="xyzq" labels={labels} browseHref="/ar/products">
        <button type="button">Reset filters</button>
      </SearchZeroState>,
    );
    expect(text(tag(html, 'h2'))).toBe('No results for “xyzq”');
    expect(html).toContain('Check the spelling.');
    expect(html).toContain('Reset filters');
    expect(html).toContain('href="/ar/products"');
  });
});

describe('client parts of the results page', () => {
  it('with a search host in the header: the button opens the panel on the term, the own field is left out', () => {
    const host = document.createElement('form');
    host.setAttribute(SEARCH_HOST_ATTR, '');
    document.body.appendChild(host);
    const opened = vi.fn(() => true);
    const off = onSearchOpen(opened);
    const { container } = render(
      <>
        <ChangeSearchButton term="penna" label="Change search" />
        <OwnSearchField>
          <input name="own" />
        </OwnSearchField>
      </>,
    );
    expect(container.querySelector('input[name="own"]')).toBeNull();
    fireEvent.click(container.querySelector('button')!);
    expect(opened).toHaveBeenCalledWith('penna');
    off();
  });

  it('without a host: no button, the listing keeps its own field', () => {
    const { container } = render(
      <>
        <ChangeSearchButton term="penna" label="Change search" />
        <OwnSearchField>
          <input name="own" />
        </OwnSearchField>
      </>,
    );
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('input[name="own"]')).not.toBeNull();
    // The server assumes a host (one field in the markup that is sent).
    expect(renderToStaticMarkup(<OwnSearchField><input name="own" /></OwnSearchField>)).toBe('');
  });

  it('only the first host answers an open request', () => {
    const first = vi.fn(() => false);
    const second = vi.fn(() => true);
    const third = vi.fn(() => true);
    const offs = [onSearchOpen(first), onSearchOpen(second), onSearchOpen(third)];
    window.dispatchEvent(new CustomEvent(SEARCH_OPEN_EVENT, { detail: { query: 'x' } }));
    expect([first.mock.calls.length, second.mock.calls.length, third.mock.calls.length]).toEqual([1, 1, 0]);
    offs.forEach((off) => off());
  });

  it('the page banner leaves while a search is shown and comes back when it ends', () => {
    const { container } = render(
      <SearchBannerGate searching={false}>
        <h1>Products</h1>
      </SearchBannerGate>,
    );
    expect(container.querySelector('h1')).not.toBeNull();
    act(() => announceSearchTerm('penna'));
    expect(container.querySelector('h1')).toBeNull();
    act(() => announceSearchTerm(''));
    expect(container.querySelector('h1')).not.toBeNull();
    expect(renderToStaticMarkup(<SearchBannerGate searching><h1>Products</h1></SearchBannerGate>)).toBe('');
  });
});
