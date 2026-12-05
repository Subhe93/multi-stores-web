// Render-time pass over editor-saved rich text (M176; product descriptions).
//
// Pure string work: no DOM and no imports besides the shared contract module,
// so the server render and the client render produce the same bytes (no
// hydration mismatch) and the spec runs in the node project.
//
// What the pass does to the stored (API-sanitized) HTML:
// - `/uploads/...` in img/video/source `src`, video `poster` and link `href`
//   gets the API origin (the storefront host serves no /uploads route; the
//   database keeps host-independent paths);
// - an `http:` media URL is upgraded to https (the enforced CSP and the
//   mixed-content rules block it otherwise);
// - images get `loading="lazy"` / `decoding="async"` when they lack them;
// - an uploaded <video> stays a native element: controls, preload=metadata,
//   playsinline; never autoplay / loop / muted; its `src` / `poster` and a
//   <source src> are kept only when they point into our own storage;
// - EVERY <iframe> leaves the markup. One the shared parser accepts
//   (YouTube / Vimeo) becomes an inert placeholder in the same position:
//   a <span>, so it stays balanced inside p / li / td / figure. The client
//   mounts the consent-aware player into it (components/common/RichHtml).
//   Any other iframe is removed.
// - on any doubt the fallback is "strip every iframe", never the raw HTML:
//   the server must not emit a third-party frame before the visitor agrees.

import {
  RTE_VIDEO_FORBIDDEN_ATTRS,
  isRteEmbedPoster,
  isRteUploadPath,
  parseEmbedUrl,
  readRteAlign,
  readRteSize,
  rteMediaClass,
  type RichEmbedKind,
} from '@multi-stores/core/rich-content';
import { stripHtmlToText } from './htmlText';

/**
 * Typography + overflow classes of a product description. One definition:
 * the product page, the product blocks and the rich-text section share it.
 */
export const PRODUCT_PROSE_CLASS =
  'prose prose-gray prose-sm max-w-none text-gray-600 leading-relaxed wrap-break-word [&_img]:h-auto [&_img]:max-w-full [&_table]:block [&_table]:overflow-x-auto [&_iframe]:max-w-full [&_pre]:overflow-x-auto';

/** Class of the placeholder that replaces an embed iframe. */
export const RTE_EMBED_CLASS = 'rte-embed';
/** Attribute carrying the slot index (into `RichHtmlResult.embeds`). */
export const RTE_EMBED_ATTR = 'data-rte-embed';

export interface RichEmbedSlot {
  /** Index in document order; the value of `data-rte-embed`. */
  index: number;
  kind: RichEmbedKind;
  id: string;
  /** Vimeo privacy hash of an unlisted video. */
  hash?: string;
  /** Privacy-enhanced embed URL without autoplay. */
  embedUrl: string;
  /** Watch page on the provider's site. */
  watchUrl: string;
  /** Absolute URL of the self-hosted poster, or null. */
  poster: string | null;
  /** Plain-text title of the stored iframe ('' when it had none). */
  title: string;
}

export interface RichHtmlResult {
  html: string;
  embeds: RichEmbedSlot[];
}

export interface RichHtmlOptions {
  /** Origin that serves /uploads (the API), without a trailing slash. */
  apiOrigin: string;
}

// ── Tag scanner ──

// A comment, or one tag: name up to whitespace, `/` or `>`, then attributes
// with quoted values allowed to hold `>`. A tag with an unbalanced quote
// does not match and stays as text for the final iframe check.
const TOKEN_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// An iframe start or end tag: the name ends at whitespace, `/`, `>` or EOF.
const IFRAME_TAG = /<\/?iframe(?=[\s/>]|$)/i;
const IFRAME_PAIR_G = /<iframe(?=[\s/>])[\s\S]*?<\/iframe\s*>/gi;
const IFRAME_ANY_G = /<\/?iframe(?=[\s/>]|$)[^>]*>?/gi;
const IFRAME_CLOSE_G = /<\/iframe\s*>/gi;

interface Attr {
  name: string;
  /** Raw attribute text (entities kept); null for a bare attribute. */
  value: string | null;
}

function parseAttrs(raw: string): Attr[] {
  const out: Attr[] = [];
  const seen = new Set<string>();
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(raw))) {
    const name = m[1].toLowerCase();
    // Like the browser: the first of two equal attributes wins.
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ name, value: m[2] ?? m[3] ?? m[4] ?? null });
  }
  return out;
}

const getAttr = (attrs: Attr[], name: string): string | null => attrs.find((a) => a.name === name)?.value ?? null;
const hasAttr = (attrs: Attr[], name: string): boolean => attrs.some((a) => a.name === name);

function setAttr(attrs: Attr[], name: string, value: string | null): void {
  const found = attrs.find((a) => a.name === name);
  if (found) found.value = value;
  else attrs.push({ name, value });
}

/** Raw attribute text is kept; only a double quote needs escaping. */
const attrValue = (v: string): string => v.replace(/"/g, '&quot;');

function serializeTag(name: string, attrs: Attr[]): string {
  let out = `<${name}`;
  for (const a of attrs) out += a.value === null ? ` ${a.name}` : ` ${a.name}="${attrValue(a.value)}"`;
  return `${out}>`;
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── URL rules ──

function mediaUrl(value: string, apiOrigin: string): string {
  const v = value.trim();
  // (A type guard on a string would narrow the other branch to never.)
  const own: boolean = isRteUploadPath(v);
  if (own) return `${apiOrigin}${v}`;
  if (/^http:\/\//i.test(v)) {
    // The API itself may be plain http (local development): keep it.
    if (apiOrigin && v.toLowerCase().startsWith(`${apiOrigin.toLowerCase()}/`)) return v;
    return `https://${v.slice(7)}`;
  }
  return value;
}

/**
 * URL of an uploaded video, its poster or a `<source>`: own storage only
 * (a relative /uploads path, or an absolute URL on the API origin). Anything
 * else gives null and the attribute is dropped, so the page never makes a
 * visitor's browser contact a third-party host for a video.
 */
function ownMediaUrl(value: string, apiOrigin: string): string | null {
  const v = value.trim();
  const own: boolean = isRteUploadPath(v);
  if (own) return `${apiOrigin}${v}`;
  if (apiOrigin && v.toLowerCase().startsWith(`${apiOrigin.toLowerCase()}/uploads/`)) {
    const path: string = v.slice(apiOrigin.length);
    const ok: boolean = isRteUploadPath(path);
    if (ok) return v;
  }
  return null;
}

/** Keeps `name` only as an own-storage URL (resolved); drops it otherwise. */
function keepOwnUrl(attrs: Attr[], name: string, apiOrigin: string): Attr[] {
  const a = attrs.find((x) => x.name === name);
  if (!a) return attrs;
  const next = a.value === null ? null : ownMediaUrl(a.value, apiOrigin);
  if (next === null) return attrs.filter((x) => x !== a);
  a.value = next;
  return attrs;
}

/** Rewrites one URL attribute in place; true when it changed. */
function rewriteUrl(attrs: Attr[], name: string, map: (v: string) => string): boolean {
  const a = attrs.find((x) => x.name === name);
  if (!a || a.value === null) return false;
  const next = map(a.value);
  if (next === a.value) return false;
  a.value = next;
  return true;
}

// ── Embed placeholder ──

const PROVIDER_NAME: Record<RichEmbedKind, string> = { youtube: 'YouTube', vimeo: 'Vimeo' };

function embedPlaceholder(attrs: Attr[], embeds: RichEmbedSlot[], apiOrigin: string, insideLink: boolean): string {
  const parsed = parseEmbedUrl(getAttr(attrs, 'src'));
  if (!parsed) return '';

  const rawPoster = getAttr(attrs, 'data-poster');
  // Strict shape only (review R3). Used as an <img src>, never inside a style.
  const poster = isRteEmbedPoster(rawPoster) ? `${apiOrigin}${rawPoster}` : null;
  const title = stripHtmlToText(getAttr(attrs, 'title')).slice(0, 200);
  const slot: RichEmbedSlot = {
    index: embeds.length,
    kind: parsed.kind,
    id: parsed.id,
    ...(parsed.hash ? { hash: parsed.hash } : {}),
    embedUrl: parsed.embedUrl,
    watchUrl: parsed.canonicalUrl,
    poster,
    title,
  };
  embeds.push(slot);

  const cls = getAttr(attrs, 'class');
  // `not-prose`: the typography plugin must not style the player controls.
  const className = rteMediaClass(`${RTE_EMBED_CLASS} not-prose`, { align: readRteAlign(cls), size: readRteSize(cls) });
  let out = `<span class="${className}" ${RTE_EMBED_ATTR}="${slot.index}" data-rte-kind="${slot.kind}">`;
  if (poster) out += `<img class="rte-embed-poster" src="${escapeText(poster)}" alt="" loading="lazy" decoding="async">`;
  // Works without JavaScript and requests nothing from the provider. Left
  // out inside a link: a nested <a> would close the outer one in the parser.
  if (!insideLink) {
    out += `<a class="rte-embed-link" href="${escapeText(slot.watchUrl)}" target="_blank" rel="noopener noreferrer">${escapeText(title || PROVIDER_NAME[slot.kind])}</a>`;
  }
  return `${out}</span>`;
}

// ── Public API ──

/** Removes every iframe tag (and what it wraps). The safe fallback. */
export function stripIframes(html: string | null | undefined): string {
  let s = html || '';
  let prev: string;
  do {
    prev = s;
    s = s.replace(IFRAME_PAIR_G, '').replace(IFRAME_ANY_G, '');
  } while (s !== prev);
  return s;
}

function transform(html: string, apiOrigin: string): RichHtmlResult {
  const embeds: RichEmbedSlot[] = [];
  const url = (v: string) => mediaUrl(v, apiOrigin);
  let out = '';
  let last = 0;
  let linkDepth = 0;
  const re = new RegExp(TOKEN_RE.source, 'g');
  let m: RegExpExecArray | null;

  while ((m = re.exec(html))) {
    out += html.slice(last, m.index);
    last = re.lastIndex;
    // Comments are dropped (the API sanitizer never stores one).
    if (m[2] === undefined) continue;

    const closing = m[1] === '/';
    const name = m[2].toLowerCase();

    if (name === 'iframe') {
      if (closing) continue;
      // An iframe's content is raw text for the parser: skip to its end tag.
      IFRAME_CLOSE_G.lastIndex = last;
      const end = IFRAME_CLOSE_G.exec(html);
      if (end) {
        last = end.index + end[0].length;
        re.lastIndex = last;
      }
      out += embedPlaceholder(parseAttrs(m[3]), embeds, apiOrigin, linkDepth > 0);
      continue;
    }

    if (closing) {
      if (name === 'a') linkDepth = Math.max(0, linkDepth - 1);
      out += m[0];
      continue;
    }

    if (name === 'a') {
      linkDepth += 1;
      const attrs = parseAttrs(m[3]);
      const changed = rewriteUrl(attrs, 'href', (v) => (isRteUploadPath(v.trim()) ? `${apiOrigin}${v.trim()}` : v));
      out += changed ? serializeTag('a', attrs) : m[0];
      continue;
    }

    if (name === 'img') {
      const attrs = parseAttrs(m[3]);
      let changed = rewriteUrl(attrs, 'src', url);
      if (!hasAttr(attrs, 'loading')) {
        attrs.push({ name: 'loading', value: 'lazy' });
        changed = true;
      }
      if (!hasAttr(attrs, 'decoding')) {
        attrs.push({ name: 'decoding', value: 'async' });
        changed = true;
      }
      out += changed ? serializeTag('img', attrs) : m[0];
      continue;
    }

    if (name === 'video') {
      let attrs = parseAttrs(m[3]).filter((a) => !(RTE_VIDEO_FORBIDDEN_ATTRS as readonly string[]).includes(a.name));
      // Defence in depth behind the API sanitizer: own storage only.
      attrs = keepOwnUrl(attrs, 'src', apiOrigin);
      attrs = keepOwnUrl(attrs, 'poster', apiOrigin);
      if (!hasAttr(attrs, 'controls')) attrs.push({ name: 'controls', value: null });
      setAttr(attrs, 'preload', 'metadata');
      if (!hasAttr(attrs, 'playsinline')) attrs.push({ name: 'playsinline', value: null });
      out += serializeTag('video', attrs);
      continue;
    }

    if (name === 'source') {
      out += serializeTag('source', keepOwnUrl(parseAttrs(m[3]), 'src', apiOrigin));
      continue;
    }

    out += m[0];
  }
  out += html.slice(last);

  // Anything the scanner could not read as a tag (unbalanced quotes) and
  // that still names an iframe: no placeholders, no iframes.
  if (IFRAME_TAG.test(out)) throw new Error('iframe left after the rich-text pass');
  return { html: out, embeds };
}

/**
 * Storefront form of a stored rich-text HTML string, plus the embeds to
 * mount into its placeholders. Deterministic: same input, same output, on
 * the server and in the browser. Never returns an iframe.
 */
export function renderRichHtml(html: string | null | undefined, options: RichHtmlOptions): RichHtmlResult {
  const source = typeof html === 'string' ? html : '';
  if (!source) return { html: '', embeds: [] };
  const apiOrigin = (options.apiOrigin || '').replace(/\/+$/, '');
  try {
    return transform(source, apiOrigin);
  } catch {
    return { html: stripIframes(source), embeds: [] };
  }
}
