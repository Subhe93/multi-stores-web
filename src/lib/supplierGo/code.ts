// Shapes of supplier codes (store app `supplier_sync`). Pure, no import.
//
// The real code shapes are settled by the supplier probe; until then these
// two rules are deliberately loose constants. A text that passes
// `looksLikeArticleCode` and names no product costs one read and then falls
// back to the normal search, so a false positive is harmless.

/** What the `/go/<code>` page accepts at all (the API applies the same rule). */
const GO_CODE = /^[A-Za-z0-9._-]{2,64}$/;

/** A search text that reads as a model or article code: `CA6502`, `CA6502-01-3`. */
const ARTICLE_CODE = /^(?=.{4,32}$)[A-Za-z0-9._-]*[A-Za-z][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*\d[A-Za-z0-9._-]*\d[A-Za-z0-9._-]*$/;

/** The trimmed code when the text may be asked from the go route, else null. */
export function cleanGoCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim();
  return GO_CODE.test(code) ? code : null;
}

/**
 * True when a search text looks like an article or model code: no space, 4 to
 * 32 characters of letters, digits, dot, underscore and hyphen, with at least
 * one letter that is followed, anywhere later, by at least three digits.
 */
export function looksLikeArticleCode(text: unknown): boolean {
  return typeof text === 'string' && ARTICLE_CODE.test(text.trim());
}
