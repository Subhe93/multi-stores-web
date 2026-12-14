import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { THEMES } from './registry';
import { minimalTheme } from './minimal/theme';
import { registryB1 } from './minimal/sections/product/blocks/registryB1';
import { productBlocksB2 } from './minimal/sections/product/blocks/registryB2';
import { productBlocksB3 } from './minimal/sections/product/blocks/registryB3';
import { PRODUCT_BLOCK_KEYS } from './minimal/sections/product/blocks/productBlockKeys';
import type { SectionDefinition } from './types';
import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

// The section registry of every theme against a recording made from the code
// BEFORE the sections of the `catalog_quote` store app were registered
// (plans/namez-business/PHASE7-DESIGN.md, section 4.3). Every section that
// existed then must still be there with the same definition; the only new
// keys are the ones listed below, and only they carry `requiresApp`.
//
// The recording (`__fixtures__/registryKeys.json`) holds, per theme and key,
// a hash of the serializable part of the definition. Re-record it only when a
// section is changed on purpose: `RECORD_REGISTRY=1 npx vitest run
// src/themes/registryKeys.spec.ts` on a tree WITHOUT the keys below.

/** Section keys added for the `catalog_quote` store app. */
const APP_SECTION_KEYS: Record<string, string> = {
  'catalog-header': 'catalog_quote',
  'catalog-grid': 'catalog_quote',
  'catalog-tiers': 'catalog_quote',
  'catalog-facts': 'catalog_quote',
  'catalog-versions': 'catalog_quote',
  // M184: the latest-posts section of the `blog` store app.
  'blog-latest-posts': 'blog',
  // M185: the magic sections of the four blog templates.
  'blog-listing': 'blog',
  'blog-article': 'blog',
};

const FIXTURE = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/registryKeys.json');

function definitionHash(def: SectionDefinition): string {
  const stable = JSON.stringify({
    schema: def.schema,
    defaultSettings: def.defaultSettings,
    defaultContent: def.defaultContent,
    needsStoreContext: def.needsStoreContext,
    needsBuilderPreview: def.needsBuilderPreview,
  });
  return createHash('sha256').update(stable).digest('hex');
}

type Recording = Record<string, Record<string, string>>;

function currentRecording(skip: ReadonlySet<string>): Recording {
  const out: Recording = {};
  for (const [themeKey, theme] of Object.entries(THEMES)) {
    out[themeKey] = {};
    // Registration order is part of the recording (JSON keeps key order).
    for (const [key, def] of Object.entries(theme.sections)) {
      if (!skip.has(key)) out[themeKey][key] = definitionHash(def);
    }
  }
  return out;
}

const appKeys = new Set(Object.keys(APP_SECTION_KEYS));

if (process.env.RECORD_REGISTRY === '1') {
  writeFileSync(FIXTURE, `${JSON.stringify(currentRecording(appKeys), null, 2)}\n`);
}

const recorded: Recording = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, 'utf8')) as Recording) : {};

describe('section registry against the recording', () => {
  it('the recording covers the three themes', () => {
    expect(Object.keys(recorded).sort()).toEqual(['bold', 'classic', 'minimal']);
    expect(Object.keys(THEMES).sort()).toEqual(['bold', 'classic', 'minimal']);
    expect(Object.keys(recorded.minimal).length).toBeGreaterThan(40);
  });

  for (const themeKey of Object.keys(THEMES)) {
    it(`${themeKey}: every recorded section is still there, in the same order, with the same definition`, () => {
      const now = currentRecording(appKeys)[themeKey];
      expect(Object.keys(now)).toEqual(Object.keys(recorded[themeKey]));
      for (const [key, hash] of Object.entries(recorded[themeKey])) expect(now[key], key).toBe(hash);
    });

    it(`${themeKey}: the only new keys are the sections of the app`, () => {
      const added = Object.keys(THEMES[themeKey].sections).filter((key) => !(key in recorded[themeKey]));
      expect(added.sort()).toEqual(Object.keys(APP_SECTION_KEYS).sort());
    });

    it(`${themeKey}: requiresApp is on the app sections and on nothing else`, () => {
      for (const [key, def] of Object.entries(THEMES[themeKey].sections)) {
        expect(def.schema.requiresApp, key).toBe(APP_SECTION_KEYS[key]);
        expect('requiresApp' in def.schema, key).toBe(key in APP_SECTION_KEYS);
      }
    });
  }

  it('every theme gets the app sections as the same definitions', () => {
    for (const theme of Object.values(THEMES)) {
      for (const key of Object.keys(APP_SECTION_KEYS)) expect(theme.sections[key], `${theme.key} ${key}`).toBe(minimalTheme.sections[key]);
    }
  });

  it('the product block maps are untouched: the new sections are not in the grouped block chunk', () => {
    const blockMaps = { ...registryB1, ...productBlocksB2, ...productBlocksB3 };
    for (const key of Object.keys(APP_SECTION_KEYS)) {
      expect(key in blockMaps, key).toBe(false);
      expect(PRODUCT_BLOCK_KEYS.has(key), key).toBe(false);
    }
    // Same component reference in the theme as in the block map (no wrapper slipped in).
    for (const [key, def] of Object.entries(blockMaps)) expect(minimalTheme.sections[key].Component, key).toBe(def.Component);
  });

  it('the catalog header is a HEADER section that gets the store context', () => {
    const def = minimalTheme.sections['catalog-header'];
    expect(def.schema.id).toBe('catalog-header');
    expect(def.schema.category).toBe('header');
    expect(def.schema.pageTypes).toEqual(['HEADER']);
    expect(def.schema.chrome).toBeUndefined();
    expect(def.needsStoreContext).toBe(true);
    // The existing header is still its own definition, untouched (hash above).
    expect(minimalTheme.sections['header-bar'].Component).not.toBe(def.Component);
  });

  it('the other catalog sections are product blocks of a PRODUCT_TEMPLATE', () => {
    for (const key of Object.keys(APP_SECTION_KEYS).filter((k) => k !== 'catalog-header' && APP_SECTION_KEYS[k] === 'catalog_quote')) {
      const def = minimalTheme.sections[key];
      expect(def.schema.id, key).toBe(key);
      expect(def.schema.category, key).toBe('product');
      expect(def.schema.pageTypes, key).toEqual(['PRODUCT_TEMPLATE']);
      expect(def.needsStoreContext, key).toBeUndefined();
    }
  });

  it('the blog latest-posts section is a content section of home, landing and static pages', () => {
    const def = minimalTheme.sections['blog-latest-posts'];
    expect(def.schema.id).toBe('blog-latest-posts');
    expect(def.schema.category).toBe('content');
    expect(def.schema.pageTypes).toEqual(['HOME', 'LANDING', 'STATIC']);
    expect(def.schema.requiresApp).toBe('blog');
    expect(def.schema.translatable).toEqual(['heading', 'subheading', 'link_label']);
    expect(def.needsStoreContext).toBeUndefined();
  });

  it('M185: the blog template magic sections are content sections of the blog templates, with the shared defaults', () => {
    const listing = minimalTheme.sections['blog-listing'];
    expect(listing.schema.id).toBe('blog-listing');
    expect(listing.schema.category).toBe('content');
    expect(listing.schema.pageTypes).toEqual(['BLOG_INDEX_TEMPLATE', 'BLOG_CATEGORY_TEMPLATE', 'BLOG_TAG_TEMPLATE', 'BLOG_AUTHOR_TEMPLATE']);
    expect(listing.schema.requiresApp).toBe('blog');
    expect(listing.schema.translatable).toEqual([]);
    expect(listing.needsBuilderPreview).toBe(true);
    expect(listing.defaultSettings).toEqual(BLOG_LISTING_DEFAULT_SETTINGS);
    expect(Object.keys(listing.defaultSettings ?? {})).toEqual(Object.keys(BLOG_LISTING_DEFAULT_SETTINGS));
    // Every field carries its default, in the order of the defaults.
    expect(listing.schema.schema.map((f) => f.key)).toEqual(Object.keys(BLOG_LISTING_DEFAULT_SETTINGS));
    for (const f of listing.schema.schema) expect(f.defaultValue, f.key).toEqual((BLOG_LISTING_DEFAULT_SETTINGS as Record<string, unknown>)[f.key]);

    const article = minimalTheme.sections['blog-article'];
    expect(article.schema.id).toBe('blog-article');
    expect(article.schema.category).toBe('content');
    expect(article.schema.pageTypes).toEqual(['BLOG_POST_TEMPLATE']);
    expect(article.schema.requiresApp).toBe('blog');
    expect(article.schema.translatable).toEqual([]);
    expect(article.needsBuilderPreview).toBe(true);
    expect(article.defaultSettings).toEqual(BLOG_ARTICLE_DEFAULT_SETTINGS);
    // M186: `show_author_box` sits after `show_author` in the field list but is
    // the LAST key of the defaults (the M185 key order stays a prefix).
    expect([...article.schema.schema.map((f) => f.key)].sort()).toEqual(Object.keys(BLOG_ARTICLE_DEFAULT_SETTINGS).sort());
    expect(Object.keys(BLOG_ARTICLE_DEFAULT_SETTINGS).at(-1)).toBe('show_author_box');
    const fieldKeys = article.schema.schema.map((f) => f.key);
    expect(fieldKeys.indexOf('show_author_box')).toBe(fieldKeys.indexOf('show_author') + 1);
    for (const f of article.schema.schema) expect(f.defaultValue, f.key).toEqual((BLOG_ARTICLE_DEFAULT_SETTINGS as Record<string, unknown>)[f.key]);
  });
});
