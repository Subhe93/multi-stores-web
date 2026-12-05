import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_PRODUCT_CONTENT_SECTIONS, PRODUCT_CONTENT_SLOT_KEY } from '@multi-stores/core/product-content';
import type { SectionInstance } from '@/themes/types';
import {
  PRODUCT_CONTENT_READ_TIMEOUT_MS,
  composeProductSections,
  demoteContentHeadings,
  hasProductContent,
  productContentSections,
  withinTimeLimit,
} from './productContent';

// M180: composition of the published product template with one product's
// own content sections (plan 3.3, rules 1 to 5).

function sec(id: string, key: string, sort_order: number, extra: Partial<SectionInstance> = {}): SectionInstance {
  return { id, section_key: key, sort_order, settings: {}, translations: [{ locale: 'en', content: { text: id } }], ...extra };
}

const slot = (id: string, sort_order: number, extra: Partial<SectionInstance> = {}) =>
  sec(id, PRODUCT_CONTENT_SLOT_KEY, sort_order, { translations: [], ...extra });

/** `id@sort_order` of the root rows in render order, then `id<parent` of nested rows. */
function shape(sections: SectionInstance[]): string[] {
  const roots = sections.filter((s) => !s.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const nested = sections.filter((s) => s.parent_id);
  return [...roots.map((s) => `${s.id}@${s.sort_order}`), ...nested.map((s) => `${s.id}<${s.parent_id}`)];
}

const CONTENT = [sec('c1', 'rich-text', 0), sec('c2', 'faq-list', 1)];

describe('rule 1: no content', () => {
  const template = [sec('t1', 'product-page', 0), sec('t2', 'rich-text', 5)];

  it('returns a template without a slot as it is (same array, same rows)', () => {
    for (const content of [null, undefined, []]) {
      expect(composeProductSections(template, content)).toBe(template);
    }
  });

  it('removes every slot row and leaves the other rows untouched', () => {
    const withSlots = [template[0]!, slot('s1', 1), template[1]!, sec('row', 'layout-row', 7), slot('s2', 0, { parent_id: 'row' })];
    const out = composeProductSections(withSlots, null);
    expect(out.map((s) => s.id)).toEqual(['t1', 't2', 'row']);
    expect(out[0]).toBe(template[0]);
    expect(out[1]).toBe(template[1]);
    // No renumbering without content.
    expect(out.map((s) => s.sort_order)).toEqual([0, 5, 7]);
  });

  it('content that holds nothing usable counts as no content', () => {
    const useless = [sec('x', 'hero-banner', 0), sec('y', 'rich-text', 1, { is_hidden: true })];
    expect(composeProductSections(template, useless)).toBe(template);
  });

  it('a missing template yields an empty list', () => {
    expect(composeProductSections(null, null)).toEqual([]);
    expect(composeProductSections(undefined, CONTENT)).toEqual([]);
  });
});

describe('rule 2: a root slot is replaced by the content', () => {
  it('places the content where the slot is', () => {
    const template = [sec('t1', 'product-buy', 0), slot('s1', 1), sec('t2', 'product-tabs', 2)];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['t1@0', 'c1@1', 'c2@2', 't2@3']);
  });

  it('follows sort_order, not the order of the array', () => {
    const template = [sec('t2', 'product-tabs', 20), slot('s1', 10), sec('t1', 'product-buy', 0)];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['t1@0', 'c1@1', 'c2@2', 't2@3']);
  });

  it('two slots: the first one holds the content, the other is removed', () => {
    const template = [slot('s1', 0), sec('t1', 'product-page', 1), slot('s2', 2)];
    const out = composeProductSections(template, CONTENT);
    expect(shape(out)).toEqual(['c1@0', 'c2@1', 't1@2']);
    expect(out.some((s) => s.section_key === PRODUCT_CONTENT_SLOT_KEY)).toBe(false);
  });

  it('a nested slot is not a position: it is removed and the content is appended', () => {
    const template = [
      sec('row', 'layout-row', 0),
      sec('g', 'product-gallery', 0, { parent_id: 'row' }),
      slot('s1', 1, { parent_id: 'row' }),
      sec('t2', 'product-tabs', 1),
    ];
    const out = composeProductSections(template, CONTENT);
    expect(shape(out)).toEqual(['row@0', 't2@1', 'c1@2', 'c2@3', 'g<row']);
    // The nested row keeps its own order inside the container.
    expect(out.find((s) => s.id === 'g')).toBe(template[1]);
  });

  it('a nested slot next to a root slot: the root one wins', () => {
    const template = [sec('row', 'layout-row', 0), slot('n', 0, { parent_id: 'row' }), slot('s1', 1), sec('t2', 'product-tabs', 2)];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['row@0', 'c1@1', 'c2@2', 't2@3']);
  });
});

describe('rule 3: no slot', () => {
  it('places the content under the product, above a products row', () => {
    const template = [sec('t1', 'product-page', 0), sec('t2', 'featured-products', 4)];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['t1@0', 'c1@1', 'c2@2', 't2@3']);
  });

  it('goes after the last product block, a product slider does not count', () => {
    const template = [
      sec('row', 'layout-row', 0),
      sec('g', 'product-gallery', 0, { parent_id: 'row' }),
      sec('faq', 'product-faq', 1),
      sec('rel', 'product-slider', 2),
      sec('txt', 'rich-text', 3),
    ];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['row@0', 'faq@1', 'c1@2', 'c2@3', 'rel@4', 'txt@5', 'g<row']);
  });

  it('a container holding product blocks counts as a product row', () => {
    const template = [
      sec('row', 'layout-row', 0),
      sec('col', 'layout-column', 0, { parent_id: 'row' }),
      sec('buy', 'product-buy', 0, { parent_id: 'col' }),
      sec('rel', 'product-slider', 1),
    ];
    expect(shape(composeProductSections(template, CONTENT)).slice(0, 4)).toEqual(['row@0', 'c1@1', 'c2@2', 'rel@3']);
  });

  it('a hidden product block is not a position', () => {
    const template = [sec('t1', 'product-page', 0), sec('rel', 'product-slider', 1), sec('h', 'product-faq', 2, { is_hidden: true })];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['t1@0', 'c1@1', 'c2@2', 'rel@3', 'h@4']);
  });

  it('a template without a product section gets the content at the end', () => {
    const template = [sec('t1', 'rich-text', 0), sec('t2', 'featured-products', 4)];
    expect(shape(composeProductSections(template, CONTENT))).toEqual(['t1@0', 't2@1', 'c1@2', 'c2@3']);
  });
});

describe('rule 4: numbering and root rows', () => {
  it('renumbers root rows 0..n-1 and forces content rows to the root', () => {
    const template = [sec('t1', 'product-page', 3), sec('t2', 'rich-text', 9)];
    const content = [sec('c2', 'faq-list', 8), sec('c1', 'rich-text', 2, { parent_id: undefined })];
    const out = composeProductSections(template, content);
    expect(shape(out)).toEqual(['t1@0', 'c1@1', 'c2@2', 't2@3']);
    for (const id of ['c1', 'c2']) expect(out.find((s) => s.id === id)?.parent_id).toBeNull();
  });

  it('does not mutate its inputs', () => {
    const template = [sec('t1', 'product-page', 3), slot('s1', 4)];
    const content = [sec('c1', 'rich-text', 7, { settings: { heading_level: 'h1' } })];
    const before = JSON.stringify([template, content]);
    composeProductSections(template, content);
    expect(JSON.stringify([template, content])).toBe(before);
  });
});

describe('rule 5: safety net over the content rows', () => {
  const template = [sec('t1', 'product-page', 0)];

  it('drops keys outside the allow-list, nested rows, hidden rows and rows without an id', () => {
    const content = [
      sec('ok', 'rich-text', 0),
      sec('hero', 'hero-banner', 1),
      sec('cols', 'layout-columns', 2),
      sec('embed', 'embed-code', 3),
      sec('slot', PRODUCT_CONTENT_SLOT_KEY, 4),
      sec('block', 'product-buy', 5),
      sec('child', 'rich-text', 6, { parent_id: 'ok' }),
      sec('hidden', 'rich-text', 7, { is_hidden: true }),
      sec('', 'rich-text', 8),
      sec('unknown', 'no-such-section', 9),
    ];
    expect(shape(composeProductSections(template, content))).toEqual(['t1@0', 'ok@1']);
  });

  it('never lets a content row take the place of a template row with the same id', () => {
    const out = composeProductSections(template, [sec('t1', 'rich-text', 0), sec('c1', 'rich-text', 1)]);
    expect(shape(out)).toEqual(['t1@0', 'c1@1']);
    expect(out[0]!.section_key).toBe('product-page');
  });

  it('caps the content at the section limit', () => {
    const many = Array.from({ length: MAX_PRODUCT_CONTENT_SECTIONS + 5 }, (_, i) => sec(`c${i}`, 'spacer', i));
    expect(productContentSections(many)).toHaveLength(MAX_PRODUCT_CONTENT_SECTIONS);
    expect(composeProductSections(template, many)).toHaveLength(MAX_PRODUCT_CONTENT_SECTIONS + 1);
  });

  it('demotes heading_level and a block level from h1 to h2, in settings and content', () => {
    const content = [
      sec('c1', 'image-with-text', 0, {
        settings: { heading_level: 'h1', subheading_tag: ' H1 ', eyebrow_tag: 'h3', blocks: [{ level: 'h1' }, { level: 'h4' }] },
        translations: [{ locale: 'en', content: { heading: 'h1', items: [{ level: 'h1', title_level: 'h1' }] } }],
      }),
    ];
    const c1 = composeProductSections(template, content).find((s) => s.id === 'c1')!;
    expect(c1.settings).toEqual({ heading_level: 'h2', subheading_tag: 'h2', eyebrow_tag: 'h3', blocks: [{ level: 'h2' }, { level: 'h4' }] });
    // A text that happens to read "h1" is content, not a tag choice.
    expect(c1.translations[0]!.content).toEqual({ heading: 'h1', items: [{ level: 'h2', title_level: 'h2' }] });
  });

  it('demotes <h1> inside rich-text HTML and keeps everything else', () => {
    const html = '<H1 class="x">A</H1><h1>B</h1><h2>C</h2><p>h1 &lt;h1&gt; <h10>D</h10></p>';
    const out = demoteContentHeadings({ html, body_html: '<h1>E</h1>', text: '<h1>plain</h1>' });
    expect(out.html).toBe('<h2 class="x">A</h2><h2>B</h2><h2>C</h2><p>h1 &lt;h1&gt; <h10>D</h10></p>');
    expect(out.body_html).toBe('<h2>E</h2>');
    expect(out.text).toBe('<h1>plain</h1>');
    expect(demoteContentHeadings(out)).toEqual(out);
  });

  it('template rows are never sanitized', () => {
    const tpl = [sec('t1', 'rich-text', 0, { settings: { heading_level: 'h1' } })];
    const out = composeProductSections(tpl, CONTENT);
    expect(out[0]!.settings).toEqual({ heading_level: 'h1' });
  });
});

describe('a template with no section of its own', () => {
  it('stays empty: content never renders without the template around it', () => {
    expect(composeProductSections([], CONTENT)).toEqual([]);
    expect(composeProductSections([slot('s1', 0)], CONTENT)).toEqual([]);
    expect(composeProductSections([slot('s1', 0)], null)).toEqual([]);
  });
});

describe('hasProductContent', () => {
  it('is true only for an answer with at least one usable section', () => {
    expect(hasProductContent(null)).toBe(false);
    expect(hasProductContent(undefined)).toBe(false);
    expect(hasProductContent({ id: 'p', sections: [] })).toBe(false);
    expect(hasProductContent({ id: 'p', sections: null })).toBe(false);
    expect(hasProductContent({ id: 'p', sections: 'x' as unknown as SectionInstance[] })).toBe(false);
    expect(hasProductContent({ id: 'p', sections: [sec('x', 'hero-banner', 0)] })).toBe(false);
    expect(hasProductContent({ id: 'p', sections: [sec('x', 'rich-text', 0)] })).toBe(true);
  });
});

describe('withinTimeLimit', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a read that answers in time keeps its value, null included', async () => {
    vi.useFakeTimers();
    await expect(withinTimeLimit(Promise.resolve({ id: 'p' }))).resolves.toEqual({ id: 'p' });
    await expect(withinTimeLimit(Promise.resolve(null))).resolves.toBeNull();
    // The timer of a finished race is cleared, not left pending.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a read slower than the limit resolves to null at the limit', async () => {
    vi.useFakeTimers();
    let settled: unknown = 'pending';
    let answer!: (value: { id: string }) => void;
    const slow = new Promise<{ id: string }>((resolve) => {
      answer = resolve;
    });
    void withinTimeLimit(slow).then((value) => {
      settled = value;
    });
    await vi.advanceTimersByTimeAsync(PRODUCT_CONTENT_READ_TIMEOUT_MS - 1);
    expect(settled).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
    // The late answer changes nothing and throws nothing.
    answer({ id: 'late' });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBeNull();
  });

  it('the limit is short and can be set per call', async () => {
    vi.useFakeTimers();
    expect(PRODUCT_CONTENT_READ_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
    expect(PRODUCT_CONTENT_READ_TIMEOUT_MS).toBeLessThanOrEqual(3000);
    const race = withinTimeLimit(new Promise<string>(() => {}), 50);
    await vi.advanceTimersByTimeAsync(50);
    await expect(race).resolves.toBeNull();
  });
});
