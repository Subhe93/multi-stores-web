// Root-relative links in a blog body get the request's link prefix (M184,
// plans/blog/BLOG-DESIGN.md D13, 6.3): the owner inserts `/blog/<slug>` or
// any store path without a locale, and on `/ar/...` or an M156 `/de-at/...`
// page the link must stay in that locale. `RichHtml` localizes no links.
//
// Only `href="/..."` values are touched; protocol-relative (`//host`),
// absolute, mailto / tel, anchors and query-only links stay as they are, and
// so do upload / API paths and links already under the prefix.
//
// Pure module: no `next/*` imports.

const HREF_RE = /(\shref=)(["'])(\/[^"']*)\2/gi;

const SKIP = [/^\/\//, /^\/uploads(?:[/?#]|$)/i, /^\/api(?:[/?#]|$)/i];

function isUnder(url: string, own: string): boolean {
  return url === own || (url.startsWith(own) && ['/', '?', '#'].includes(url.charAt(own.length)));
}

/** Prefixes one root-relative URL (`prefix` = '', '/ar', '/de-at'). */
export function localizeBodyHref(url: string, prefix: string): string {
  if (!prefix || !url.startsWith('/')) return url;
  if (SKIP.some((re) => re.test(url))) return url;
  if (isUnder(url, prefix)) return url;
  if (url === '/' || url.startsWith('/?') || url.startsWith('/#')) return `${prefix}${url.slice(1)}`;
  return `${prefix}${url}`;
}

/** Every root-relative `href` of the HTML under `prefix`. */
export function localizeBodyLinks(html: string, prefix: string): string {
  if (!prefix || !html) return html;
  return html.replace(HREF_RE, (_m, attr: string, quote: string, url: string) => `${attr}${quote}${localizeBodyHref(url, prefix)}${quote}`);
}
