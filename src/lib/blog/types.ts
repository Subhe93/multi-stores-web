// Public blog contract (plans/blog/BLOG-DESIGN.md 9.3, M184): the answers of
// `GET /storefront/:slug/blog/...`. Types only; shared by the server routes,
// the components and the tests.

export type BlogWidget = 'search' | 'recent' | 'categories' | 'tags';

export const BLOG_WIDGETS: readonly BlogWidget[] = ['search', 'recent', 'categories', 'tags'];

/** Blog settings in the served locale. */
export interface BlogMeta {
  title: string | null;
  description: string | null;
  show_author: boolean;
  show_reading_time: boolean;
  show_share: boolean;
  posts_per_page: number;
  /** Ordered; [] = no sidebar. */
  sidebar_widgets: BlogWidget[];
}

export interface TermRef {
  slug: string;
  name: string;
}

/** M186: social / profile link keys of an author, in display order. */
export type BlogAuthorLinkKey = 'website' | 'instagram' | 'linkedin' | 'x' | 'facebook' | 'tiktok' | 'youtube';

export const BLOG_AUTHOR_LINK_KEYS: readonly BlogAuthorLinkKey[] = ['website', 'instagram', 'linkedin', 'x', 'facebook', 'tiktok', 'youtube'];

/** M186: author line of a card: entity (slug set) or an M184 typed name (slug null). */
export interface PublicAuthorRef {
  slug: string | null;
  name: string;
}

/** M186: an uploaded image with its known dimensions (`url` = '/uploads/...'). */
export interface PublicImage {
  url: string;
  width: number | null;
  height: number | null;
}

/** M186: a blog author in the served locale. */
export interface PublicAuthor {
  id: string;
  slug: string;
  /** Translation name of the served locale, else the base name. */
  name: string;
  avatar: PublicImage | null;
  /** Served locale only (no cross-locale fallback). */
  job_title: string | null;
  bio: string | null;
  links: { kind: BlogAuthorLinkKey; url: string }[];
  /** Public posts in the served locale. */
  post_count: number;
  /** Served locales with >= 1 public post (hreflang); slug identical in all. */
  translations: { locale: string; slug: string }[];
  created_at: string;
  updated_at: string;
}

export interface PublicPostCard {
  id: string;
  locale: string;
  slug: string;
  title: string;
  /** Owner excerpt, else the auto excerpt; '' when both are empty (D22). */
  excerpt: string;
  cover: { url: string; alt: string | null } | null;
  published_at: string;
  /** max(updated_at, published_at). */
  modified_at: string;
  reading_minutes: number;
  is_featured: boolean;
  /** Leaf category in the served locale. */
  category: TermRef | null;
  /** M186: author entity / typed name; null = the store. Optional for an older API. */
  author?: PublicAuthorRef | null;
}

/** Category or tag archive head. */
export interface PublicTerm {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** Always null for tags. */
  meta_title: string | null;
  meta_desc: string | null;
  /** Locales with a translation AND public posts. */
  translations: { locale: string; slug: string }[];
  /** Categories only, root first; [] for tags. */
  ancestors: TermRef[];
}

export interface PublicPostList {
  blog: BlogMeta;
  locale: string;
  fallback_locale: string;
  /** Served locales with >= 1 public post. */
  index_locales: string[];
  /** Only with `sticky=1` on page 1, else []. */
  sticky: PublicPostCard[];
  items: PublicPostCard[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  category: PublicTerm | null;
  tag: PublicTerm | null;
  search: { q: string } | null;
  /** M186: set only with the `author` filter; optional for an older API. */
  author?: PublicAuthor | null;
}

export interface PostNavLink {
  slug: string;
  title: string;
  /** M185: cover thumbnail; optional so an older API answer still renders. */
  cover?: { url: string; alt: string | null } | null;
  /** M185: ISO publication date; optional for the same reason. */
  published_at?: string;
}

export interface PublicPost extends Omit<PublicPostCard, 'cover' | 'author'> {
  /** M186: dimensions from the upload row when known (optional for an older API). */
  cover: { url: string; alt: string | null; width?: number | null; height?: number | null } | null;
  /** M186: the author entity in the served locale (null = typed name or the store); optional for an older API. */
  author?: PublicAuthor | null;
  blog: BlogMeta;
  /** True only for the owner / an admin on a non-public post. */
  preview: boolean;
  /** `locale` != `requested_locale`: the served locale has no public translation (D5). */
  requested_locale: string;
  author_name: string | null;
  first_image_url: string | null;
  body_html: string;
  meta_title: string | null;
  meta_desc: string | null;
  /** Root first, translated ancestors only (D19). */
  category_ancestors: TermRef[];
  tags: TermRef[];
  /** Public translations in the served locales only. */
  translations: { locale: string; slug: string; title: string }[];
  products: { kind: 'product' | 'custom_product'; id: string }[];
  related_posts: PublicPostCard[];
  previous: PostNavLink | null;
  next: PostNavLink | null;
}

export interface PublicCategory {
  id: string;
  slug: string;
  name: string;
  parent_id: string | null;
  depth: number;
  post_count: number;
  translations: { locale: string; slug: string }[];
}

export interface BlogSidebarCategory {
  id: string;
  slug: string;
  name: string;
  parent_id: string | null;
  depth: number;
  /** Null when the owner switched the counts off. */
  post_count: number | null;
}

export interface BlogSidebarData {
  widgets: BlogWidget[];
  recent: PostNavLink[] | null;
  categories: BlogSidebarCategory[] | null;
  tags: { slug: string; name: string; post_count: number }[] | null;
}

export interface BlogSitemap {
  index_locales: string[];
  index_lastmod: string | null;
  posts: { id: string; lastmod: string; slugs: Record<string, string> }[];
  categories: { id: string; lastmod: string | null; slugs: Record<string, string> }[];
  tags: { id: string; lastmod: string | null; slugs: Record<string, string> }[];
  /** M186: optional for an older API. */
  authors?: { id: string; lastmod: string | null; slugs: Record<string, string> }[];
}

/** Query of `GET /storefront/:slug/blog/posts` (at most one of category / tag / author / s). */
export interface BlogPostsParams {
  locale: string;
  page?: number;
  limit?: number;
  category?: string;
  tag?: string;
  /** M186: author slug. */
  author?: string;
  s?: string;
  featured?: boolean;
  sticky?: boolean;
  exclude?: string;
}
