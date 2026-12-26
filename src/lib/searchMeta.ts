// Smart search (store app `smart_search`): the optional `search_meta` block
// of a paged product list answer, and what the listing says about it.
//
// The API sends the block only for a store with the app on, and only when
// the smart index answered the search. Absent = the listing renders exactly
// as before. Pure module: used by the API helper, the routes and the browser.

export type SearchMetaMode = 'exact' | 'relaxed' | 'corrected';

export interface SearchMeta {
  mode: SearchMetaMode;
  /** Mode `corrected` only: the query the results are for (normalised text). */
  corrected?: string;
  /** Mode `relaxed` only: queries worth trying instead (normalised text). */
  suggestions?: string[];
  /** The search added "near / related" products after the ones that match the words. */
  semantic?: true;
  /**
   * Only with `semantic`: no product matched the words at all, every listed
   * product of this search is a related one.
   */
  near_only?: true;
  /**
   * Only with `semantic`: ids of the products of THIS page that are related
   * ones, in page order (a contiguous tail of the page). Absent when the
   * page holds none.
   */
  near_ids?: string[];
}

/** Most suggestions kept (the API contract allows up to three). */
export const SEARCH_META_MAX_SUGGESTIONS = 3;
/** Longest text kept (the API cuts a query at 100 characters). */
const MAX_TEXT = 120;

/** Most related ids kept of one page, and the longest id kept. */
export const SEARCH_META_MAX_NEAR_IDS = 100;
const MAX_ID = 100;

const MODES: readonly SearchMetaMode[] = ['exact', 'relaxed', 'corrected'];

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= MAX_TEXT ? text : null;
}

/**
 * Reads the `search_meta` of an API answer. Anything that is not a block
 * of the contract is dropped (undefined), so a malformed answer renders the
 * listing as before instead of a broken line. Optional keys are absent,
 * never null.
 */
export function toSearchMeta(value: unknown): SearchMeta | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as { mode?: unknown; corrected?: unknown; suggestions?: unknown };
  const base = lexicalMeta(raw);
  if (!base) return undefined;
  const near = nearPart(value as { semantic?: unknown; near_only?: unknown; near_ids?: unknown });
  // Without the related keys the block is exactly the one of before.
  return near ? { ...base, ...near } : base;
}

function lexicalMeta(raw: { mode?: unknown; corrected?: unknown; suggestions?: unknown }): SearchMeta | undefined {
  const mode = MODES.find((m) => m === raw.mode);
  if (!mode) return undefined;
  if (mode === 'exact') return { mode };
  if (mode === 'corrected') {
    // A correction without its text has nothing to tell the shopper.
    const corrected = cleanText(raw.corrected);
    return corrected ? { mode, corrected } : undefined;
  }
  const suggestions: string[] = [];
  if (Array.isArray(raw.suggestions)) {
    for (const entry of raw.suggestions) {
      const text = cleanText(entry);
      if (text && !suggestions.includes(text)) suggestions.push(text);
      if (suggestions.length === SEARCH_META_MAX_SUGGESTIONS) break;
    }
  }
  return suggestions.length > 0 ? { mode, suggestions } : { mode };
}

/**
 * The related-products keys of a block, or null without `semantic: true`.
 * A malformed part is dropped on its own, never the whole block.
 */
function nearPart(raw: { semantic?: unknown; near_only?: unknown; near_ids?: unknown }): Pick<SearchMeta, 'semantic' | 'near_only' | 'near_ids'> | null {
  if (raw.semantic !== true) return null;
  const part: Pick<SearchMeta, 'semantic' | 'near_only' | 'near_ids'> = { semantic: true };
  if (raw.near_only === true) part.near_only = true;
  if (Array.isArray(raw.near_ids)) {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const entry of raw.near_ids) {
      if (typeof entry !== 'string' || entry === '' || entry.length > MAX_ID || seen.has(entry)) continue;
      seen.add(entry);
      ids.push(entry);
      if (ids.length === SEARCH_META_MAX_NEAR_IDS) break;
    }
    if (ids.length > 0) part.near_ids = ids;
  }
  return part;
}

/** The related ids of a block as a set; null when it marks none. */
export function nearIdSet(meta: SearchMeta | null | undefined): ReadonlySet<string> | null {
  return meta?.semantic && meta.near_ids?.length ? new Set(meta.near_ids) : null;
}

/**
 * Where the related products start in a list of product ids: the index of
 * the first one, -1 when the list holds none (or the block marks none).
 * Related products always follow every product that matches the words, so
 * this is where the "Related products" divider goes.
 */
export function relatedStart(meta: SearchMeta | null | undefined, ids: readonly string[]): number {
  const near = nearIdSet(meta);
  return near ? ids.findIndex((id) => near.has(id)) : -1;
}

/**
 * Index of the product the "Related products" divider stands before, -1 for
 * no divider. A list of related products only is announced by the notice
 * above the listing, so its first product gets no divider.
 */
export function relatedDividerAt(meta: SearchMeta | null | undefined, ids: readonly string[]): number {
  const at = relatedStart(meta, ids);
  return at === 0 && meta?.near_only ? -1 : at;
}

/**
 * The block of a listing after one more page was appended: its related ids
 * joined with the ones of the new page. Returns `meta` itself when the new
 * page adds none (a listing without related products never changes).
 */
export function withNextPageNear(meta: SearchMeta | undefined, next: SearchMeta | null | undefined): SearchMeta | undefined {
  if (!next?.semantic || !next.near_ids?.length) return meta;
  // The first page was answered before the related products were ready.
  const base: SearchMeta = meta ?? { mode: next.mode };
  const ids = [...(base.near_ids ?? [])];
  const seen = new Set(ids);
  for (const id of next.near_ids) if (!seen.has(id)) ids.push(id);
  return { ...base, semantic: true, near_ids: ids };
}

/** What the line shows; null = no line. */
export interface SearchMetaView {
  /** "Showing results for …": the corrected query. */
  corrected?: string;
  /** "No product matches every word, these are the closest". */
  relaxed?: true;
  /** "Did you mean …": queries to offer as links. */
  suggestions?: string[];
  /** "No product contains …. Showing related products." (replaces `relaxed`). */
  nearOnly?: true;
}

/**
 * The parts of the line for one listing state. `empty` = the listing shows
 * no product (other filters removed every match): the "closest results"
 * sentence would describe nothing, so only the correction and the
 * suggestions remain.
 */
export function searchMetaView(meta: SearchMeta | null | undefined, opts: { empty?: boolean } = {}): SearchMetaView | null {
  if (!meta || meta.mode === 'exact') return null;
  if (meta.mode === 'corrected') return meta.corrected ? { corrected: meta.corrected } : null;
  // Every listed product is a related one: that is said instead of "the closest matches".
  if (meta.semantic && meta.near_only) return opts.empty ? null : { nearOnly: true };
  const view: SearchMetaView = {};
  if (!opts.empty) view.relaxed = true;
  if (meta.suggestions?.length) view.suggestions = meta.suggestions;
  return view.relaxed || view.suggestions ? view : null;
}

/**
 * The meta of an answer for a list that holds no related product (the full,
 * unpaged list never does): the related keys are dropped, and a `near_only`
 * answer has no meta at all, because that list is the plain title search.
 * Without related keys: the same object.
 */
export function withoutNear(meta: SearchMeta | undefined): SearchMeta | undefined {
  if (!meta?.semantic) return meta;
  if (meta.near_only) return undefined;
  const rest: SearchMeta = { ...meta };
  delete rest.semantic;
  delete rest.near_only;
  delete rest.near_ids;
  return rest;
}

/** Texts of the line; `corrected` and `didYouMean` carry a `{query}` slot. */
export interface SearchMetaLabels {
  corrected: string;
  relaxed: string;
  didYouMean: string;
  /** "No product contains {query}. Showing related products." (related products only). */
  nearOnly?: string;
}

/** Texts of the related products of a search (namespace `smartSearch`). */
export interface RelatedLabels {
  /** "Related products" */
  heading: string;
  /** What a related product is, under the heading. */
  hint: string;
  /** "No product contains {query}. Showing related products." */
  nearOnly: string;
  /** "Related" */
  badge: string;
}

/** The related texts from a root translator with `raw` (`ns` = '' for one scoped to `smartSearch`). */
export function relatedLabels(t: { raw: (key: string) => unknown }, ns = 'smartSearch.'): RelatedLabels {
  const text = (key: string) => {
    const value = t.raw(`${ns}${key}`);
    return typeof value === 'string' ? value : '';
  };
  return { heading: text('relatedHeading'), hint: text('relatedHint'), nearOnly: text('nearOnly'), badge: text('relatedBadge') };
}

/**
 * The three texts from a next-intl translator (`t.raw`: the `{query}` slot
 * is filled with markup by the line, not by the formatter). `prefix` is the
 * namespace path for a root translator ('listing.'), '' for one already
 * scoped to `listing`.
 */
export function searchMetaLabels(t: { raw: (key: string) => unknown }, prefix = ''): SearchMetaLabels {
  const text = (key: string) => {
    const value = t.raw(`${prefix}${key}`);
    return typeof value === 'string' ? value : '';
  };
  return { corrected: text('searchCorrected'), relaxed: text('searchRelaxed'), didYouMean: text('searchDidYouMean') };
}

/** Splits a text around its `{query}` slot (no slot: the query goes last). */
export function splitQuerySlot(text: string): [before: string, after: string] {
  const at = text.indexOf('{query}');
  if (at < 0) return [text ? `${text} ` : '', ''];
  return [text.slice(0, at), text.slice(at + '{query}'.length)];
}
