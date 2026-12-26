// Smart search panel: the flat, ordered list of selectable entries the
// keyboard walks through (ARIA listbox options). Pure module: the panel
// renders the entries group by group, the arrow keys follow this order.

import { productLinkSlug } from '@/lib/productPaths';
import type { ListingProduct } from '@/themes/types';
import type { SuggestResponse } from './suggest';

export const SHORTCUTS_MAX = 8;

export interface SearchShortcut {
  label: string;
  url: string;
}

/**
 * The panel settings of a store, or null when the panel must not be offered:
 * the app is off, or its instant suggestions are switched off (the suggest
 * endpoint answers 404 then, so the header keeps its plain search from the
 * start). `apps` is the store's normalized apps block.
 */
export function searchPanelSettings(
  apps: { smart_search?: { enabled?: boolean; settings?: Record<string, unknown> } } | null | undefined,
): { minChars: number } | null {
  const app = apps?.smart_search;
  if (!app || app.enabled !== true || app.settings?.suggest === false) return null;
  const min = app.settings?.min_chars;
  return { minChars: typeof min === 'number' && Number.isInteger(min) && min >= 2 && min <= 5 ? min : 2 };
}

export type PanelOption =
  | { kind: 'recent'; text: string }
  | { kind: 'shortcut'; label: string; href: string }
  | { kind: 'completion'; text: string }
  | { kind: 'collection'; title: string; href: string; count?: number }
  | { kind: 'product'; href: string; title: string; product: ListingProduct }
  | { kind: 'all'; href: string; total: number };

/** What the panel shows for the typed text. */
export type PanelView = 'start' | 'loading' | 'results' | 'empty' | 'error';


export interface OptionContext {
  /** Locale prefix of store links ('' or '/ar'). */
  lp: string;
  /** Listing URL (`/products`, with the locale prefix). */
  action: string;
  locale: string;
  fallbackLocale: string;
}

interface MenuNode {
  label: string;
  url: string;
  children?: MenuNode[];
}

const isCollectionUrl = (url: string) => /(^|\/)collections\//.test(url);

/**
 * The shortcuts of a header menu: its links to collection pages, top level
 * first, then the second level (a menu whose top level is "Categories",
 * "Brands", ... holds the categories one step down). A menu without such
 * links offers its top-level entries.
 */
export function menuShortcuts(tree: MenuNode[]): SearchShortcut[] {
  const usable = (node: MenuNode) => Boolean(node.label && node.url && node.url !== '#');
  const out: SearchShortcut[] = [];
  const add = (node: MenuNode) => {
    if (out.length < SHORTCUTS_MAX && usable(node) && isCollectionUrl(node.url) && !out.some((s) => s.url === node.url)) {
      out.push({ label: node.label, url: node.url });
    }
  };
  tree.forEach(add);
  for (const top of tree) (top.children ?? []).forEach(add);
  if (out.length > 0) return out;
  return tree.filter(usable).slice(0, SHORTCUTS_MAX).map((node) => ({ label: node.label, url: node.url }));
}

/** Listing URL of a search text. */
export function listingSearchHref(action: string, query: string): string {
  return `${action}?search=${encodeURIComponent(query.trim().slice(0, 100))}`;
}

export function productTitle(product: ListingProduct, locale: string, fallbackLocale: string): string {
  const rows = product.translations ?? [];
  const row =
    rows.find((tr) => tr.locale === locale && tr.title) ||
    rows.find((tr) => tr.locale === fallbackLocale && tr.title) ||
    rows.find((tr) => tr.title);
  return row?.title || '';
}

function shortcutOptions(shortcuts: SearchShortcut[]): PanelOption[] {
  return shortcuts.slice(0, SHORTCUTS_MAX).map((s) => ({ kind: 'shortcut' as const, label: s.label, href: s.url }));
}

/** Completions of an answer, followed by the "did you mean" queries of a relaxed search. */
export function completionTexts(data: SuggestResponse, typed: string): string[] {
  const seen = new Set<string>([typed.trim().toLocaleLowerCase()]);
  const out: string[] = [];
  for (const text of [...data.completions, ...(data.searchMeta?.suggestions ?? [])]) {
    const key = text.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length === 6) break;
  }
  return out;
}

export function buildOptions(
  view: PanelView,
  input: { typed: string; data: SuggestResponse | null; recents: string[]; shortcuts: SearchShortcut[] },
  ctx: OptionContext,
): PanelOption[] {
  if (view === 'start') {
    return [...input.recents.map((text) => ({ kind: 'recent' as const, text })), ...shortcutOptions(input.shortcuts)];
  }
  const data = input.data;
  if (view === 'error' || !data) return [];
  const completions: PanelOption[] = completionTexts(data, input.typed).map((text) => ({ kind: 'completion', text }));
  if (view === 'empty') return [...completions, ...shortcutOptions(input.shortcuts)];
  const collections: PanelOption[] = data.collections.map((c) => ({
    kind: 'collection',
    title: c.title,
    href: `${ctx.lp}${c.path}`,
    ...(c.count === undefined ? {} : { count: c.count }),
  }));
  const products: PanelOption[] = data.products.map((product) => ({
    kind: 'product',
    href: `${ctx.lp}/products/${productLinkSlug(product.translations, ctx.locale, ctx.fallbackLocale) || product.id}`,
    title: productTitle(product, ctx.locale, ctx.fallbackLocale),
    product,
  }));
  const all: PanelOption[] =
    data.total > 0 ? [{ kind: 'all', href: listingSearchHref(ctx.action, input.typed), total: data.total }] : [];
  return [...completions, ...collections, ...products, ...all];
}

/** Next active index for an arrow key: -1 is the input itself (nothing chosen). */
export function stepActive(current: number, count: number, key: 'ArrowDown' | 'ArrowUp'): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return current >= count - 1 ? -1 : current + 1;
  return current < 0 ? count - 1 : current - 1;
}
