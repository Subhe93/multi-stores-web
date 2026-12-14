// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 3.1): the contexts the blog
// routes and the builder preview hand to the two blog template magic sections
// (`blog-listing`, `blog-article`), and the raw sample the dashboard posts to
// the preview. Types only.

import type { ListingPagerModel } from '@/lib/listingPageParam';
import type { BlogBodySegment } from './body';
import type { BlogMeta, BlogSidebarData, PostNavLink, PublicCategory, PublicPost, PublicPostCard, PublicPostList, TermRef } from './types';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';

export type BlogTemplateType = 'BLOG_INDEX_TEMPLATE' | 'BLOG_POST_TEMPLATE' | 'BLOG_CATEGORY_TEMPLATE' | 'BLOG_TAG_TEMPLATE' | 'BLOG_AUTHOR_TEMPLATE';
export type BlogListingMode = 'index' | 'search' | 'category' | 'tag' | 'author';

/** M186: profile link kinds of an author (display order of the API). */
export type BlogAuthorLinkKind = 'website' | 'instagram' | 'linkedin' | 'x' | 'facebook' | 'tiktok' | 'youtube';

/** M186 6.3: an author as the blog components render it. */
export interface BlogAuthorView {
  name: string;
  /** Localized author page link; null for an M184 typed name or when the author has no public post in the locale. */
  href: string | null;
  /** Stored path; rendered through resolveMediaUrl / the store image component. */
  avatar: { url: string; width: number | null; height: number | null } | null;
  jobTitle: string | null;
  bio: string | null;
  links: { kind: BlogAuthorLinkKind; url: string }[];
  postCount: number;
}

/** One visible breadcrumb item; the last one has no href. */
export interface BlogCrumbLink {
  name: string;
  href?: string;
}

export interface BlogChip {
  id: string;
  name: string;
  href: string;
  current?: boolean;
}

export interface BlogListingContext {
  kind: 'listing';
  mode: BlogListingMode;
  /** Content locale of the page (req.locale). */
  locale: string;
  /** Link prefix of the request ('' / '/ar' / '/de-at'). */
  lp: string;
  blog: BlogMeta;
  /** Category / tag / author archives; null on index and search (author: description = bio). */
  term: { id: string; slug: string; name: string; description: string | null } | null;
  /** Visible breadcrumb: archives = Home, Blog, ancestors..., term (no href); [] on index and search. */
  breadcrumb: BlogCrumbLink[];
  page: number;
  /** Index page 1 only (sticky posts, newest first); [] elsewhere. */
  sticky: PublicPostCard[];
  items: PublicPostCard[];
  total: number;
  pager: ListingPagerModel;
  /** Index page 1: "All posts" (current) + depth-1 categories; category archive page 1: direct children of the term; else []. */
  chips: BlogChip[];
  /** Normalised `s` (mode 'search'), else ''. */
  search: string;
  /** Null when no widget or the sidebar read failed. */
  sidebar: BlogSidebarData | null;
  /** M186: the author of an author archive (mode 'author' only), else null. */
  author: BlogAuthorView | null;
  /** True only in the builder preview (sample data). */
  sample?: boolean;
}

export interface BlogTocItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface BlogPostContext {
  kind: 'post';
  /** post.locale (served content locale). */
  locale: string;
  lp: string;
  blog: BlogMeta;
  post: {
    id: string;
    slug: string;
    title: string;
    excerpt: string;
    cover: { url: string; alt: string | null } | null;
    published_at: string;
    modified_at: string;
    reading_minutes: number;
    category: TermRef | null;
    tags: TermRef[];
    related_posts: PublicPostCard[];
    previous: PostNavLink | null;
    next: PostNavLink | null;
  };
  /** Author name, else the store brand name (D16 of M184). */
  byline: string;
  /** M186: author entity, or a typed name (href null); null = the store. */
  author: BlogAuthorView | null;
  /** Home, Blog, category ancestors, category, post title (no href). */
  breadcrumb: BlogCrumbLink[];
  /** Body split at product embeds, links resolved + localized, h2/h3 carry ids. */
  segments: BlogBodySegment[];
  toc: BlogTocItem[];
  /** Product cards keyed by lower-case id (related first, at most 12). */
  products: Record<string, BlogCardProduct>;
  /** Related product ids in owner order (lower-case). */
  relatedProductIds: string[];
  currency: string;
  /** Share target; null on noindex renders (preview, fallback locale, request noindex). */
  share: { url: string; title: string; image: string | null } | null;
  sidebar: BlogSidebarData | null;
  /** True when the store's creative progress bar is on; BlogProgress is then not rendered. False in the builder preview. */
  storeProgressBar: boolean;
  sample?: boolean;
}

export type BlogTemplateContext = BlogListingContext | BlogPostContext;

/** PickedProduct plus what StoreProductCard and the tax display need (D7). */
export type BlogCardProduct = PickedProduct & { id: string; taxRateBp: number | null };

/**
 * Raw sample posted by the dashboard (`UPDATE_SECTIONS.blog`, 3.6). The
 * dashboard mirrors this type in `src/lib/previewBlogSample.ts`.
 */
export type BlogPreviewSample =
  | { kind: 'listing'; mode: 'index' | 'category' | 'tag' | 'author'; list: PublicPostList; categories: PublicCategory[]; sidebar: BlogSidebarData | null }
  | { kind: 'post'; post: PublicPost; sidebar: BlogSidebarData | null; products?: Record<string, unknown> }
  | { kind: 'empty' };
