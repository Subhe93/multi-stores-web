// Splits the sanitised HTML of a blog post at its product embeds (M184,
// plans/blog/BLOG-DESIGN.md D8, 6.3, 9.4). The API keeps the embed markup
// exactly as the editor writes it:
//
//   <figure class="ms-product-embed"><a href="product:<uuid>">LABEL</a></figure>
//
// The page renders a live product card in its place. Anywhere else (RSS, a
// renderer that does not split) the same markup degrades to a plain link.
//
// Pure module: no `next/*` imports.

export type BlogBodySegment =
  | { kind: 'html'; html: string }
  | {
      kind: 'product';
      /** Lower-case product id. */
      id: string;
      /** Plain-text label written at insert time. */
      label: string;
      /** The original figure markup (rendered as a link when no card is shown). */
      raw: string;
    };

// One top-level figure with exactly one product link inside. The label is
// matched lazily up to the first `</a>`, so a following figure is never
// swallowed; anything that does not fit stays HTML.
const EMBED_RE =
  /<figure class="ms-product-embed">\s*<a href="product:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})">([^<]*)<\/a>\s*<\/figure>/g;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

function decodeText(text: string): string {
  return text
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name: string) => ENTITIES[name] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Body segments in document order; empty HTML pieces are dropped. */
export function splitBlogBody(html: string | null | undefined): BlogBodySegment[] {
  const source = html ?? '';
  const out: BlogBodySegment[] = [];
  let last = 0;
  for (const m of source.matchAll(EMBED_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ kind: 'html', html: source.slice(last, start) });
    out.push({ kind: 'product', id: m[1]!.toLowerCase(), label: decodeText(m[2] ?? ''), raw: m[0] });
    last = start + m[0].length;
  }
  if (last < source.length) out.push({ kind: 'html', html: source.slice(last) });
  return out.filter((s) => s.kind === 'product' || s.html.trim() !== '');
}

/** Distinct product ids of the embeds, in document order. */
export function blogEmbedIds(segments: readonly BlogBodySegment[]): string[] {
  const out: string[] = [];
  for (const s of segments) if (s.kind === 'product' && !out.includes(s.id)) out.push(s.id);
  return out;
}

/** At most this many distinct products are shown as cards on one post page (D9). */
export const BLOG_MAX_PRODUCT_CARDS = 12;

/**
 * Product ids that get a card on a post page: the related products first,
 * then the embeds in body order, distinct, at most `max`.
 */
export function blogCardProductIds(
  relatedIds: readonly string[],
  embedIds: readonly string[],
  max = BLOG_MAX_PRODUCT_CARDS,
): string[] {
  const out: string[] = [];
  for (const id of [...relatedIds, ...embedIds]) {
    const key = id.toLowerCase();
    if (!out.includes(key)) out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Embeds without a card slot (past the per-page limit) go back into the HTML
 * as their original markup, so the link rewriter resolves them to a plain
 * product link. Neighbouring HTML segments are merged.
 */
export function withCardSlots(segments: readonly BlogBodySegment[], cardIds: ReadonlySet<string>): BlogBodySegment[] {
  const out: BlogBodySegment[] = [];
  for (const s of segments) {
    const asHtml = s.kind === 'product' && !cardIds.has(s.id) ? s.raw : null;
    const prev = out[out.length - 1];
    if (s.kind === 'html' || asHtml !== null) {
      const html = s.kind === 'html' ? s.html : asHtml!;
      if (prev && prev.kind === 'html') prev.html += html;
      else out.push({ kind: 'html', html });
    } else {
      out.push({ ...s });
    }
  }
  return out;
}
