// Structured data of the blog pages (M184 BLOG-DESIGN.md 6.5, completed in
// M186 plans/blog/M186-BLOG-AUTHORS-SCHEMA-DESIGN.md 6.5): ONE
// `<script type="application/ld+json">` per blog page holding a `@graph`.
// Nodes cross-reference each other by stable `@id`s built by `blogLdIds`
// (never from the canonical); author / publisher / isPartOf objects are
// written inline with their `@id` plus the properties Google needs. The
// layout's Organization node (`<origin>/#organization`) is referenced, never
// re-emitted. Empty properties are omitted, never `null` / `""`.
//
// Serialised only through `ldJsonSafe`. No Product entities on blog pages
// (M184 D9): product data stays on product pages.
//
// Pure module: no `next/*` imports.

import { blogAuthorPath, blogPostPath, BLOG_PATH } from './paths';
import type { PublicAuthor, PublicAuthorRef, PublicPostCard } from './types';

export type LdNode = Record<string, unknown>;

export interface Crumb {
  name: string;
  url: string;
}

/** Headline of a BlogPosting: Google reads at most 110 characters. */
export function clipHeadline(title: string, max = 110): string {
  const t = title.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** `dateModified`: never before `datePublished`. */
export function modifiedNotBefore(published: string, modified: string | null | undefined): string {
  if (!modified) return published;
  const p = Date.parse(published);
  const m = Date.parse(modified);
  if (Number.isNaN(m) || (!Number.isNaN(p) && m < p)) return published;
  return modified;
}

// ── Emission rule (D7) ────────────────────────────────────────────────────

/**
 * M186 D7: JSON-LD on public blog content of a LIVE store, also on noindex
 * hosts. Never on previews (draft post, preview token, market preview,
 * review locale, owner preview), on a fallback-locale render or on search
 * results.
 */
export function blogLdAllowed(o: { storeLive: boolean; previewing: boolean; fallbackRender?: boolean; search?: boolean }): boolean {
  return o.storeLive && !o.previewing && !o.fallbackRender && !o.search;
}

// ── Ids ───────────────────────────────────────────────────────────────────

export interface BlogLdIds {
  /** `<abs('/blog')>#blog` (served locale). */
  blog: string;
  /** `<absPrimary('/blog/author/<slug>')>#person`: one id per person in every locale. */
  person: (slug: string) => string;
  /** Absolute URL of an author archive in the served locale (`Person.url`). */
  authorUrl: (slug: string) => string;
  /** `<abs(postPath)>#article`. */
  article: (postSlug: string) => string;
  /** Absolute URL of a post in the served locale. */
  postUrl: (postSlug: string) => string;
  /** Page node id: `<abs(path)>` plus `?page=N` when N > 1. */
  page: (path: string, page?: number) => string;
  itemList: (pageId: string) => string;
  breadcrumb: (pageId: string) => string;
}

/**
 * Every `@id` of the blog graphs. `abs` builds the served locale's absolute
 * URL of a store path; `absPrimary` the same URL in the primary locale (no
 * locale prefix, same origin and market prefix).
 */
export function blogLdIds(o: { abs: (path: string) => string; absPrimary: (path: string) => string }): BlogLdIds {
  return {
    blog: `${o.abs(BLOG_PATH)}#blog`,
    person: (slug) => `${o.absPrimary(blogAuthorPath(slug))}#person`,
    authorUrl: (slug) => o.abs(blogAuthorPath(slug)),
    article: (slug) => `${o.abs(blogPostPath(slug))}#article`,
    postUrl: (slug) => o.abs(blogPostPath(slug)),
    page: (path, page = 1) => `${o.abs(path)}${page > 1 ? `?page=${page}` : ''}`,
    itemList: (pageId) => `${pageId}#itemlist`,
    breadcrumb: (pageId) => `${pageId}#breadcrumb`,
  };
}

// ── Small node builders ───────────────────────────────────────────────────

export function blogLdGraph(nodes: object[]): { '@context': 'https://schema.org'; '@graph': object[] } {
  return { '@context': 'https://schema.org', '@graph': nodes };
}

export interface LdImageInput {
  /** Absolute URL. */
  url: string;
  width?: number | null;
  height?: number | null;
}

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** ImageObject when both dimensions are known, else the plain URL. */
export function ldImage(img: LdImageInput): LdNode | string {
  if (positive(img.width) && positive(img.height)) {
    return { '@type': 'ImageObject', url: img.url, width: Math.round(img.width), height: Math.round(img.height) };
  }
  return img.url;
}

export interface LdOrg {
  /** `organizationId(origin)`. */
  id: string;
  name: string;
  /** Store origin (same `url` as the layout node). */
  origin: string;
  /** Absolute logo URL; omitted when the store has none. */
  logoUrl?: string | null;
}

/** Publisher Organization (inline, with the layout node's `@id`). */
export function publisherLd(org: LdOrg): LdNode {
  return {
    '@type': 'Organization',
    '@id': org.id,
    name: org.name,
    url: org.origin,
    ...(org.logoUrl ? { logo: { '@type': 'ImageObject', url: org.logoUrl } } : null),
  };
}

export function blogRefLd(o: { blogId: string; name: string; url: string }): LdNode {
  return { '@type': 'Blog', '@id': o.blogId, name: o.name, url: o.url };
}

/** Author of a post for JSON-LD: an entity, an M184 typed name, or null (= the store). */
export type LdAuthor =
  | {
      kind: 'person';
      slug: string;
      name: string;
      /** Absolute avatar. */
      image?: LdImageInput | null;
      jobTitle?: string | null;
      bio?: string | null;
      sameAs?: readonly string[];
      postCount?: number;
      /** False when the author page does not exist in the served locale: no `url` then. */
      linked?: boolean;
    }
  | { kind: 'typed'; name: string }
  | null;

/**
 * Person node of an author entity. `full` (the author page) adds the bio
 * and the post count; a post page gets name, url, image, jobTitle, sameAs.
 */
export function personLd(a: Extract<LdAuthor, { kind: 'person' }>, ids: BlogLdIds, opts: { full: boolean }): LdNode {
  const sameAs = (a.sameAs ?? []).filter(Boolean);
  return {
    '@type': 'Person',
    '@id': ids.person(a.slug),
    name: a.name,
    ...(a.linked === false ? null : { url: ids.authorUrl(a.slug) }),
    ...(a.image?.url ? { image: ldImage(a.image) } : null),
    ...(a.jobTitle?.trim() ? { jobTitle: a.jobTitle.trim() } : null),
    ...(opts.full && a.bio?.trim() ? { description: a.bio.trim() } : null),
    ...(sameAs.length ? { sameAs } : null),
    ...(opts.full && typeof a.postCount === 'number'
      ? {
          agentInteractionStatistic: {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/WriteAction',
            userInteractionCount: a.postCount,
          },
        }
      : null),
  };
}

/** `author` of a BlogPosting: the Person, a typed Person {name}, else the store Organization. */
export function authorLd(author: LdAuthor, ids: BlogLdIds, org: LdOrg, opts: { nested: boolean }): LdNode {
  if (author?.kind === 'person') {
    return opts.nested
      ? { '@type': 'Person', '@id': ids.person(author.slug), name: author.name, url: ids.authorUrl(author.slug) }
      : personLd(author, ids, { full: false });
  }
  if (author?.kind === 'typed' && author.name.trim()) return { '@type': 'Person', name: author.name.trim() };
  return opts.nested
    ? { '@type': 'Organization', '@id': org.id, name: org.name }
    : { '@type': 'Organization', '@id': org.id, name: org.name, url: org.origin };
}

export function breadcrumbLd(id: string, items: readonly Crumb[]): LdNode {
  return {
    '@type': 'BreadcrumbList',
    '@id': id,
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  };
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Whitespace tokens of the tag-stripped, entity-decoded body (the API reading-time rule). */
export function blogWordCount(html: string | null | undefined): number {
  const text = (html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
      const lower = code.toLowerCase();
      if (lower.startsWith('#')) {
        const cp = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      return ENTITIES[lower] ?? m;
    });
  return text.split(/\s+/).filter(Boolean).length;
}

// ── Nested posts (Blog.blogPost, ProfilePage.hasPart) ─────────────────────

/** The card slice a nested BlogPosting needs. */
export interface LdCard {
  slug: string;
  title: string;
  published_at: string;
  modified_at?: string | null;
  /** Absolute cover URL. */
  image?: string | null;
  author: LdAuthor;
}

function nestedPost(card: LdCard, ids: BlogLdIds, org: LdOrg): LdNode {
  return {
    '@type': 'BlogPosting',
    '@id': ids.article(card.slug),
    url: ids.postUrl(card.slug),
    headline: clipHeadline(card.title),
    datePublished: card.published_at,
    ...(card.modified_at ? { dateModified: modifiedNotBefore(card.published_at, card.modified_at) } : null),
    author: authorLd(card.author, ids, org, { nested: true }),
    ...(card.image ? { image: card.image } : null),
  };
}

// ── Page graphs ───────────────────────────────────────────────────────────

interface GraphBase {
  ids: BlogLdIds;
  org: LdOrg;
  inLanguage: string;
  /** Blog title in the served locale. */
  blogName: string;
  /** Absolute URL of the blog index (page 1) in the served locale. */
  blogUrl: string;
}

/** Post page: BlogPosting + BreadcrumbList. */
export function buildBlogPostGraph(
  input: GraphBase & {
    postSlug: string;
    /** Canonical URL of the post (`url`). */
    canonical: string;
    headline: string;
    description?: string | null;
    /** Cover (with dims when known), else the first body image, else the store fallback. */
    image?: LdImageInput | null;
    datePublished: string;
    dateModified?: string | null;
    author: LdAuthor;
    section?: string | null;
    keywords?: readonly string[];
    bodyHtml?: string | null;
    /** Home, Blog, ancestors, category, post (absolute URLs). */
    crumbs: readonly Crumb[];
  },
) {
  const { ids } = input;
  const pageId = ids.postUrl(input.postSlug);
  const breadcrumbId = ids.breadcrumb(pageId);
  const words = blogWordCount(input.bodyHtml);
  const keywords = (input.keywords ?? []).map((k) => k.trim()).filter(Boolean);
  const posting: LdNode = {
    '@type': 'BlogPosting',
    '@id': ids.article(input.postSlug),
    url: input.canonical,
    mainEntityOfPage: { '@type': 'WebPage', '@id': pageId, breadcrumb: { '@id': breadcrumbId } },
    headline: clipHeadline(input.headline),
    ...(input.description?.trim() ? { description: input.description.trim() } : null),
    ...(input.image?.url ? { image: [ldImage(input.image)], thumbnailUrl: input.image.url } : null),
    datePublished: input.datePublished,
    dateModified: modifiedNotBefore(input.datePublished, input.dateModified),
    inLanguage: input.inLanguage,
    author: authorLd(input.author, ids, input.org, { nested: false }),
    publisher: publisherLd(input.org),
    isPartOf: blogRefLd({ blogId: ids.blog, name: input.blogName, url: input.blogUrl }),
    ...(input.section?.trim() ? { articleSection: input.section.trim() } : null),
    ...(keywords.length ? { keywords: keywords.join(', ') } : null),
    ...(words > 0 ? { wordCount: words } : null),
  };
  return blogLdGraph([posting, breadcrumbLd(breadcrumbId, input.crumbs)]);
}

/** Blog index: Blog (with the posts of the page) + BreadcrumbList. */
export function buildBlogIndexGraph(
  input: GraphBase & {
    page: number;
    description?: string | null;
    /** Sticky + items of the page; [] on an empty blog (no `blogPost`). */
    posts: readonly LdCard[];
    crumbs: readonly Crumb[];
  },
) {
  const { ids } = input;
  const breadcrumbId = ids.breadcrumb(ids.page(BLOG_PATH, input.page));
  const blog: LdNode = {
    '@type': 'Blog',
    '@id': ids.blog,
    url: input.blogUrl,
    name: input.blogName,
    ...(input.description?.trim() ? { description: input.description.trim() } : null),
    inLanguage: input.inLanguage,
    publisher: publisherLd(input.org),
    breadcrumb: { '@id': breadcrumbId },
    ...(input.posts.length ? { blogPost: input.posts.map((p) => nestedPost(p, ids, input.org)) } : null),
  };
  return blogLdGraph([blog, breadcrumbLd(breadcrumbId, input.crumbs)]);
}

/** Category / tag archive: CollectionPage + ItemList + BreadcrumbList. */
export function buildBlogArchiveGraph(
  input: GraphBase & {
    /** Store path of the archive (`/blog/tag/x`). */
    path: string;
    page: number;
    /** Page canonical (`?page=N` from page 2). */
    url: string;
    name: string;
    /** Page 1 only. */
    description?: string | null;
    /** Posts of the page in order. */
    posts: readonly { slug: string }[];
    /** Posts per page (positions continue across pages). */
    limit: number;
    crumbs: readonly Crumb[];
  },
) {
  const { ids } = input;
  const pageId = ids.page(input.path, input.page);
  const breadcrumbId = ids.breadcrumb(pageId);
  const listId = ids.itemList(pageId);
  const hasItems = input.posts.length > 0;
  const collection: LdNode = {
    '@type': 'CollectionPage',
    '@id': pageId,
    url: input.url,
    name: input.name,
    ...(input.page === 1 && input.description?.trim() ? { description: input.description.trim() } : null),
    inLanguage: input.inLanguage,
    isPartOf: blogRefLd({ blogId: ids.blog, name: input.blogName, url: input.blogUrl }),
    breadcrumb: { '@id': breadcrumbId },
    ...(hasItems ? { mainEntity: { '@id': listId } } : null),
  };
  const offset = (Math.max(1, input.page) - 1) * Math.max(0, input.limit);
  const nodes: LdNode[] = [collection];
  if (hasItems) {
    nodes.push({
      '@type': 'ItemList',
      '@id': listId,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      numberOfItems: input.posts.length,
      itemListElement: input.posts.map((p, i) => ({ '@type': 'ListItem', position: offset + i + 1, url: ids.postUrl(p.slug) })),
    });
  }
  nodes.push(breadcrumbLd(breadcrumbId, input.crumbs));
  return blogLdGraph(nodes);
}

/** Author archive: ProfilePage (mainEntity Person, hasPart posts) + BreadcrumbList. */
export function buildBlogAuthorGraph(
  input: GraphBase & {
    page: number;
    /** Page canonical (`?page=N` from page 2). */
    url: string;
    /** Document title head (`authorTitle`). */
    name: string;
    author: Extract<LdAuthor, { kind: 'person' }>;
    dateCreated?: string | null;
    dateModified?: string | null;
    posts: readonly LdCard[];
    crumbs: readonly Crumb[];
  },
) {
  const { ids } = input;
  const pageId = ids.page(blogAuthorPath(input.author.slug), input.page);
  const breadcrumbId = ids.breadcrumb(pageId);
  const profile: LdNode = {
    '@type': 'ProfilePage',
    '@id': pageId,
    url: input.url,
    name: input.name,
    inLanguage: input.inLanguage,
    ...(input.dateCreated ? { dateCreated: input.dateCreated } : null),
    ...(input.dateModified ? { dateModified: input.dateModified } : null),
    isPartOf: blogRefLd({ blogId: ids.blog, name: input.blogName, url: input.blogUrl }),
    breadcrumb: { '@id': breadcrumbId },
    mainEntity: personLd(input.author, ids, { full: true }),
    ...(input.posts.length ? { hasPart: input.posts.map((p) => nestedPost(p, ids, input.org)) } : null),
  };
  return blogLdGraph([profile, breadcrumbLd(breadcrumbId, input.crumbs)]);
}

// ── API data -> graph inputs ──────────────────────────────────────────────

/** An author entity of the API as a JSON-LD author (avatar made absolute). */
export function ldAuthorOf(
  author: PublicAuthor | null | undefined,
  resolve: (url: string) => string,
): Extract<LdAuthor, { kind: 'person' }> | null {
  if (!author?.slug || !author.name) return null;
  return {
    kind: 'person',
    slug: author.slug,
    name: author.name,
    image: author.avatar?.url ? { url: resolve(author.avatar.url), width: author.avatar.width, height: author.avatar.height } : null,
    jobTitle: author.job_title,
    bio: author.bio,
    sameAs: (author.links ?? []).map((l) => l.url).filter(Boolean),
    postCount: author.post_count,
  };
}

/** The author line of a card: entity, typed name, or null (the store). */
export function ldCardAuthorOf(ref: PublicAuthorRef | null | undefined): LdAuthor {
  const name = ref?.name?.trim();
  if (!name) return null;
  return ref?.slug ? { kind: 'person', slug: ref.slug, name } : { kind: 'typed', name };
}

/** A post card as a nested BlogPosting input (cover made absolute). */
export function ldCardOf(card: PublicPostCard, resolve: (url: string) => string): LdCard {
  return {
    slug: card.slug,
    title: card.title,
    published_at: card.published_at,
    modified_at: card.modified_at ?? null,
    image: card.cover?.url ? resolve(card.cover.url) : null,
    author: ldCardAuthorOf(card.author),
  };
}
