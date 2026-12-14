import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns?: string) => (k: string) => (ns ? `${ns}.${k}` : k),
}));

import {
  PRODUCT_CONTENT_ALLOWED_KEYS,
  PRODUCT_CONTENT_EXCLUDED_KEYS,
  PRODUCT_CONTENT_SLOT_KEY,
} from '@multi-stores/core/product-content';
import { SectionRenderer } from '@/themes/SectionRenderer';
import { minimalTheme } from '@/themes/minimal/theme';
import { classicTheme } from '@/themes/classic/theme';
import { boldTheme } from '@/themes/bold/theme';
import type { FieldDefinition, SectionDefinition, SectionInstance, Theme } from '@/themes/types';
import { composeProductSections } from './productContent';

// M180: the allow-list of product content against the sections the
// storefront really registers. A new section must be put on one of the two
// lists of `@multi-stores/core/product-content` before this passes, so it is
// never allowed (or hidden) by accident. Every allowed section must render
// inside a product page without a second <h1> and without competing with the
// product gallery for the LCP (no high-priority image).
//
// One exemption: a section of a store app (its schema carries `requiresApp`)
// is on neither list. The lists classify the sections every store has; an app
// section exists for stores with the app only and is not product content
// (the allow-list refuses whatever it does not name). The exemption is
// decided by that schema field alone, so a new section without it is still
// caught here.

const THEMES: Theme[] = [minimalTheme, classicTheme, boldTheme];
const allowed = new Set<string>(PRODUCT_CONTENT_ALLOWED_KEYS);
const excluded = new Set<string>(PRODUCT_CONTENT_EXCLUDED_KEYS);

/** Only the schema field decides; the key's name or its place in the map never does. */
type Classified = Record<string, { schema: object }>;

function classify(sections: Classified): { unclassified: string[]; both: string[]; appOnly: string[] } {
  const unclassified: string[] = [];
  const both: string[] = [];
  const appOnly: string[] = [];
  for (const [key, def] of Object.entries(sections)) {
    if (key === PRODUCT_CONTENT_SLOT_KEY) continue;
    if (allowed.has(key) && excluded.has(key)) both.push(key);
    if (allowed.has(key) || excluded.has(key)) continue;
    const app = (def.schema as { requiresApp?: unknown }).requiresApp;
    if (typeof app === 'string' && app !== '') appOnly.push(key);
    else unclassified.push(key);
  }
  return { unclassified, both, appOnly };
}

describe('every registered section key is classified', () => {
  for (const theme of THEMES) {
    it(`${theme.key}: each key is on exactly one list (the slot and the app sections on neither)`, () => {
      const { unclassified, both, appOnly } = classify(theme.sections);
      expect(unclassified).toEqual([]);
      expect(both).toEqual([]);
      // Who is exempt is stated, not implied: every exempt key names its app
      // and is not product content.
      for (const key of appOnly) {
        expect(theme.sections[key].schema.requiresApp, key).toBeTruthy();
        expect(allowed.has(key), key).toBe(false);
      }
      // The sections of the `catalog_quote` app and the sections of the
      // `blog` app (latest posts M184, template magic sections M185), and
      // nothing else, are exempt today.
      expect(appOnly.sort()).toEqual([
        'blog-article',
        'blog-latest-posts',
        'blog-listing',
        'catalog-facts',
        'catalog-grid',
        'catalog-header',
        'catalog-tiers',
        'catalog-versions',
      ]);
      expect(appOnly.map((key) => theme.sections[key].schema.requiresApp)).toEqual([...Array(3).fill('blog'), ...Array(5).fill('catalog_quote')]);
    });

    it(`${theme.key}: registers the slot and every allowed key`, () => {
      expect(theme.sections[PRODUCT_CONTENT_SLOT_KEY]?.Component).toBeTruthy();
      for (const key of PRODUCT_CONTENT_ALLOWED_KEYS) expect(theme.sections[key]?.Component, key).toBeTruthy();
    });
  }

  it('the exemption is the schema field only: a new section without it is still caught', () => {
    const real = minimalTheme.sections;
    const listed = PRODUCT_CONTENT_ALLOWED_KEYS[0];
    const result = classify({
      [listed]: real[listed],
      'brand-new-section': { schema: {} },
      'catalog-lookalike': { schema: {} },
      'empty-app-name': { schema: { requiresApp: '' } },
      'new-app-section': { schema: { requiresApp: 'some_app' } },
    });
    expect(result.unclassified).toEqual(['brand-new-section', 'catalog-lookalike', 'empty-app-name']);
    expect(result.appOnly).toEqual(['new-app-section']);
    expect(result.both).toEqual([]);
    // An app section whose flag is removed is caught as well.
    const grid = real['catalog-grid'];
    const { requiresApp: _dropped, ...schema } = grid.schema;
    expect(_dropped).toBe('catalog_quote');
    expect(classify({ 'catalog-grid': { schema } }).unclassified).toEqual(['catalog-grid']);
  });

  it('the slot key is on neither list', () => {
    expect(allowed.has(PRODUCT_CONTENT_SLOT_KEY)).toBe(false);
    expect(excluded.has(PRODUCT_CONTENT_SLOT_KEY)).toBe(false);
  });
});

// Values that make every text, image and repeater slot of a section render,
// derived from the section's own schema (so a new field is covered too).
// Choice fields (select, boolean, number, colour) keep their defaults.
const SAMPLE_VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

function sampleValue(field: FieldDefinition): unknown {
  switch (field.type) {
    case 'text':
    case 'textarea':
      return `Sample ${field.key}`;
    case 'richtext':
      return `<p>Sample ${field.key}</p>`;
    case 'image':
      return '/uploads/sample.jpg';
    case 'url':
      return /video|embed|youtube/.test(field.key) ? SAMPLE_VIDEO : '/pages/about';
    case 'repeater':
      return [0, 1].map(() =>
        Object.fromEntries(
          (field.fields ?? []).map((f) => [f.key, sampleValue(f)]).filter(([, v]) => v !== undefined),
        ),
      );
    default:
      return undefined;
  }
}

function sampleFields(def: SectionDefinition): { settings: Record<string, unknown>; content: Record<string, unknown> } {
  const settings: Record<string, unknown> = {};
  const content: Record<string, unknown> = {};
  for (const field of def.schema.schema) {
    const value = sampleValue(field);
    if (value === undefined) continue;
    (def.schema.translatable.includes(field.key) ? content : settings)[field.key] = value;
  }
  return { settings, content };
}

const TEMPLATE: SectionInstance[] = [
  { id: 'tpl', section_key: 'spacer', sort_order: 0, settings: {}, translations: [] },
];

function instance(theme: Theme, key: string, settings: Record<string, unknown>, content: Record<string, unknown>): SectionInstance {
  const def = theme.sections[key]!;
  const sample = sampleFields(def);
  return {
    id: 'content-1',
    section_key: key,
    sort_order: 0,
    settings: { ...sample.settings, ...def.defaultSettings, ...settings },
    translations: [{ locale: 'en', content: { ...def.defaultContent, ...sample.content, ...content } }],
  };
}

const markup = (theme: Theme, sections: SectionInstance[]) =>
  renderToStaticMarkup(
    <SectionRenderer theme={theme} sections={sections} locale="en" primaryLocale="en" storeSlug="demo" />,
  );

/** Through the composition, exactly as the product route renders content. */
function render(theme: Theme, key: string, settings: Record<string, unknown>, content: Record<string, unknown>): string {
  const sections = composeProductSections(TEMPLATE, [instance(theme, key, settings, content)]);
  expect(sections.map((s) => s.id)).toEqual(['tpl', 'content-1']);
  return markup(theme, sections);
}

const H1_SETTINGS = { heading_level: 'h1', subheading_tag: 'h1', eyebrow_tag: 'h1' };

describe('every allowed section inside a product page', () => {
  // Guards the checks below against passing on empty markup: the same
  // sections, rendered without the composition, do print the <h1>.
  it('without the composition an h1 choice does render an <h1>', () => {
    // The allowed sections whose heading element follows `heading_level`
    // (the inspector offers the choice outside the section schema).
    const offersH1 = ['rich-text', 'image-with-text', 'image-gallery', 'feature-grid', 'steps', 'testimonials', 'comparison-table'];
    for (const key of offersH1) {
      expect(markup(minimalTheme, [instance(minimalTheme, key, H1_SETTINGS, {})]), key).toMatch(/<h1[\s>]/);
    }
    expect(markup(minimalTheme, [instance(minimalTheme, 'rich-text', {}, { html: '<h1>Typed heading</h1>' })])).toContain(
      '<h1>Typed heading</h1>',
    );
  });

  for (const theme of THEMES) {
    for (const key of PRODUCT_CONTENT_ALLOWED_KEYS) {
      it(`${theme.key} / ${key}: default settings render no <h1> and no high-priority image`, () => {
        const html = render(theme, key, {}, {});
        expect(html).toContain('data-section-id="content-1"');
        expect(html).not.toMatch(/<h1[\s>]/i);
        expect(html).not.toMatch(/fetchpriority="high"/i);
        expect(html).not.toMatch(/rel="preload"/i);
      });

      it(`${theme.key} / ${key}: an h1 choice and an <h1> in rich text still render no <h1>`, () => {
        const html = render(theme, key, H1_SETTINGS, { html: '<h1>Typed heading</h1><p>Text</p>' });
        expect(html).not.toMatch(/<h1[\s>]/i);
      });
    }
  }
});
