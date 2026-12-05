import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PRODUCT_CONTENT_SLOT_KEY } from '@multi-stores/core/product-content';
import { SectionRenderer } from '../../../SectionRenderer';
import { minimalTheme } from '../../theme';
import { classicTheme } from '../../../classic/theme';
import { boldTheme } from '../../../bold/theme';
import type { SectionInstance } from '../../../types';
import { productContentSlotSection } from './ProductContentSlot';

// M180: the slot of per-product page content in the product template. It
// only marks a position: nothing on the live store, a labelled placeholder
// in the builder preview of the template.

const Slot = productContentSlotSection.Component;
const LOCALES = ['en', 'ar', 'de', 'fr', 'sv', 'tr', 'ku'];

const slotHtml = (locale: string, builderPreview?: boolean) =>
  renderToStaticMarkup(
    <Slot settings={{}} content={{}} locale={locale} primaryLocale="en" storeSlug="demo" builderPreview={builderPreview} />,
  );

describe('product-content slot component', () => {
  it('renders nothing on the live store', () => {
    for (const locale of LOCALES) {
      expect(slotHtml(locale)).toBe('');
      expect(slotHtml(locale, false)).toBe('');
    }
  });

  it('renders a labelled placeholder in the builder preview', () => {
    expect(slotHtml('en', true)).toMatchSnapshot();
  });

  it('has its own placeholder text in each of the seven storefront locales', () => {
    const texts = LOCALES.map((locale) => {
      const html = slotHtml(locale, true);
      expect(html, locale).toContain('data-product-content-slot');
      return html.replace(/<[^>]+>/g, '|');
    });
    expect(new Set(texts).size).toBe(LOCALES.length);
    // An unknown locale falls back to English.
    expect(slotHtml('xx', true)).toBe(slotHtml('en', true));
  });
});

describe('product-content slot definition', () => {
  const { schema } = productContentSlotSection;

  it('is a setting-less commerce section of the product template only', () => {
    expect(schema.id).toBe(PRODUCT_CONTENT_SLOT_KEY);
    expect(schema.category).toBe('commerce');
    expect(schema.pageTypes).toEqual(['PRODUCT_TEMPLATE']);
    expect(schema.schema).toEqual([]);
    expect(schema.translatable).toEqual([]);
    expect(productContentSlotSection.defaultSettings).toBeUndefined();
    expect(productContentSlotSection.needsBuilderPreview).toBe(true);
  });

  it('labels and describes itself in the seven storefront locales', () => {
    for (const text of [schema.label, schema.description!]) {
      expect(Object.keys(text).sort()).toEqual([...LOCALES].sort());
      expect(new Set(Object.values(text)).size).toBe(LOCALES.length);
      for (const value of Object.values(text)) expect(value.trim()).not.toBe('');
    }
  });

  it('is registered under its key in every theme', () => {
    for (const theme of [minimalTheme, classicTheme, boldTheme]) {
      expect(theme.sections[PRODUCT_CONTENT_SLOT_KEY]).toBe(productContentSlotSection);
    }
  });
});

function sec(id: string, key: string, sort_order: number, extra: Partial<SectionInstance> = {}): SectionInstance {
  return {
    id,
    section_key: key,
    sort_order,
    settings: {},
    translations: [{ locale: 'en', content: { heading: `Heading ${id}`, html: `<p>Text ${id}</p>` } }],
    ...extra,
  };
}

const slot = (sort_order: number, extra: Partial<SectionInstance> = {}) =>
  sec('slot', PRODUCT_CONTENT_SLOT_KEY, sort_order, { translations: [], ...extra });

function page(sections: SectionInstance[], builderPreview?: boolean, motion?: boolean) {
  return renderToStaticMarkup(
    <SectionRenderer
      theme={minimalTheme}
      sections={sections}
      locale="en"
      primaryLocale="en"
      storeSlug="demo"
      builderPreview={builderPreview}
      motion={motion}
    />,
  );
}

describe('SectionRenderer with the slot and no content', () => {
  const a = sec('a', 'rich-text', 10);
  const b = sec('b', 'rich-text', 20);
  const c = sec('c', 'spacer', 30);
  const plain = [a, b, c];

  it('live: a template with the slot equals the template without it, wherever the slot is', () => {
    const expected = page(plain);
    expect(expected).toContain('Text a');
    // First (the slot must not become the page's first / LCP section),
    // in the middle, last.
    for (const order of [5, 15, 25, 35]) {
      expect(page([...plain, slot(order)]), `slot at ${order}`).toBe(expected);
    }
    expect(page([...plain, slot(5)])).not.toContain(PRODUCT_CONTENT_SLOT_KEY);
  });

  it('live: the same with the store motion style on', () => {
    expect(page([...plain, slot(5)], false, true)).toBe(page(plain, false, true));
    expect(page([...plain, slot(15)], false, true)).toBe(page(plain, false, true));
  });

  it('live: a slot nested in a container leaves no trace either', () => {
    const row = sec('row', 'layout-row', 40, { translations: [] });
    const child = sec('child', 'rich-text', 0, { parent_id: 'row' });
    const withoutSlot = [...plain, row, child];
    expect(page([...withoutSlot, slot(1, { parent_id: 'row' })])).toBe(page(withoutSlot));
    // A container holding only the slot is an empty container: skipped.
    expect(page([...plain, row, slot(0, { parent_id: 'row' })])).toBe(page(plain));
  });

  it('builder preview: the slot is on the canvas, selectable, with its placeholder', () => {
    const html = page([...plain, slot(15)], true);
    expect(html).toContain(`data-section-key="${PRODUCT_CONTENT_SLOT_KEY}"`);
    expect(html).toContain('data-section-id="slot"');
    expect(html).toContain('data-product-content-slot');
    expect(html.indexOf('Text a')).toBeLessThan(html.indexOf('data-product-content-slot'));
    expect(html.indexOf('data-product-content-slot')).toBeLessThan(html.indexOf('Text b'));
  });
});
