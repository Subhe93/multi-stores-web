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
}

/** Most suggestions kept (the API contract allows up to three). */
export const SEARCH_META_MAX_SUGGESTIONS = 3;
/** Longest text kept (the API cuts a query at 100 characters). */
const MAX_TEXT = 120;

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

/** What the line shows; null = no line. */
export interface SearchMetaView {
  /** "Showing results for …": the corrected query. */
  corrected?: string;
  /** "No product matches every word, these are the closest". */
  relaxed?: true;
  /** "Did you mean …": queries to offer as links. */
  suggestions?: string[];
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
  const view: SearchMetaView = {};
  if (!opts.empty) view.relaxed = true;
  if (meta.suggestions?.length) view.suggestions = meta.suggestions;
  return view.relaxed || view.suggestions ? view : null;
}

/** Texts of the line; `corrected` and `didYouMean` carry a `{query}` slot. */
export interface SearchMetaLabels {
  corrected: string;
  relaxed: string;
  didYouMean: string;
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
