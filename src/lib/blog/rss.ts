// RSS 2.0 of the store blog (M184, plans/blog/BLOG-DESIGN.md 6.6): one
// channel per locale, the 20 newest public posts. Plain text only (no HTML
// in descriptions); every value is XML-escaped.
//
// Pure module: no `next/*` imports.

/** XML escape (text and attribute values). */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Characters XML 1.0 cannot carry at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
}

/** RFC 822 date of an ISO string (`Tue, 01 Dec 2026 10:00:00 GMT`), or null. */
export function rfc822(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toUTCString();
}

const IMAGE_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** MIME type of an image URL from its extension, or null (the enclosure is then left out). */
export function imageMimeType(url: string): string | null {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  return IMAGE_TYPES[ext] ?? null;
}

export interface RssItem {
  title: string;
  /** Absolute canonical URL of the post. */
  link: string;
  /** ISO date. */
  published_at: string;
  description: string;
  /** Leaf category name first, then the tag names. */
  categories: string[];
  /** Absolute cover URL. */
  image?: string | null;
  /** M186: author name (`<dc:creator>`), else the store brand name. */
  creator?: string | null;
}

export interface RssChannel {
  title: string;
  /** Absolute URL of the blog index. */
  link: string;
  /** Absolute URL of the feed itself. */
  self: string;
  description: string;
  language: string;
  items: RssItem[];
}

/** The feed document. `lastBuildDate` = the newest item date (none for an empty channel). */
export function buildBlogRss(channel: RssChannel): string {
  const newest = channel.items.reduce<string | null>((acc, it) => (!acc || it.published_at > acc ? it.published_at : acc), null);
  const lastBuild = rfc822(newest);
  const items = channel.items.map((it) => {
    const pub = rfc822(it.published_at);
    const type = it.image ? imageMimeType(it.image) : null;
    return [
      '    <item>',
      `      <title>${xmlEscape(it.title)}</title>`,
      `      <link>${xmlEscape(it.link)}</link>`,
      `      <guid isPermaLink="true">${xmlEscape(it.link)}</guid>`,
      ...(it.creator?.trim() ? [`      <dc:creator>${xmlEscape(it.creator.trim())}</dc:creator>`] : []),
      ...(pub ? [`      <pubDate>${pub}</pubDate>`] : []),
      ...(it.description ? [`      <description>${xmlEscape(it.description)}</description>`] : []),
      ...it.categories.filter(Boolean).map((c) => `      <category>${xmlEscape(c)}</category>`),
      // The size of the image is unknown: length 0, as the RSS Advisory
      // Board recommends for that case.
      ...(it.image && type ? [`      <enclosure url="${xmlEscape(it.image)}" length="0" type="${type}" />`] : []),
      '    </item>',
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <channel>',
    `    <title>${xmlEscape(channel.title)}</title>`,
    `    <link>${xmlEscape(channel.link)}</link>`,
    `    <atom:link href="${xmlEscape(channel.self)}" rel="self" type="application/rss+xml" />`,
    `    <description>${xmlEscape(channel.description || channel.title)}</description>`,
    `    <language>${xmlEscape(channel.language)}</language>`,
    ...(lastBuild ? [`    <lastBuildDate>${lastBuild}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
