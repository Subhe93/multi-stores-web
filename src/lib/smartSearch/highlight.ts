// Smart search: which parts of a product title match the typed words, so
// the search panel can emphasise them. The comparison ignores case and
// diacritics ("troja" marks "Tröja"), like the search itself. Pure module.

export interface HighlightPart {
  text: string;
  match: boolean;
}

/** Folded text plus, for each folded character, the index of its source character. */
function foldWithMap(source: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .toLocaleLowerCase();
    for (let k = 0; k < ch.length; k += 1) {
      folded += ch[k];
      map.push(i);
    }
  }
  return { folded, map };
}

/** The words of one or more queries, folded, longest first, without duplicates. */
export function highlightWords(...queries: Array<string | null | undefined>): string[] {
  const words = new Set<string>();
  for (const query of queries) {
    if (!query) continue;
    for (const word of foldWithMap(query).folded.split(/[^\p{L}\p{N}]+/u)) {
      if (word.length >= 2) words.add(word);
    }
  }
  return [...words].sort((a, b) => b.length - a.length).slice(0, 12);
}

/**
 * Splits a title into matching and other parts. A word matches where it
 * starts a word of the title or, from three characters, anywhere inside one
 * (compound words: "penna" in "Kulspetspenna").
 */
export function highlightParts(title: string, words: string[]): HighlightPart[] {
  if (!title || words.length === 0) return title ? [{ text: title, match: false }] : [];
  const { folded, map } = foldWithMap(title);
  const marked = new Array<boolean>(title.length).fill(false);
  for (const word of words) {
    let from = 0;
    for (;;) {
      const at = folded.indexOf(word, from);
      if (at < 0) break;
      const atWordStart = at === 0 || !/[\p{L}\p{N}]/u.test(folded[at - 1]);
      if (atWordStart || word.length >= 3) {
        for (let i = at; i < at + word.length; i += 1) marked[map[i]] = true;
      }
      from = at + 1;
    }
  }
  const parts: HighlightPart[] = [];
  for (let i = 0; i < title.length; i += 1) {
    const last = parts[parts.length - 1];
    if (last && last.match === marked[i]) last.text += title[i];
    else parts.push({ text: title[i], match: marked[i] });
  }
  return parts;
}
