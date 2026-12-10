import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// catalog.css rules that only CSS can carry (design review 2026-12-10):
// X3 (gallery surface behind white packshots, catalog pages only) and X8
// (the sticky summary on phones collapses to one row). The file is read as
// text: jsdom applies no layout, so the rules themselves are checked.

const css = readFileSync(join(__dirname, 'catalog.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule as [selector list, body], at-rule wrappers flattened. */
function rules(source: string): [string[], string][] {
  const out: [string[], string][] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const selector = m[1].replace(/@media[^{]*\{/g, '').trim();
    out.push([selector.split(',').map((s) => s.trim()), m[2]]);
  }
  return out;
}

const all = rules(css.replace(/@media[^{]*\{/g, ''));

describe('X3: product gallery surface', () => {
  const gallery = all.filter(([selectors]) => selectors.some((s) => s.includes('product-gallery')));

  it('has the surface background and the multiply blend', () => {
    expect(gallery.some(([, body]) => /background-color:\s*var\(--cq-gallery-tone\)/.test(body))).toBe(true);
    expect(gallery.some(([, body]) => /mix-blend-mode:\s*multiply/.test(body))).toBe(true);
    expect(gallery.some(([, body]) => /--cq-gallery-tone:\s*var\(--cq-gallery-surface,\s*var\(--theme-colors-surface/.test(body))).toBe(true);
  });

  it('every gallery selector is scoped to a page with a catalog grid', () => {
    expect(gallery.length).toBeGreaterThan(0);
    for (const [selectors] of gallery) {
      for (const s of selectors) expect(s).toMatch(/^(body:has\(\[data-catalog-grid\]\)|html\[data-catalog-grid\]) \[data-section-key='product-gallery'\]/);
    }
  });
});

describe('X8: sticky summary on phones', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 767px)'));
  const sticky = rules(phone).filter(([selectors]) => selectors.every((s) => s.startsWith('.cq-summary[data-sticky]')));
  const bodyOf = (selector: string) => sticky.find(([selectors]) => selectors.includes(selector))?.[1] ?? '';

  it('lays out as one row: totals beside the button', () => {
    expect(bodyOf('.cq-summary[data-sticky]')).toMatch(/display:\s*flex/);
    expect(bodyOf('.cq-summary[data-sticky] .cq-totals')).toMatch(/flex-wrap:\s*nowrap/);
    expect(bodyOf('.cq-summary[data-sticky] .cq-add')).toMatch(/inline-size:\s*auto/);
  });

  it('hides the band and quiet hints, wraps the other hints and the notice onto their own rows', () => {
    const hidden = sticky.find(([, body]) => /display:\s*none/.test(body))?.[0] ?? [];
    expect(hidden).toEqual(expect.arrayContaining(['.cq-summary[data-sticky] .cq-total-band', '.cq-summary[data-sticky] .cq-hint-quiet:not([data-cq-partial])']));
    expect(bodyOf('.cq-summary[data-sticky] .cq-hint')).toMatch(/flex:\s*1 1 100%/);
    expect(bodyOf('.cq-summary[data-sticky] .cq-status')).toMatch(/flex:\s*1 1 100%/);
  });
});
