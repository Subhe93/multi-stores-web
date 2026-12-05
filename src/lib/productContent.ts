// Per-product page content (M180): where a product's own content sections
// land inside the shared product template.
//
// The API answers the published content of one product
// (`storefront.getProductPageContent`); the product route composes it with
// the published PRODUCT_TEMPLATE before rendering. Pure helpers, no I/O.
//
// The API already filters and sanitizes the content. The same rules are
// repeated here as a safety net: published snapshots are frozen and outlive
// rule changes, and the product title must stay the page's only <h1>.

import {
  MAX_PRODUCT_CONTENT_SECTIONS,
  PRODUCT_CONTENT_SLOT_KEY,
  isProductContentSectionAllowed,
} from '@multi-stores/core/product-content';
import type { SectionInstance } from '@/themes/types';

/** Answer of `GET /storefront/:slug/products/:productSlug/page-content`. */
export interface ProductPageContent {
  /** Id of the content page. */
  id?: string;
  published_at?: string | null;
  sections?: SectionInstance[] | null;
}

/**
 * How long the product route waits for the page-content read. The read sits
 * next to the product read, so a slow answer must not hold back the page.
 */
export const PRODUCT_CONTENT_READ_TIMEOUT_MS = 2000;

/**
 * `read`, or null when it has not settled within `ms`. The read itself is
 * not cancelled: it still completes in the background and fills the data
 * cache, so the next request gets the content at once. `read` must not
 * reject (the caller catches first).
 */
export function withinTimeLimit<T>(read: Promise<T>, ms: number = PRODUCT_CONTENT_READ_TIMEOUT_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([read, limit]).finally(() => clearTimeout(timer));
}

/** Keys whose value picks an HTML tag for a heading or text line. */
function isHeadingTagKey(key: string): boolean {
  return key === 'level' || key === 'heading_level' || key.endsWith('_level') || key.endsWith('_tag');
}

/** Keys whose value is rich-text HTML printed raw (`html`, `*_html`). */
function isHtmlKey(key: string): boolean {
  return key === 'html' || key.endsWith('_html');
}

/** `<h1 ...>` / `</h1>` -> `<h2 ...>` / `</h2>`; attributes are kept. */
function demoteHtmlH1(html: string): string {
  return html.replace(/<(\/?)h1(?=[\s>/])/gi, '<$1h2');
}

/**
 * Deep copy of `value` in which no heading choice and no rich-text HTML can
 * produce an <h1>: `heading_level`, a block's `level`, `*_level` / `*_tag`
 * with the value `h1` become `h2`, and `<h1>` inside `html` / `*_html`
 * strings becomes `<h2>`. Mirrors the API's `sanitizeContentHeadings`
 * (headings only; the API also strips active content). Idempotent.
 */
export function demoteContentHeadings<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => demoteContentHeadings(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' && isHeadingTagKey(k) && v.trim().toLowerCase() === 'h1') out[k] = 'h2';
      else if (typeof v === 'string' && isHtmlKey(k)) out[k] = demoteHtmlH1(v);
      else out[k] = demoteContentHeadings(v);
    }
    return out as T;
  }
  return value;
}

/** Stable order by `sort_order` (equal values keep the input order, like the renderer). */
function bySortOrder<T extends { sort_order: number }>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => (Number(a.row.sort_order) || 0) - (Number(b.row.sort_order) || 0) || a.index - b.index)
    .map((x) => x.row);
}

/**
 * The content sections the storefront may render, in order: allowed keys
 * only, visible root rows only, at most the cap, forced to root, headings
 * demoted. Anything else (a malformed answer included) yields [].
 */
export function productContentSections(
  sections: readonly SectionInstance[] | null | undefined,
): SectionInstance[] {
  if (!Array.isArray(sections)) return [];
  const usable = (sections as SectionInstance[]).filter(
    (s) =>
      !!s &&
      typeof s === 'object' &&
      typeof s.id === 'string' &&
      s.id !== '' &&
      isProductContentSectionAllowed(s.section_key) &&
      (s.parent_id ?? null) === null &&
      s.is_hidden !== true,
  );
  return bySortOrder(usable)
    .slice(0, MAX_PRODUCT_CONTENT_SECTIONS)
    .map((s) => ({
      ...s,
      parent_id: null,
      settings: demoteContentHeadings(s.settings ?? {}),
      translations: demoteContentHeadings(s.translations ?? []),
    }));
}

/** Whether a page-content answer holds at least one section the storefront renders. */
export function hasProductContent(content: ProductPageContent | null | undefined): boolean {
  return productContentSections(content?.sections).length > 0;
}

const isSlot = (s: { section_key: string }) => s.section_key === PRODUCT_CONTENT_SLOT_KEY;

// Sections that list other products or are not part of the product itself,
// although their key starts with `product-`.
const NOT_PRODUCT_SECTION_KEYS: readonly string[] = [PRODUCT_CONTENT_SLOT_KEY, 'product-slider', 'product-listing'];

/** Whether a section shows a part of the product itself (product page / product blocks). */
export function isProductSectionKey(key: unknown): boolean {
  if (typeof key !== 'string') return false;
  if (key === 'add-to-cart') return true;
  return key.startsWith('product-') && !NOT_PRODUCT_SECTION_KEYS.includes(key);
}

/** Ids of the root rows that are a product section or hold one at any depth. */
function productRootIds(sections: readonly SectionInstance[]): Set<string> {
  const parentOf = new Map<string, string | null>();
  for (const s of sections) parentOf.set(s.id, s.parent_id ?? null);
  const out = new Set<string>();
  for (const s of sections) {
    if (!isProductSectionKey(s.section_key) || s.is_hidden === true) continue;
    let id = s.id;
    // Walk up to the root row; the step cap guards against a parent cycle.
    for (let step = 0; step < 32; step++) {
      const parent = parentOf.get(id);
      if (parent === null || parent === undefined || !parentOf.has(parent)) break;
      id = parent;
    }
    out.add(id);
  }
  return out;
}

/**
 * The sections of a product page: the published template with the product's
 * content placed at the slot.
 *
 * 1. No content: the template with every slot row removed, and otherwise
 *    untouched (a template without a slot is returned as it is).
 * 2. A root slot: the first one is replaced by the content sections; every
 *    other slot row (a second one, a nested one) is removed.
 * 3. No root slot: the content goes right after the last root section that
 *    is a product section or holds one (a container with product blocks),
 *    so it sits under the product and above rows such as related products.
 *    A template without any product section gets the content at the end.
 * 4. With content, root rows are renumbered 0..n-1 and the content rows are
 *    root rows (`parent_id` null). Nested template rows keep their parent.
 * 5. Content rows outside the allow-list are dropped and their heading
 *    choices demoted from h1 to h2 (`productContentSections`).
 *
 * A template without any section of its own (empty, or slots only) stays
 * empty: content never renders without the template around it.
 */
export function composeProductSections(
  templateSections: readonly SectionInstance[] | null | undefined,
  contentSections: readonly SectionInstance[] | null | undefined,
): SectionInstance[] {
  const template = Array.isArray(templateSections) ? (templateSections as SectionInstance[]) : [];
  const own = template.filter((s) => !isSlot(s));
  const content = productContentSections(contentSections);
  if (content.length === 0 || own.length === 0) {
    return own.length === template.length ? template : own;
  }

  const templateIds = new Set(own.map((s) => s.id));
  const placed = content.filter((s) => !templateIds.has(s.id));

  const roots: SectionInstance[] = [];
  let filled = false;
  for (const row of bySortOrder(template.filter((s) => (s.parent_id ?? null) === null))) {
    if (!isSlot(row)) {
      roots.push(row);
    } else if (!filled && row.is_hidden !== true) {
      roots.push(...placed);
      filled = true;
    }
  }
  if (!filled) {
    const productRoots = productRootIds(own);
    let after = -1;
    roots.forEach((row, i) => {
      if (productRoots.has(row.id)) after = i;
    });
    if (after === -1) roots.push(...placed);
    else roots.splice(after + 1, 0, ...placed);
  }

  const nested = own.filter((s) => (s.parent_id ?? null) !== null);
  return [...roots.map((s, i) => ({ ...s, sort_order: i })), ...nested];
}
