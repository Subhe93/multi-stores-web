// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 3.2, 3.3): pure builders of
// the blog template contexts, the heading ids + table of contents of a post
// body, the section rule of a published blog template, the builder preview
// context and the props of the magic sections. Shared by the routes, the
// builder preview and the tests. Pure module: no `next/*`, no server-only.

import { demoteContentHeadings } from '@/lib/productContent';
import { buildListingPager, type ListingPagerModel } from '@/lib/listingPageParam';
import { toPickedProduct, type PickedSourceRow } from '@/themes/creative/data/pickedProducts';
import type { SectionInstance, SectionRenderProps } from '@/themes/types';
import { blogCardProductIds, blogEmbedIds, splitBlogBody, withCardSlots, type BlogBodySegment } from './body';
import { blogAuthorPath, blogCategoryPath, blogHref, blogTagPath, BLOG_PATH } from './paths';
import type { BlogMeta, BlogSidebarData, PublicAuthor, PublicCategory, PublicPost, PublicPostList, PublicTerm } from './types';
import type {
  BlogAuthorView,
  BlogCardProduct,
  BlogChip,
  BlogCrumbLink,
  BlogListingContext,
  BlogListingMode,
  BlogPostContext,
  BlogPreviewSample,
  BlogTemplateContext,
  BlogTemplateType,
  BlogTocItem,
} from './templateTypes';

export const BLOG_LISTING_SECTION_KEY = 'blog-listing';
export const BLOG_ARTICLE_SECTION_KEY = 'blog-article';

export const BLOG_TEMPLATE_TYPES: readonly BlogTemplateType[] = [
  'BLOG_INDEX_TEMPLATE',
  'BLOG_POST_TEMPLATE',
  'BLOG_CATEGORY_TEMPLATE',
  'BLOG_TAG_TEMPLATE',
  'BLOG_AUTHOR_TEMPLATE',
];

export function isBlogTemplateType(value: unknown): value is BlogTemplateType {
  return typeof value === 'string' && (BLOG_TEMPLATE_TYPES as readonly string[]).includes(value);
}

/** Magic section key of a blog template type. */
export function blogMagicKey(type: BlogTemplateType): string {
  return type === 'BLOG_POST_TEMPLATE' ? BLOG_ARTICLE_SECTION_KEY : BLOG_LISTING_SECTION_KEY;
}

// ── Labels the builders need (the caller translates) ───────────────────────

export interface BlogContextLabels {
  /** "Home" of the breadcrumb. */
  home: string;
  /** Blog title (owner title, else the translated "Blog"). */
  blogTitle: string;
  /** First chip of the index ("All posts"). */
  allPosts: string;
}

function archiveCrumbs(lp: string, labels: BlogContextLabels, ancestors: readonly { name: string; slug: string }[]): BlogCrumbLink[] {
  return [
    { name: labels.home, href: `${lp}/` },
    { name: labels.blogTitle, href: blogHref(lp, BLOG_PATH) },
    ...ancestors.map((a) => ({ name: a.name, href: blogHref(lp, blogCategoryPath(a.slug)) })),
  ];
}

// ── Authors (M186) ────────────────────────────────────────────────────────

/**
 * An author entity of the API as the components render it. `linkable` =
 * the author page exists in the locale of the links (`lp`); else href null.
 */
export function blogAuthorView(author: PublicAuthor, lp: string, linkable: boolean): BlogAuthorView {
  return {
    name: author.name,
    href: linkable && author.slug ? blogHref(lp, blogAuthorPath(author.slug)) : null,
    avatar: author.avatar?.url ? { url: author.avatar.url, width: author.avatar.width ?? null, height: author.avatar.height ?? null } : null,
    jobTitle: author.job_title?.trim() || null,
    bio: author.bio?.trim() || null,
    links: Array.isArray(author.links) ? author.links.filter((l) => l && l.kind && l.url) : [],
    postCount: typeof author.post_count === 'number' ? author.post_count : 0,
  };
}

/** The author archive head as a term row (description = bio, no ancestors). */
function authorTermRow(author: PublicAuthor): PublicTerm {
  return {
    id: author.id,
    slug: author.slug,
    name: author.name,
    description: author.bio,
    meta_title: null,
    meta_desc: null,
    translations: author.translations ?? [],
    ancestors: [],
  };
}

// ── Listing ───────────────────────────────────────────────────────────────

export interface BlogListingInput {
  mode: BlogListingMode;
  locale: string;
  lp: string;
  list: Pick<PublicPostList, 'blog' | 'sticky' | 'items' | 'total' | 'category' | 'tag' | 'author'>;
  /** Categories of the store (index page 1 chips, category children). */
  categories: readonly PublicCategory[];
  page: number;
  pager: ListingPagerModel;
  search: string;
  sidebar: BlogSidebarData | null;
  labels: BlogContextLabels;
  sample?: boolean;
}

/** Context of the index, search, category, tag and author pages. */
export function blogListingContext(input: BlogListingInput): BlogListingContext {
  const { mode, lp, page, list, labels } = input;
  const authorRow = mode === 'author' ? (list.author ?? null) : null;
  const termRow: PublicTerm | null =
    mode === 'category' ? list.category : mode === 'tag' ? list.tag : authorRow ? authorTermRow(authorRow) : null;
  const term = termRow ? { id: termRow.id, slug: termRow.slug, name: termRow.name, description: termRow.description } : null;
  const breadcrumb: BlogCrumbLink[] = termRow ? [...archiveCrumbs(lp, labels, termRow.ancestors ?? []), { name: termRow.name }] : [];
  let chips: BlogChip[] = [];
  if (page === 1 && mode === 'index') {
    const top = input.categories.filter((c) => c.depth === 1);
    if (top.length > 0) {
      chips = [
        { id: 'all', name: labels.allPosts, href: blogHref(lp, BLOG_PATH), current: true },
        ...top.map((c) => ({ id: c.id, name: c.name, href: blogHref(lp, blogCategoryPath(c.slug)) })),
      ];
    }
  } else if (page === 1 && mode === 'category' && termRow) {
    chips = input.categories
      .filter((c) => c.parent_id === termRow.id)
      .map((c) => ({ id: c.id, name: c.name, href: blogHref(lp, blogCategoryPath(c.slug)) }));
  }
  return {
    kind: 'listing',
    mode,
    locale: input.locale,
    lp,
    blog: list.blog,
    term,
    breadcrumb,
    page,
    sticky: mode === 'index' && page === 1 ? [...(list.sticky ?? [])] : [],
    items: [...list.items],
    total: list.total,
    pager: input.pager,
    chips,
    search: mode === 'search' ? input.search : '',
    sidebar: input.sidebar,
    // The archive exists in this locale (the API answered it), so the link is live.
    author: authorRow ? blogAuthorView(authorRow, lp, true) : null,
    ...(input.sample ? { sample: true } : null),
  };
}

// ── Post ──────────────────────────────────────────────────────────────────

export interface BlogPostInput {
  post: PublicPost;
  lp: string;
  byline: string;
  /** Body segments after the link pipeline (embeds without a card slot already back in HTML). */
  segments: readonly BlogBodySegment[];
  products: Record<string, BlogCardProduct>;
  currency: string;
  share: BlogPostContext['share'];
  sidebar: BlogSidebarData | null;
  storeProgressBar: boolean;
  labels: Pick<BlogContextLabels, 'home' | 'blogTitle'>;
  /**
   * M186: locale of the request links (`lp`). The author link is built only
   * when it equals the post locale (a fallback-locale render could link an
   * author page that 404s). Undefined = the post locale (builder preview).
   */
  requestLocale?: string;
  sample?: boolean;
}

/** M186: the author of a post: entity (href when its page exists in the link locale), typed name, or null. */
export function blogPostAuthor(post: Pick<PublicPost, 'author' | 'author_name' | 'locale'>, lp: string, requestLocale?: string): BlogAuthorView | null {
  if (post.author?.slug && post.author.name) {
    const linkable = (post.author.post_count ?? 0) > 0 && (requestLocale ?? post.locale) === post.locale;
    return blogAuthorView(post.author, lp, linkable);
  }
  const typed = typeof post.author_name === 'string' ? post.author_name.trim() : '';
  return typed ? { name: typed, href: null, avatar: null, jobTitle: null, bio: null, links: [], postCount: 0 } : null;
}

/** Context of one post page. */
export function blogPostContext(input: BlogPostInput): BlogPostContext {
  const { post, lp } = input;
  const { segments, toc } = addHeadingIds(input.segments);
  const ancestors = [...(post.category_ancestors ?? []), ...(post.category ? [post.category] : [])];
  return {
    kind: 'post',
    locale: post.locale,
    lp,
    blog: post.blog,
    post: {
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt ?? '',
      cover: post.cover ?? null,
      published_at: post.published_at,
      modified_at: post.modified_at,
      reading_minutes: post.reading_minutes,
      category: post.category ?? null,
      tags: post.tags ?? [],
      related_posts: post.related_posts ?? [],
      previous: post.previous ?? null,
      next: post.next ?? null,
    },
    byline: input.byline,
    author: blogPostAuthor(post, lp, input.requestLocale),
    breadcrumb: [...archiveCrumbs(lp, { ...input.labels, allPosts: '' }, ancestors), { name: post.title }],
    segments,
    toc,
    products: input.products,
    // Every picked kind (product and custom_product), as the M184 route passed them.
    relatedProductIds: (post.products ?? []).map((p) => p.id.toLowerCase()),
    currency: input.currency,
    share: input.share,
    sidebar: input.sidebar,
    storeProgressBar: input.storeProgressBar,
    ...(input.sample ? { sample: true } : null),
  };
}

// ── Heading ids + table of contents ───────────────────────────────────────

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (whole, name: string) => {
    const lower = name.toLowerCase();
    if (lower in ENTITY) return ENTITY[lower]!;
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : '';
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : '';
    }
    return whole;
  });
}

/** Visible text of an HTML fragment, whitespace collapsed. */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Anchor slug of a heading text: Unicode letters / marks / digits kept, other runs -> '-', max 60 chars. */
export function headingSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const cut = Array.from(slug).slice(0, 60).join('').replace(/-+$/g, '');
  return cut || 'section';
}

const HEADING_RE = /<(h[23])(\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi;
const ID_ATTR_RE = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/**
 * Gives every h2 / h3 of the body an id (`h-<slug>`, duplicates `-2`, `-3`
 * across the whole body; an existing id is kept and used, a repeated one
 * is replaced by a generated id) and returns the
 * table of contents. Deterministic: same output on server and client.
 */
export function addHeadingIds(segments: readonly BlogBodySegment[]): { segments: BlogBodySegment[]; toc: BlogTocItem[] } {
  const used = new Set<string>();
  // Existing ids first, so a generated id never collides with an owner id.
  for (const seg of segments) {
    if (seg.kind !== 'html') continue;
    for (const m of seg.html.matchAll(HEADING_RE)) {
      const idm = ID_ATTR_RE.exec(m[2] ?? '');
      const id = idm ? (idm[1] ?? idm[2] ?? idm[3] ?? '') : '';
      if (id) used.add(id);
    }
  }
  const toc: BlogTocItem[] = [];
  const seenOwner = new Set<string>();
  const out = segments.map((seg): BlogBodySegment => {
    if (seg.kind !== 'html') return seg;
    const html = seg.html.replace(HEADING_RE, (whole, tag: string, attrs: string | undefined, inner: string) => {
      const level = tag.toLowerCase() === 'h2' ? 2 : 3;
      const text = textOf(inner);
      const idm = ID_ATTR_RE.exec(attrs ?? '');
      const existing = idm ? (idm[1] ?? idm[2] ?? idm[3] ?? '') : '';
      if (existing) {
        // First use of an owner id: kept as is. A repeated owner id gets a
        // fresh generated id, so every TOC entry points at its own heading.
        if (!seenOwner.has(existing)) {
          seenOwner.add(existing);
          if (text) toc.push({ id: existing, text, level });
          return whole;
        }
      }
      const base = `h-${headingSlug(text)}`;
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      if (text) toc.push({ id, text, level });
      const rest = existing ? (attrs ?? '').replace(ID_ATTR_RE, '') : (attrs ?? '');
      return `<${tag} id="${id}"${rest}>${inner}</${tag}>`;
    });
    return { kind: 'html', html };
  });
  return { segments: out, toc };
}

// ── Sections of a published blog template ─────────────────────────────────

function isVisible(section: SectionInstance, byId: Map<string, SectionInstance>): boolean {
  let node: SectionInstance | undefined = section;
  const seen = new Set<string>();
  while (node) {
    if (node.is_hidden) return false;
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    const parent: string | null | undefined = node.parent_id;
    if (!parent) return true;
    node = byId.get(parent);
    if (!node) return false;
  }
  return true;
}

/**
 * The sections a blog template renders, or null for the built-in page (no
 * section, or no visible magic section). A second visible magic section is
 * dropped (one h1); every other section gets `heading_level: 'h2'` when it
 * stores none, then the h1 demotion. With `firstPageOnly` (page 2+ and
 * search) and the magic's `extra_sections: 'first_page'` only the magic
 * section is kept.
 */
export function blogTemplateSections(
  snapshotSections: readonly SectionInstance[] | null | undefined,
  magicKey: string,
  opts?: { firstPageOnly?: boolean },
): SectionInstance[] | null {
  if (!Array.isArray(snapshotSections) || snapshotSections.length === 0) return null;
  const byId = new Map(snapshotSections.map((s) => [s.id, s]));
  const magics = snapshotSections
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.section_key === magicKey && isVisible(s, byId))
    .sort((a, b) => (a.s.sort_order ?? 0) - (b.s.sort_order ?? 0) || a.i - b.i);
  const first = magics[0]?.s;
  if (!first) return null;
  if (opts?.firstPageOnly && first.settings?.extra_sections !== 'all_pages') {
    return [{ ...first, parent_id: null }];
  }
  const dropped = new Set(magics.slice(1).map(({ s }) => s.id));
  const out: SectionInstance[] = [];
  for (const s of snapshotSections) {
    if (dropped.has(s.id)) continue;
    if (s === first) {
      out.push(s);
      continue;
    }
    const settings = s.settings && typeof s.settings === 'object' ? s.settings : {};
    const withLevel = 'heading_level' in settings ? s : { ...s, settings: { ...settings, heading_level: 'h2' } };
    out.push(demoteContentHeadings(withLevel));
  }
  return out;
}

// ── Products ──────────────────────────────────────────────────────────────

/** A storefront product row as a blog product card (preload and preview share it). */
export function toBlogCardProduct(
  row: unknown,
  id: string,
  slug: string,
  locale: string,
  fallbackLocale: string,
  currency?: string,
): BlogCardProduct | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as PickedSourceRow & { id?: unknown; tax_rate_bp?: unknown; currency?: unknown };
  const picked = toPickedProduct(r, slug, locale, fallbackLocale, currency ?? (typeof r.currency === 'string' ? r.currency : undefined));
  if (!picked) return null;
  const tax = typeof r.tax_rate_bp === 'number' && Number.isFinite(r.tax_rate_bp) ? r.tax_rate_bp : null;
  return { ...picked, id: typeof r.id === 'string' && r.id ? r.id : id, taxRateBp: tax };
}

/** Slug of a raw product row in a locale (translation slug, else `slug`). */
function rowSlug(row: unknown, locale: string, fallbackLocale: string): string | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as { slug?: unknown; translations?: Array<{ locale?: string; slug?: string | null }> | null };
  const trs = Array.isArray(r.translations) ? r.translations : [];
  const tr = trs.find((t) => t?.locale === locale && t.slug) || trs.find((t) => t?.locale === fallbackLocale && t.slug) || trs.find((t) => t?.slug);
  if (tr?.slug) return tr.slug;
  return typeof r.slug === 'string' && r.slug ? r.slug : null;
}

// ── Builder preview ───────────────────────────────────────────────────────

export interface BlogPreviewOptions {
  locale: string;
  primaryLocale: string;
  currency?: string;
  labels: BlogContextLabels;
  /** Store brand name: the byline of a post without an author (as on the live page). */
  storeName?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isBlogMeta(v: unknown): v is BlogMeta {
  return isObject(v) && Array.isArray(v.sidebar_widgets);
}

const EMPTY_BLOG: BlogMeta = {
  title: null,
  description: null,
  show_author: true,
  show_reading_time: true,
  show_share: true,
  posts_per_page: 10,
  sidebar_widgets: [],
};

function listingModeOf(type: BlogTemplateType): BlogListingMode {
  return type === 'BLOG_CATEGORY_TEMPLATE'
    ? 'category'
    : type === 'BLOG_TAG_TEMPLATE'
      ? 'tag'
      : type === 'BLOG_AUTHOR_TEMPLATE'
        ? 'author'
        : 'index';
}

/**
 * The dashboard's raw sample (3.6) as a template context (`sample: true`,
 * lp '', share null, no link rewriting). Undefined for a malformed sample
 * or a sample of the wrong kind. Pure; the caller memoises it.
 */
export function blogPreviewContext(type: BlogTemplateType, sample: unknown, opts: BlogPreviewOptions): BlogTemplateContext | undefined {
  if (!isObject(sample)) return undefined;
  const s = sample as BlogPreviewSample;
  const isPost = type === 'BLOG_POST_TEMPLATE';
  if (s.kind === 'empty') {
    if (isPost) return undefined;
    const pager = buildListingPager({ path: BLOG_PATH, query: '' }, 1, 1, 1);
    return blogListingContext({
      mode: listingModeOf(type),
      locale: opts.locale,
      lp: '',
      list: { blog: EMPTY_BLOG, sticky: [], items: [], total: 0, category: null, tag: null },
      categories: [],
      page: 1,
      pager,
      search: '',
      sidebar: null,
      labels: opts.labels,
      sample: true,
    });
  }
  if (s.kind === 'listing') {
    if (isPost) return undefined;
    const list = s.list as unknown;
    if (!isObject(list) || !Array.isArray(list.items) || !isBlogMeta(list.blog)) return undefined;
    const l = list as unknown as PublicPostList;
    const mode: BlogListingMode =
      s.mode === 'category' && l.category
        ? 'category'
        : s.mode === 'tag' && l.tag
          ? 'tag'
          : s.mode === 'author' && l.author?.slug
            ? 'author'
            : 'index';
    const path =
      mode === 'category'
        ? blogCategoryPath(l.category!.slug)
        : mode === 'tag'
          ? blogTagPath(l.tag!.slug)
          : mode === 'author'
            ? blogAuthorPath(l.author!.slug)
            : BLOG_PATH;
    const pager = buildListingPager({ path: blogHref('', path), query: '' }, 1, 1, Math.max(1, Number(l.total_pages) || 1));
    return blogListingContext({
      mode,
      locale: typeof l.locale === 'string' ? l.locale : opts.locale,
      lp: '',
      list: {
        blog: l.blog,
        sticky: Array.isArray(l.sticky) ? l.sticky : [],
        items: l.items,
        total: Number(l.total) || 0,
        category: l.category ?? null,
        tag: l.tag ?? null,
        author: isObject(l.author) ? l.author : null,
      },
      categories: Array.isArray(s.categories) ? s.categories : [],
      page: 1,
      pager,
      search: '',
      sidebar: isObject(s.sidebar) ? (s.sidebar as BlogSidebarData) : null,
      labels: { ...opts.labels, blogTitle: l.blog.title || opts.labels.blogTitle },
      sample: true,
    });
  }
  if (s.kind === 'post') {
    if (!isPost) return undefined;
    const post = s.post as unknown;
    if (!isObject(post) || typeof post.title !== 'string' || typeof post.slug !== 'string' || !isBlogMeta(post.blog)) return undefined;
    const p = post as unknown as PublicPost;
    const locale = typeof p.locale === 'string' ? p.locale : opts.locale;
    const raw = splitBlogBody(p.body_html);
    const related = (Array.isArray(p.products) ? p.products : []).filter((x) => x && x.id).map((x) => String(x.id).toLowerCase());
    const cardIds = blogCardProductIds(related, blogEmbedIds(raw));
    const products: Record<string, BlogCardProduct> = {};
    if (isObject(s.products)) {
      for (const [key, row] of Object.entries(s.products)) {
        const id = key.toLowerCase();
        if (!cardIds.includes(id)) continue;
        const slug = rowSlug(row, locale, opts.primaryLocale);
        if (!slug) continue;
        const card = toBlogCardProduct(row, id, slug, locale, opts.primaryLocale, opts.currency);
        if (card) products[id] = card;
      }
    }
    return blogPostContext({
      post: {
        ...p,
        tags: Array.isArray(p.tags) ? p.tags : [],
        category_ancestors: Array.isArray(p.category_ancestors) ? p.category_ancestors : [],
        related_posts: Array.isArray(p.related_posts) ? p.related_posts : [],
        products: Array.isArray(p.products) ? p.products : [],
      },
      lp: '',
      // Same rule as the live route: the author entity, the typed name, else the store's brand name.
      byline:
        (isObject(p.author) && typeof p.author.name === 'string' && p.author.slug && p.author.name.trim()) ||
        (typeof p.author_name === 'string' && p.author_name.trim()) ||
        (opts.storeName ?? '').trim(),
      segments: withCardSlots(raw, new Set(cardIds)),
      products,
      currency: opts.currency || 'EUR',
      share: null,
      sidebar: isObject(s.sidebar) ? (s.sidebar as BlogSidebarData) : null,
      storeProgressBar: false,
      labels: { home: opts.labels.home, blogTitle: p.blog.title || opts.labels.blogTitle },
      sample: true,
    });
  }
  return undefined;
}

// ── Props of the magic sections ───────────────────────────────────────────

export interface BlogMagicBase {
  locale: string;
  primaryLocale: string;
  pathPrefix?: string;
  storeSlug: string;
  currency?: string;
}

/**
 * Props of the magic section in the fallback branch: the same values
 * `SectionRenderer` passes in the template branch (pathPrefix only when
 * defined, `builderPreview: false`).
 */
export function blogMagicProps(ctx: BlogTemplateContext, settings: Record<string, unknown>, base: BlogMagicBase): SectionRenderProps {
  const { pathPrefix, ...rest } = base;
  return {
    blog: ctx,
    settings,
    content: {},
    ...rest,
    ...(pathPrefix !== undefined ? { pathPrefix } : null),
    builderPreview: false,
  };
}
