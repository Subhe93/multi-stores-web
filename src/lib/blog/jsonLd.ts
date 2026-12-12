// Structured data of the blog pages (M184, plans/blog/BLOG-DESIGN.md 6.5).
// Serialised only through `ldJsonSafe`. No Product entities on blog pages
// (D9): product data stays on product pages.
//
// Pure module: no `next/*` imports.

import { buildBreadcrumb } from '../jsonld';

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

export function buildBlogPostingLd(input: {
  canonical: string;
  headline: string;
  description?: string | null;
  image?: string | null;
  datePublished: string;
  dateModified?: string | null;
  /** Owner-typed author; empty = the store Organization (D16). */
  authorName?: string | null;
  /** `@id` of the store Organization node. */
  organizationId: string;
  storeUrl: string;
  storeName: string;
  inLanguage: string;
  section?: string | null;
  keywords?: readonly string[];
}) {
  const author = input.authorName?.trim()
    ? { '@type': 'Person', name: input.authorName.trim() }
    : { '@type': 'Organization', '@id': input.organizationId, name: input.storeName, url: input.storeUrl };
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${input.canonical}#article`,
    headline: clipHeadline(input.headline),
    ...(input.description ? { description: input.description } : {}),
    ...(input.image ? { image: [input.image] } : {}),
    datePublished: input.datePublished,
    dateModified: modifiedNotBefore(input.datePublished, input.dateModified),
    author,
    publisher: { '@type': 'Organization', '@id': input.organizationId, name: input.storeName, url: input.storeUrl },
    mainEntityOfPage: { '@type': 'WebPage', '@id': input.canonical },
    url: input.canonical,
    inLanguage: input.inLanguage,
    ...(input.section ? { articleSection: input.section } : {}),
    ...(input.keywords && input.keywords.length ? { keywords: input.keywords.join(', ') } : {}),
  };
}

/** Index page: the Blog with its first-page posts. */
export function buildBlogLd(input: {
  name: string;
  url: string;
  description?: string | null;
  inLanguage: string;
  posts: readonly { headline: string; url: string; datePublished: string }[];
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': `${input.url}#blog`,
    name: input.name,
    url: input.url,
    ...(input.description ? { description: input.description } : {}),
    inLanguage: input.inLanguage,
    ...(input.posts.length
      ? {
          blogPost: input.posts.map((p) => ({
            '@type': 'BlogPosting',
            headline: clipHeadline(p.headline),
            url: p.url,
            datePublished: p.datePublished,
          })),
        }
      : {}),
  };
}

/** Category / tag archive. */
export function buildBlogArchiveLd(input: { name: string; url: string; description?: string | null; inLanguage: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': input.url,
    name: input.name,
    url: input.url,
    ...(input.description ? { description: input.description } : {}),
    inLanguage: input.inLanguage,
  };
}

/** BreadcrumbList of a blog page (Home, Blog, ...). */
export function buildBlogBreadcrumbLd(items: readonly Crumb[]) {
  return buildBreadcrumb(items.map((c) => ({ name: c.name, url: c.url })));
}
