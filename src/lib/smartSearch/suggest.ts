// Smart search (store app `smart_search`): typed client of the instant
// search endpoint
//   GET /storefront/:slug/search/suggest?q=<text>&locale=<locale>[&market=...]
// used by the search panel of the storefront header.
//
// The parser is tolerant on purpose: the panel sits in the header of every
// page, so an unknown, missing or malformed field is dropped instead of
// thrown. The request goes straight from the browser to the API (no cache,
// no cookie). A 404 means the app is off or the API is older than the route:
// the panel is then switched off for the rest of the browser session.

import { API_URL } from '@/lib/api';
import { toListingCard, type StorefrontProductRow } from '@/lib/listing';
import { marketQuery, type MarketRef } from '@/lib/market';
import { toSearchMeta, type SearchMeta } from '@/lib/searchMeta';
import type { ListingProduct } from '@/themes/types';

/** Shortest text that is asked from the API. */
export const SUGGEST_MIN_CHARS = 2;
/** Longest text sent on (the API cuts a query at 100 characters). */
export const SUGGEST_MAX_CHARS = 100;
export const SUGGEST_MAX_PRODUCTS = 6;
export const SUGGEST_MAX_COLLECTIONS = 5;
export const SUGGEST_MAX_COMPLETIONS = 6;

const MAX_TEXT = 160;
const MAX_PATH = 300;

export interface SuggestCollection {
  title: string;
  /** Storefront path of the collection page, without the locale prefix. */
  path: string;
  count?: number;
}

export interface SuggestResponse {
  /** The query the answer is for (the typed text when the API sent none). */
  query: string;
  /** Number of products the full listing shows for the query. */
  total: number;
  /** Card projection of the listing rows (best first). */
  products: ListingProduct[];
  collections: SuggestCollection[];
  completions: string[];
  searchMeta?: SearchMeta;
}

function text(value: unknown, max = MAX_TEXT): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  return clean && clean.length <= max ? clean : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** A same-site path: one leading slash, no scheme, no backslash, no control character. */
export function isSafeStorePath(path: string): boolean {
  return /^\/(?![/\\])[^\\\u0000-\u001f]*$/.test(path);
}

function toProduct(value: unknown): ListingProduct | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return null;
  if (!Array.isArray(value.translations)) return null;
  try {
    const row = {
      ...value,
      translations: value.translations.filter((tr) => isRecord(tr) && typeof tr.locale === 'string'),
      images: Array.isArray(value.images) ? value.images.filter((img) => isRecord(img) && typeof img.url === 'string') : [],
      promotions: Array.isArray(value.promotions) ? value.promotions.filter(isRecord) : undefined,
      vendor: isRecord(value.vendor) ? value.vendor : null,
    } as unknown as StorefrontProductRow;
    const card = toListingCard(row);
    return Number.isFinite(card.base_price) ? card : { ...card, base_price: 0 };
  } catch {
    return null;
  }
}

function toCollection(value: unknown): SuggestCollection | null {
  if (!isRecord(value)) return null;
  const title = text(value.title);
  const path = text(value.path, MAX_PATH);
  if (!title || !path || !isSafeStorePath(path)) return null;
  const count = typeof value.count === 'number' && Number.isFinite(value.count) && value.count >= 0 ? Math.floor(value.count) : undefined;
  return count === undefined ? { title, path } : { title, path, count };
}

function list<T>(value: unknown, max: number, read: (entry: unknown) => T | null): T[] {
  const out: T[] = [];
  if (!Array.isArray(value)) return out;
  for (const entry of value) {
    const item = read(entry);
    if (item !== null) out.push(item);
    if (out.length === max) break;
  }
  return out;
}

/**
 * Reads an answer of the suggest endpoint (the `data` of the API envelope
 * or the bare body). Never throws: whatever is not of the contract is left
 * out, and a body that is no object at all is an empty answer.
 */
export function toSuggestResponse(value: unknown, typed = ''): SuggestResponse {
  const body = isRecord(value) && isRecord(value.data) && !('products' in value) ? value.data : value;
  const raw = isRecord(body) ? body : {};
  const products = list(raw.products, SUGGEST_MAX_PRODUCTS, toProduct);
  const query = text(raw.query) ?? typed.trim();
  const fold = (s: string) => s.trim().toLocaleLowerCase();
  const seen = new Set<string>([fold(typed)]);
  const completions = list(raw.completions, SUGGEST_MAX_COMPLETIONS, (entry) => {
    const word = text(entry, SUGGEST_MAX_CHARS);
    // Never the typed text itself, never the same word twice.
    if (!word || seen.has(fold(word))) return null;
    seen.add(fold(word));
    return word;
  });
  const total = typeof raw.total === 'number' && Number.isFinite(raw.total) && raw.total >= 0 ? Math.floor(raw.total) : products.length;
  const searchMeta = toSearchMeta(raw.search_meta);
  return {
    query,
    total: Math.max(total, products.length),
    products,
    collections: list(raw.collections, SUGGEST_MAX_COLLECTIONS, toCollection),
    completions,
    ...(searchMeta ? { searchMeta } : {}),
  };
}

/** An empty answer (text shorter than the minimum). */
export function emptySuggest(typed = ''): SuggestResponse {
  return { query: typed.trim(), total: 0, products: [], collections: [], completions: [] };
}

// ── Session switch ──────────────────────────────────────────────────────
// One 404 switches the panel off for the session (per store): the header
// then behaves as it does without the app.

const OFF_KEY = (slug: string) => `ms.search.off.${slug}`;
const offInMemory = new Set<string>();
const offListeners = new Set<() => void>();

export function isSuggestOff(slug: string): boolean {
  if (offInMemory.has(slug)) return true;
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(OFF_KEY(slug)) === '1';
  } catch {
    return false;
  }
}

export function markSuggestOff(slug: string): void {
  offInMemory.add(slug);
  try {
    window.sessionStorage.setItem(OFF_KEY(slug), '1');
  } catch {
    // Blocked storage: off for this page only.
  }
  offListeners.forEach((listener) => listener());
}

/** Subscribes to the switch (every search host of the page follows it at once). */
export function onSuggestOff(listener: () => void): () => void {
  offListeners.add(listener);
  return () => {
    offListeners.delete(listener);
  };
}

/** Test helper: forget the in-memory switch. */
export function resetSuggestOffForTest(): void {
  offInMemory.clear();
}

/** Thrown by `fetchSuggest` when the endpoint answers 404 (app off / older API). */
export class SuggestUnavailableError extends Error {
  constructor() {
    super('search suggest unavailable');
    this.name = 'SuggestUnavailableError';
  }
}

export function suggestUrl(slug: string, query: string, locale: string, market?: MarketRef, card?: '1' | '2'): string {
  const q = new URLSearchParams();
  q.set('q', query.trim().slice(0, SUGGEST_MAX_CHARS));
  q.set('locale', locale);
  // The card payload the store's listing asks for (a much smaller row on a
  // supplier store); absent = the plain list row.
  if (card) q.set('card', card);
  return `${API_URL}/storefront/${encodeURIComponent(slug)}/search/suggest?${q.toString()}${marketQuery(market, true)}`;
}

/**
 * One suggest request. Rejects with `SuggestUnavailableError` on a 404
 * (and remembers it for the session), with the fetch error on a network
 * failure or an aborted request, and with a plain Error on another status.
 */
export async function fetchSuggest(
  slug: string,
  query: string,
  opts: { locale: string; market?: MarketRef; card?: '1' | '2'; signal?: AbortSignal },
): Promise<SuggestResponse> {
  const typed = query.trim();
  if (typed.length < SUGGEST_MIN_CHARS) return emptySuggest(typed);
  // A plain GET without custom headers: no CORS preflight.
  const res = await fetch(suggestUrl(slug, typed, opts.locale, opts.market, opts.card), { signal: opts.signal, cache: 'no-store' });
  if (res.status === 404) {
    markSuggestOff(slug);
    throw new SuggestUnavailableError();
  }
  if (!res.ok) throw new Error(`search suggest failed (${res.status})`);
  return toSuggestResponse(await res.json(), typed);
}
