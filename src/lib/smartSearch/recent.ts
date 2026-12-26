// Smart search: the visitor's recent searches of one store. Kept in the
// browser only (localStorage, one key per store), never sent anywhere.
// Newest first, at most six, no duplicates (case-insensitive). Every read
// and write survives a blocked or corrupt storage.

export const RECENT_MAX = 6;
const TEXT_MAX = 100;

const key = (slug: string) => `ms.search.recent.${slug}`;

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text && text.length <= TEXT_MAX ? text : null;
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

function normalise(entries: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const text = clean(entry);
    if (text && !out.some((kept) => same(kept, text))) out.push(text);
    if (out.length === RECENT_MAX) break;
  }
  return out;
}

function write(slug: string, entries: string[]): string[] {
  try {
    if (entries.length === 0) window.localStorage.removeItem(key(slug));
    else window.localStorage.setItem(key(slug), JSON.stringify(entries));
  } catch {
    // Private mode / blocked storage: the list lasts for this view only.
  }
  return entries;
}

export function readRecentSearches(slug: string): string[] {
  try {
    const raw = window.localStorage.getItem(key(slug));
    return raw ? normalise(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** Puts a search first in the list; returns the new list. */
export function addRecentSearch(slug: string, query: string): string[] {
  const text = clean(query);
  const current = readRecentSearches(slug);
  if (!text) return current;
  return write(slug, normalise([text, ...current.filter((entry) => !same(entry, text))]));
}

export function removeRecentSearch(slug: string, query: string): string[] {
  return write(slug, readRecentSearches(slug).filter((entry) => !same(entry, query.trim())));
}

export function clearRecentSearches(slug: string): string[] {
  return write(slug, []);
}
