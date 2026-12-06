// Coupon name and description shown to the shopper (M182b).
//
// The store owner writes a title and a description per locale for every
// coupon. POST /promotions/validate-coupon and /promotions/coupon-preview
// send every row as `translations`; the storefront keeps the array on the
// applied coupon and picks the text at render time, so a language switch
// needs no new request. Both texts are plain text: callers render them as
// text nodes, never as HTML.

/** One translation row of a promotion, as the API sends it. */
export interface CouponTranslation {
  locale: string;
  title: string;
  description: string | null;
}

/** What a surface shows next to the code; null = show nothing. */
export interface CouponTexts {
  title: string | null;
  description: string | null;
}

// A promotion has one row per store locale; anything far beyond that is not
// a real answer and is cut so a stored coupon stays small.
const MAX_ROWS = 50;

// The API sends the texts as stored and the columns are unbounded. A surface
// shows one line of the title and three of the description, so longer texts
// are cut here: the coupon is persisted per store in localStorage.
export const MAX_TITLE_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 600;

/** Cuts a text to `max` UTF-16 units without splitting a surrogate pair. */
function capText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/**
 * Validates `translations` of an API answer or a stored coupon. Returns
 * undefined when the field is absent or not an array (older API build, older
 * stored coupon), otherwise the usable rows (possibly none).
 */
export function parseCouponTranslations(raw: unknown): CouponTranslation[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rows: CouponTranslation[] = [];
  for (const entry of raw) {
    if (rows.length >= MAX_ROWS) break;
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    if (typeof r.locale !== 'string' || r.locale.trim() === '') continue;
    rows.push({
      locale: r.locale.trim(),
      title: typeof r.title === 'string' ? capText(r.title, MAX_TITLE_LENGTH) : '',
      description: typeof r.description === 'string' ? capText(r.description, MAX_DESCRIPTION_LENGTH) : null,
    });
  }
  return rows;
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

/**
 * Plain text of a stored title or description. The dashboard description
 * field is a rich-text editor, so the stored value can be HTML ("<p></p>"
 * for an empty one). Block ends become line breaks, other tags are removed,
 * the common entities are decoded, and a tag cut in half by the length cap is dropped. The result is still
 * rendered as a text node.
 */
export function couponPlainText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6]|blockquote)\s*>/gi, '\n')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/<\/?[a-zA-Z][^>]*$/, ' ')
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const sameLocale = (a: string, b: string | null | undefined): boolean =>
  typeof b === 'string' && b.trim() !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The title and description to show for a coupon: the row of the current
 * locale, else the store's primary locale, else the first row. A title that
 * is empty or just repeats the code is not shown; an empty description is
 * not shown.
 */
export function couponTexts(
  translations: readonly CouponTranslation[] | null | undefined,
  code: string | null | undefined,
  locale: string | null | undefined,
  primaryLocale?: string | null,
): CouponTexts {
  const rows = Array.isArray(translations) ? translations.filter((r) => r && typeof r.locale === 'string') : [];
  if (rows.length === 0) return { title: null, description: null };
  const row =
    rows.find((r) => sameLocale(r.locale, locale)) ??
    rows.find((r) => sameLocale(r.locale, primaryLocale)) ??
    rows[0];
  const title = typeof row.title === 'string' ? couponPlainText(row.title) : '';
  const description = typeof row.description === 'string' ? couponPlainText(row.description) : '';
  const repeatsCode = title.toLowerCase() === (code ?? '').trim().toLowerCase();
  return {
    title: title !== '' && !repeatsCode ? title : null,
    description: description !== '' ? description : null,
  };
}
