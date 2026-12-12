// Query parameters of the blog lists (M184, plans/blog/BLOG-DESIGN.md D3,
// D21, 6.1). Pure module.

/** Longest search query the API accepts. */
export const BLOG_SEARCH_MAX_CHARS = 100;
/** Search results are paged up to this page (the API answers 400 past it). */
export const BLOG_SEARCH_MAX_PAGE = 50;

/**
 * The `s` value of a request: trimmed, NFC, inner whitespace collapsed and
 * cut at 100 characters (the form field has the same limit). '' = no query.
 * A repeated parameter uses its first value.
 */
export function normalizeBlogSearch(raw: string | string[] | undefined | null): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return '';
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, BLOG_SEARCH_MAX_CHARS).join('').trim();
}

/** The query without `page` and `lang` (for the redirect of a non-canonical page value). */
export function withoutPage(query: Record<string, string | string[] | undefined>): Record<string, string | string[] | undefined> {
  const rest = { ...query };
  delete rest.page;
  return rest;
}
