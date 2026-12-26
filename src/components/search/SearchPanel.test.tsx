import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import en from '@/i18n/messages/en.json';

// The instant search panel (store app `smart_search`): what the two hosts
// of the header do with the keyboard, the suggest answers, a failing or
// missing endpoint, and the dialog of phones.

const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: '/' }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => nav.pathname }));
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The lazy boundary is the real panel here.
vi.mock('./lazySearch', async () => {
  const mod = await import('./SearchPanel.client');
  return { SearchDropdownLazy: mod.SearchDropdown, SearchSheetLazy: mod.SearchSheet, preloadSearchPanel: () => undefined, preloadSearchPanelWhenIdle: () => () => undefined };
});
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ currency: 'SEK' }) }));
vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api', resolveMediaUrl: (url: string) => `https://api.example.com${url}` }));
vi.mock('@/components/StoreImage', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  StoreImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

import { announceSearchTerm } from '@/lib/smartSearch/host';
import { addRecentSearch, readRecentSearches } from '@/lib/smartSearch/recent';
import { isSuggestOff, resetSuggestOffForTest } from '@/lib/smartSearch/suggest';
import { suggestEnvelope } from '@/test/fixtures/searchSuggest';
import { SmartSearchField, SmartSearchLink } from './SmartSearchHosts.client';
import { SUGGEST_DEBOUNCE_MS, type SearchPanelConfig } from './useSearchPanel';

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

const CONFIG: SearchPanelConfig = {
  storeSlug: 'demo',
  locale: 'sv',
  lp: '',
  action: '/products',
  shortcuts: [
    { label: 'Kläder', url: '/collections/klader' },
    { label: 'Väskor', url: '/collections/vaskor' },
  ],
  submitTarget: (text) => (/^[A-Z]{2}\d{4}$/.test(text.trim()) ? `/go/${text.trim()}?from=search` : text.trim() ? `/products?search=${encodeURIComponent(text.trim())}` : '/products'),
};
const LABELS = { search: 'Search', searchLabel: 'Search products or article number', searchPlaceholder: 'Product or article no.' };

function Wrap({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <div className="store-root">{children}</div>
    </NextIntlClientProvider>
  );
}

function drawField(config = CONFIG) {
  const view = render(
    <Wrap>
      <SmartSearchField config={config} dir="ltr" labels={LABELS} borderColor="#ddd" className="flex" />
      <button type="button">outside</button>
    </Wrap>,
  );
  return { ...view, input: view.container.querySelector<HTMLInputElement>('input[name="search"]')! };
}

const type = (input: HTMLInputElement, text: string) => fireEvent.change(input, { target: { value: text } });
const key = (el: Element, k: string, init: Record<string, unknown> = {}) => fireEvent.keyDown(el, { key: k, ...init });
const activeText = (input: HTMLInputElement) => {
  const id = input.getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim() : null;
};
const listbox = () => screen.getByRole('listbox');
const options = () => within(listbox()).getAllByRole('option');

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSuggestOffForTest();
  nav.push.mockReset();
  nav.pathname = '/';
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => answer(suggestEnvelope()));
  vi.stubGlobal('fetch', fetchMock);
  document.body.style.overflow = '';
});

describe('search field of the header (combobox)', () => {
  it('server markup: a plain GET form to the listing, marked as the search host, panel closed', () => {
    const { container, input } = drawField();
    const form = container.querySelector('form')!;
    expect(form.getAttribute('method')).toBe('get');
    expect(form.getAttribute('action')).toBe('/products');
    expect(form.hasAttribute('data-smart-search-host')).toBe(true);
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.hasAttribute('aria-controls')).toBe(false);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('before typing: recent searches (removable) and the shortcuts, no request', async () => {
    addRecentSearch('demo', 'mugg');
    addRecentSearch('demo', 'penna');
    const { input } = drawField();
    fireEvent.focus(input);
    await screen.findByRole('listbox');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-controls')).toBe(listbox().id);
    expect(options().map((o) => o.textContent)).toEqual(['penna', 'mugg', 'Kläder', 'Väskor']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove mugg from recent searches' }));
    expect(options().map((o) => o.textContent)).toEqual(['penna', 'Kläder', 'Väskor']);
    expect(readRecentSearches('demo')).toEqual(['penna']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(options().map((o) => o.textContent)).toEqual(['Kläder', 'Väskor']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('typing asks once after the pause (older keystrokes are dropped), one character asks nothing', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'p');
    await act(() => new Promise((r) => setTimeout(r, SUGGEST_DEBOUNCE_MS + 60)));
    expect(fetchMock).not.toHaveBeenCalled();
    type(input, 'pe');
    type(input, 'pen');
    type(input, 'penna');
    // The placeholder rows stand in while the answer is on its way.
    expect(document.querySelector('[data-search-skeleton]')).not.toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/api/storefront/demo/search/suggest?q=penna&locale=sv');
    await screen.findByText('Show all 116 results');
    expect(options().map((o) => o.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'kulspetspenna',
      'penna touch',
      'pennset',
      'Pennor97',
      'Pennset',
      expect.stringContaining('Besky Kulspetspenna'),
      expect.stringContaining('Penna Touch Röd'),
      expect.stringContaining('Tröja med pennficka'),
      'Show all 116 results',
    ]);
    // The matched part of a title is emphasised; the price is the card's.
    expect([...listbox().querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['penna', 'Penna']);
    expect(listbox().textContent?.replace(/[\u00a0\u202f]/g, ' ')).toContain('SEK 12.50');
    // Typing the same text again is answered from the page's cache.
    type(input, 'penn');
    type(input, 'penna');
    await act(() => new Promise((r) => setTimeout(r, SUGGEST_DEBOUNCE_MS + 60)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('arrow keys walk the options, Enter opens the chosen product and remembers the search', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await screen.findByText('Show all 116 results');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key(input, 'ArrowUp');
    expect(activeText(input)).toBe('Show all 116 results');
    key(input, 'ArrowDown');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    key(input, 'ArrowDown');
    expect(activeText(input)).toBe('kulspetspenna');
    for (let i = 0; i < 5; i += 1) key(input, 'ArrowDown');
    expect(activeText(input)).toContain('Besky Kulspetspenna');
    expect(document.getElementById(input.getAttribute('aria-activedescendant')!)?.getAttribute('aria-selected')).toBe('true');
    expect(within(listbox()).getAllByRole('option', { selected: true })).toHaveLength(1);
    key(input, 'Enter');
    expect(nav.push).toHaveBeenCalledWith('/products/besky-bl8093');
    expect(readRecentSearches('demo')).toEqual(['penna']);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  });

  it('Enter on a suggested word fills the field and searches for it; Enter on "show all" opens the listing', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await screen.findByText('Show all 116 results');
    key(input, 'ArrowDown');
    key(input, 'Enter');
    expect(input.value).toBe('kulspetspenna');
    expect(nav.push).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(String(fetchMock.mock.calls[1][0])).toContain('q=kulspetspenna&');
    await waitFor(() => expect(listbox().getAttribute('aria-busy') ?? document.querySelector('[aria-busy]')).toBeNull());
    key(input, 'ArrowUp');
    key(input, 'Enter');
    expect(nav.push).toHaveBeenCalledWith('/products?search=kulspetspenna');
  });

  it('Enter without a chosen option submits as the header did: the listing, or the code page for a code', async () => {
    const { input, container } = drawField();
    fireEvent.focus(input);
    type(input, 'röd tröja');
    fireEvent.submit(container.querySelector('form')!);
    expect(nav.push).toHaveBeenLastCalledWith('/products?search=r%C3%B6d%20tr%C3%B6ja');
    fireEvent.focus(input);
    type(input, 'MJ1867');
    fireEvent.submit(container.querySelector('form')!);
    expect(nav.push).toHaveBeenLastCalledWith('/go/MJ1867?from=search');
    expect(readRecentSearches('demo')).toEqual(['MJ1867', 'röd tröja']);
  });

  it('Escape and a press outside close the panel; the arrow key opens it again', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    await screen.findByRole('listbox');
    key(input, 'Escape');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(input.getAttribute('aria-expanded')).toBe('false');
    key(input, 'ArrowDown');
    await screen.findByRole('listbox');
    fireEvent.mouseDown(screen.getByRole('button', { name: 'outside' }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    // A press inside the panel keeps it.
    fireEvent.click(input);
    fireEvent.mouseDown(await screen.findByRole('listbox'));
    expect(screen.queryByRole('listbox')).not.toBeNull();
  });

  it('a navigation closes the panel', async () => {
    const view = drawField();
    fireEvent.focus(view.input);
    await screen.findByRole('listbox');
    nav.pathname = '/products/besky';
    view.rerender(
      <Wrap>
        <SmartSearchField config={CONFIG} dir="ltr" labels={LABELS} borderColor="#ddd" className="flex" />
      </Wrap>,
    );
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  });

  it('a correction is told above the results', async () => {
    fetchMock.mockImplementation(async () => answer(suggestEnvelope({ search_meta: { mode: 'corrected', corrected: 'penna' } })));
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'pena');
    const note = await waitFor(() => {
      const el = document.querySelector('[data-search-dropdown] [data-search-meta="corrected"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(note.textContent).toBe('Showing results for penna');
  });

  it('nothing found: tips, the suggested words and the shortcuts, no "show all"', async () => {
    fetchMock.mockImplementation(async () => answer(suggestEnvelope({ total: 0, products: [], collections: [], completions: ['penna'] })));
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'pnxq');
    await screen.findByText('Check the spelling.');
    expect(document.querySelector('[data-search-panel]')?.getAttribute('data-search-panel')).toBe('empty');
    expect(screen.getByText('pnxq').closest('p')?.textContent).toBe('No results for pnxq');
    expect(options().map((o) => o.textContent)).toEqual(['penna', 'Kläder', 'Väskor']);
    expect(screen.queryByText(/Show all/)).toBeNull();
    expect(screen.getByRole('link', { name: 'See all products' }).getAttribute('href')).toBe('/products');
  });

  it('a failing endpoint leaves the plain search: an alert with a button to the listing', async () => {
    fetchMock.mockImplementation(async () => answer({}, 500));
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Suggestions are not available right now');
    expect(isSuggestOff('demo')).toBe(false);
    fireEvent.click(within(alert).getByRole('button'));
    expect(nav.push).toHaveBeenCalledWith('/products?search=penna');
  });

  it('a 404 (app off or an older API) switches the panel off for the session, silently', async () => {
    fetchMock.mockImplementation(async () => answer({ message: 'Not found' }, 404));
    const { input, container } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(isSuggestOff('demo')).toBe(true);
    expect(window.sessionStorage.getItem('ms.search.off.demo')).toBe('1');
    // Typing and the arrow keys no longer open or ask anything; Enter still searches.
    type(input, 'pennor');
    key(input, 'ArrowDown');
    await act(() => new Promise((r) => setTimeout(r, SUGGEST_DEBOUNCE_MS + 60)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.submit(container.querySelector('form')!);
    expect(nav.push).toHaveBeenCalledWith('/products?search=pennor');
  });
});

describe('search link of the header (dialog)', () => {
  const drawLink = (fallback?: ReactNode) =>
    render(
      <Wrap>
        <SmartSearchLink
          config={CONFIG}
          dir="rtl"
          label="Open search"
          placeholder="Product or article no."
          inputLabel="Search products"
          className="toggle"
          fallback={fallback}
        >
          <span>icon</span>
        </SmartSearchLink>
      </Wrap>,
    );

  it('a link to the listing that opens the dialog; a modified click is left to the browser', async () => {
    drawLink();
    const link = screen.getByRole('link', { name: 'Open search' });
    expect(link.getAttribute('href')).toBe('/products');
    expect(link.hasAttribute('data-smart-search-host')).toBe(true);
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fireEvent.click(link)).toBe(false);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    // Inside the theme scope, right to left as the store.
    expect(dialog.closest('.store-root')).not.toBeNull();
    expect(dialog.closest('[dir]')?.getAttribute('dir')).toBe('rtl');
    const input = within(dialog).getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(document.body.style.overflow).toBe('hidden');
    expect(within(dialog).getByRole('listbox')).not.toBeNull();
  });

  it('Tab stays inside, Escape closes, the focus goes back and the page scrolls again', async () => {
    // jsdom lays nothing out: every element counts as shown.
    const rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    drawLink();
    const link = screen.getByRole('link', { name: 'Open search' });
    link.focus();
    fireEvent.click(link);
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    const close = within(dialog).getByRole('button', { name: 'Close search' });
    close.focus();
    expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(close);
    key(close, 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(link);
    expect(document.body.style.overflow).toBe('');
    rects.mockRestore();
  });

  it('typing in the dialog suggests; choosing a product leaves it', async () => {
    drawLink();
    fireEvent.click(screen.getByRole('link', { name: 'Open search' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('combobox') as HTMLInputElement;
    type(input, 'penna');
    await within(dialog).findByText('Show all 116 results');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear search text' }));
    expect(input.value).toBe('');
    type(input, 'penna');
    const product = await within(dialog).findByRole('option', { name: /Besky Kulspetspenna/ });
    expect(product.getAttribute('href')).toBe('/products/besky-bl8093');
    fireEvent.click(product);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(readRecentSearches('demo')).toEqual(['penna']);
  });

  it('once the endpoint is gone for the session the header shows what it had before', async () => {
    window.sessionStorage.setItem('ms.search.off.demo', '1');
    drawLink(<button type="button">old toggle</button>);
    await screen.findByText('old toggle');
    expect(screen.queryByRole('link', { name: 'Open search' })).toBeNull();
    expect(document.querySelector('[data-smart-search-host]')).toBeNull();
  });
});

describe('search field of the header: finishing', () => {
  it('opens wide with a clear button that empties the field and keeps the panel', async () => {
    const { container, input } = drawField();
    const form = container.querySelector('form')!;
    expect(form.className).toContain('max-w-xs');
    expect(container.querySelector('[data-search-clear]')).toBeNull();
    fireEvent.focus(input);
    type(input, 'penna');
    expect(form.className).toContain('max-w-[30rem]');
    fireEvent.click(container.querySelector('[data-search-clear]')!);
    expect(input.value).toBe('');
    expect(screen.queryByRole('listbox')).not.toBeNull();
    expect(container.querySelector('[data-search-clear]')).toBeNull();
  });

  it('follows the term of the listing while closed (clear search, a picked suggestion), not while the shopper types', async () => {
    const { input } = drawField();
    act(() => announceSearchTerm('mugg'));
    expect(input.value).toBe('mugg');
    act(() => announceSearchTerm(''));
    expect(input.value).toBe('');
    fireEvent.focus(input);
    type(input, 'pen');
    act(() => announceSearchTerm('mugg'));
    expect(input.value).toBe('pen');
  });

  it('shows the term of the results page and is empty again on another page', async () => {
    window.history.replaceState(null, '', '/products?search=penna');
    nav.pathname = '/products';
    const view = drawField();
    expect(view.input.value).toBe('penna');
    window.history.replaceState(null, '', '/');
    nav.pathname = '/';
    view.rerender(
      <Wrap>
        <SmartSearchField config={CONFIG} dir="ltr" labels={LABELS} borderColor="#ddd" className="flex" />
        <button type="button">outside</button>
      </Wrap>,
    );
    expect(view.input.value).toBe('');
  });

  it('the app setting decides the shortest text that is asked', async () => {
    const { input } = drawField({ ...CONFIG, minChars: 4 });
    fireEvent.focus(input);
    type(input, 'pen');
    await act(() => new Promise((r) => setTimeout(r, SUGGEST_DEBOUNCE_MS + 60)));
    expect(fetchMock).not.toHaveBeenCalled();
    type(input, 'penn');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('products are picture cards with the title and the price; categories carry their count', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await screen.findByText('Show all 116 results');
    const cards = [...listbox().querySelectorAll('[data-search-product]')];
    expect(cards).toHaveLength(3);
    expect(cards[0].querySelector('img')).not.toBeNull();
    expect(within(listbox()).getByRole('option', { name: /Pennor/ }).textContent).toBe('Pennor97');
  });
  // Smart search stage 2: "related" products the search added (`search_meta.near_ids`).
  it('related products get their own group after the matching ones; the keyboard order is the same', async () => {
    const near = '00000000-0000-4000-8000-000000000003';
    fetchMock.mockImplementation(async () => answer(suggestEnvelope({ search_meta: { mode: 'exact', semantic: true, near_ids: [near] } })));
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await screen.findByText('Show all 116 results');
    const groups = [...listbox().querySelectorAll('[role="group"]')].filter((g) => g.querySelector('[data-search-product]'));
    expect(groups.map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['Products', 'Related products']);
    expect(groups.map((g) => g.querySelectorAll('[data-search-product]').length)).toEqual([2, 1]);
    expect(groups[1].hasAttribute('data-search-related')).toBe(true);
    expect(groups[1].textContent).toContain('Tröja med pennficka');
    // Options in the order of the answer: the related product is the last card, before "show all".
    const labels = options().map((o) => o.textContent);
    expect(labels.at(-2)).toContain('Tröja med pennficka');
    expect(labels.at(-1)).toBe('Show all 116 results');
    expect(listbox().querySelectorAll('[data-search-product]')).toHaveLength(3);
  });

  it('related products only: one "Related products" group and a notice naming the query', async () => {
    const ids = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
    fetchMock.mockImplementation(async () =>
      answer(suggestEnvelope({ total: 3, completions: [], collections: [], search_meta: { mode: 'relaxed', semantic: true, near_only: true, near_ids: ids } })),
    );
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'parapluie');
    const note = await waitFor(() => {
      const el = document.querySelector('[data-search-dropdown] [data-search-meta="relaxed"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(note.textContent).toBe('No product contains parapluie. Showing related products.');
    const groups = [...listbox().querySelectorAll('[role="group"]')];
    expect(groups).toHaveLength(1);
    expect(document.getElementById(groups[0].getAttribute('aria-labelledby')!)!.textContent).toBe('Related products');
    expect(groups[0].querySelectorAll('[data-search-product]')).toHaveLength(3);
  });

  it('an answer without the related keys keeps the one "Products" group of before', async () => {
    const { input } = drawField();
    fireEvent.focus(input);
    type(input, 'penna');
    await screen.findByText('Show all 116 results');
    const shape = () => {
      const groups = [...listbox().querySelectorAll('[role="group"]')].filter((g) => g.querySelector('[data-search-product]'));
      return groups.map((g) => [g.className, document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent, g.querySelectorAll('[data-search-product]').length, g.parentElement!.className]);
    };
    const before = shape();
    expect(before.map((g) => g.slice(1, 3))).toEqual([['Products', 3]]);
    expect(listbox().querySelector('[data-search-related]')).toBeNull();
    // `semantic` alone (no related product among the cards) changes nothing.
    fetchMock.mockImplementation(async () => answer(suggestEnvelope({ query: 'pennan', search_meta: { mode: 'exact', semantic: true } })));
    type(input, 'pennan');
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(listbox().querySelector('[aria-busy]')).toBeNull());
    expect(shape()).toEqual(before);
    expect(listbox().querySelector('[data-search-related]')).toBeNull();
  });
});
