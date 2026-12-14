// Blog entries of the store sitemap.xml (M184, plans/blog/BLOG-DESIGN.md
// 6.6): `/blog` per locale with public posts, every post, author (M186), category and tag
// with its own slug per locale, page 1 only. One <url> per URL root of a
// locale the entry exists in; alternates through `blogAlternates`, the same
// helper as the pages, so sitemap and page tags agree.
//
// Pure module: no `next/*` imports.

import { publicLocales } from '../storeLocales';
import type { ProductAlternatesStore } from '../productPaths';
import { blogAlternates, blogAuthorPath, blogCategoryPath, blogPathByLocale, blogPostPath, blogTagPath, BLOG_PATH } from './paths';
import type { BlogSitemap } from './types';

/** Google's limit of URLs per sitemap file. */
export const SITEMAP_URL_LIMIT = 50_000;

export interface SitemapRoot {
  locale: string;
  /** M156 path prefix of the root (undefined = derived from the locale). */
  pathPrefix?: string;
}

function xe(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function iso(d: string | null | undefined): string | null {
  if (!d) return null;
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export interface BlogSitemapGroups {
  index: string[];
  posts: string[];
  /** M186 (optional for callers built before it). */
  authors?: string[];
  categories: string[];
  tags: string[];
}

/** XML <url> entries of the blog, grouped so the caller can drop the least valuable ones first. */
export function blogSitemapEntries(opts: {
  storeSlug: string;
  /** Store-like slice: domain, language config (market locales on a market), market(s). */
  store: ProductAlternatesStore;
  /** URL roots of the sitemap (locales of the store / market, M156 paths). */
  roots: readonly SitemapRoot[];
  data: BlogSitemap;
}): BlogSitemapGroups {
  const advertised = new Set(publicLocales(opts.roots.map((r) => r.locale)));

  const entries = (pathByLocale: Record<string, string>, lastmod: string | null): string[] => {
    const locales = Object.keys(pathByLocale).filter((l) => advertised.has(l));
    if (locales.length === 0) return [];
    return opts.roots
      .filter((r) => locales.includes(r.locale))
      .map((root) => {
        const { canonical, languages } = blogAlternates({
          storeSlug: opts.storeSlug,
          store: opts.store,
          locale: root.locale,
          locales,
          pathByLocale,
          pathPrefix: root.pathPrefix,
        });
        const alternates = Object.entries(languages).map(
          ([code, href]) => `    <xhtml:link rel="alternate" hreflang="${xe(code)}" href="${xe(href)}" />`,
        );
        const mod = iso(lastmod);
        return ['  <url>', `    <loc>${xe(canonical)}</loc>`, ...(mod ? [`    <lastmod>${mod}</lastmod>`] : []), ...alternates, '  </url>'].join('\n');
      });
  };

  const indexPaths: Record<string, string> = {};
  for (const l of opts.data.index_locales ?? []) indexPaths[l] = BLOG_PATH;
  const fromSlugs = (slugs: Record<string, string>, build: (slug: string) => string) =>
    blogPathByLocale(
      Object.entries(slugs ?? {}).map(([locale, slug]) => ({ locale, slug })),
      build,
    );

  return {
    index: entries(indexPaths, opts.data.index_lastmod),
    posts: (opts.data.posts ?? []).flatMap((p) => entries(fromSlugs(p.slugs, blogPostPath), p.lastmod)),
    authors: (opts.data.authors ?? []).flatMap((a) => entries(fromSlugs(a.slugs, blogAuthorPath), a.lastmod)),
    categories: (opts.data.categories ?? []).flatMap((c) => entries(fromSlugs(c.slugs, blogCategoryPath), c.lastmod)),
    tags: (opts.data.tags ?? []).flatMap((t) => entries(fromSlugs(t.slugs, blogTagPath), t.lastmod)),
  };
}

/**
 * The blog entries that fit next to `existing` URLs under the 50 000 limit:
 * tags are dropped first, then categories, then authors, then posts. `dropped` > 0 means
 * the caller should log a warning (a sitemap index is P4).
 */
export function fitBlogEntries(groups: BlogSitemapGroups, existing: number): { entries: string[]; dropped: number } {
  let room = Math.max(0, SITEMAP_URL_LIMIT - existing);
  const out: string[] = [];
  let dropped = 0;
  for (const group of [groups.index, groups.posts, groups.authors ?? [], groups.categories, groups.tags]) {
    const take = group.slice(0, room);
    out.push(...take);
    room -= take.length;
    dropped += group.length - take.length;
  }
  return { entries: out, dropped };
}
