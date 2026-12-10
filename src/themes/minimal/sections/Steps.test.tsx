import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { stepsGridClass, stepsSection } from './Steps';

// X9: the steps grid stacks on phones, shows two per row from `sm` and the
// configured count from `md` (it used to force the count on every width).

const Steps = stepsSection.Component;
const items = [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }];

describe('Steps responsive columns', () => {
  it('maps the configured count to the md breakpoint only', () => {
    expect(stepsGridClass(2)).toBe('grid-cols-1 sm:grid-cols-2 md:grid-cols-2');
    expect(stepsGridClass(3)).toBe('grid-cols-1 sm:grid-cols-2 md:grid-cols-3');
    expect(stepsGridClass(4)).toBe('grid-cols-1 sm:grid-cols-2 md:grid-cols-4');
    // A value outside the table falls back to three columns.
    expect(stepsGridClass(2.5)).toBe('grid-cols-1 sm:grid-cols-2 md:grid-cols-3');
  });

  it('renders the responsive classes and no fixed inline column template', () => {
    const html = renderToStaticMarkup(
      <Steps settings={{ columns: 4 }} content={{ items }} locale="sv" primaryLocale="sv" storeSlug="s" />,
    );
    expect(html).toContain('grid-cols-1 sm:grid-cols-2 md:grid-cols-4');
    expect(html).not.toContain('grid-template-columns');
  });

  it('draws no connector after the last item of a row (md+ columns)', () => {
    const count = (html: string) => (html.match(/inset-s-1\/2/g) ?? []).length;
    const three = renderToStaticMarkup(<Steps settings={{ columns: 3 }} content={{ items: [...items, { title: 'E' }, { title: 'F' }] }} locale="sv" primaryLocale="sv" storeSlug="s" />);
    // 6 items, 3 columns: connectors after items 1, 2, 4, 5 only.
    expect(count(three)).toBe(4);
    expect(three).not.toContain('left-1/2');
    const two = renderToStaticMarkup(<Steps settings={{ columns: 2 }} content={{ items }} locale="sv" primaryLocale="sv" storeSlug="s" />);
    expect(count(two)).toBe(2);
    const off = renderToStaticMarkup(<Steps settings={{ columns: 2, show_connector: false }} content={{ items }} locale="sv" primaryLocale="sv" storeSlug="s" />);
    expect(count(off)).toBe(0);
  });

  it('clamps out-of-range settings (1 to 2, 9 to 4)', () => {
    const one = renderToStaticMarkup(<Steps settings={{ columns: 1 }} content={{ items }} locale="sv" primaryLocale="sv" storeSlug="s" />);
    expect(one).toContain('md:grid-cols-2');
    const nine = renderToStaticMarkup(<Steps settings={{ columns: 9 }} content={{ items }} locale="sv" primaryLocale="sv" storeSlug="s" />);
    expect(nine).toContain('md:grid-cols-4');
  });
});
