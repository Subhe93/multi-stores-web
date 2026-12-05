// Plain text of editor-saved HTML (shared by SEO helpers; no imports, so any
// module can use it without an import cycle).

const NAMED_ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// An image caption is not part of the running text (M176): a meta
// description or JSON-LD text must not read "...sentence. Caption next...".
const FIGCAPTION_RE = /<figcaption(?=[\s/>])[^>]*>[\s\S]*?<\/figcaption\s*>/gi;

/**
 * Plain text of an HTML fragment: tags stripped, the common entities decoded
 * (so an editor-saved `<p>&nbsp;</p>` counts as empty), whitespace collapsed.
 * `<figcaption>` content is dropped; a `<figure>` (like every tag) separates
 * the text around it with a space.
 */
export function stripHtmlToText(html: string | null | undefined): string {
  return (html || '')
    .replace(FIGCAPTION_RE, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
      const lower = code.toLowerCase();
      if (lower.startsWith('#')) {
        const cp = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      return NAMED_ENTITIES[lower] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Author-written plain text (an SEO description): line breaks and runs of
 * whitespace become one space, ends trimmed. Never clipped (author intent).
 */
export function collapseWhitespace(text: string | null | undefined): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}
