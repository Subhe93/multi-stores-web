// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 4.3, 5.2): reads the stored
// settings of the two blog template magic sections and derives what the
// components need (effective toggles, static grid class maps, image `sizes`).
// Pure module: no `next/*`, no React.

import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';
import type { BlogMeta, BlogSidebarData } from './types';

export type BlogSidebarSide = 'start' | 'end' | 'none';

export interface BlogListingSettings {
  header_style: 'band' | 'plain' | 'hidden';
  header_align: 'start' | 'center';
  show_description: boolean;
  show_chips: boolean;
  show_breadcrumb: boolean;
  featured_style: 'hero' | 'normal';
  card_style: 'grid' | 'list' | 'magazine';
  columns: number;
  columns_tablet: number;
  columns_mobile: number;
  image_aspect: 'landscape' | 'classic' | 'square' | 'portrait';
  show_image: boolean;
  show_category: boolean;
  show_excerpt: boolean;
  show_date: boolean;
  show_reading_time: boolean;
  sidebar: BlogSidebarSide;
  extra_sections: 'first_page' | 'all_pages';
}

export interface BlogArticleSettings {
  header_layout: 'classic' | 'split' | 'overlay';
  cover_width: 'wide' | 'content';
  content_width: 'narrow' | 'medium' | 'wide';
  font_size: 'sm' | 'md' | 'lg';
  show_progress: boolean;
  toc: 'inline' | 'sticky' | 'off';
  show_breadcrumb: boolean;
  show_excerpt: boolean;
  show_author: boolean;
  show_date: boolean;
  show_reading_time: boolean;
  show_tags: boolean;
  show_share: boolean;
  show_prev_next: boolean;
  show_related_products: boolean;
  show_related_posts: boolean;
  sidebar: BlogSidebarSide;
  /** M186: "About the author" box after the body. */
  show_author_box: boolean;
}

type FieldRule = { kind: 'bool' } | { kind: 'select'; values: readonly string[] } | { kind: 'int'; min: number; max: number };

const SIDEBAR_VALUES = ['end', 'start', 'none'] as const;

const LISTING_RULES: Record<keyof BlogListingSettings, FieldRule> = {
  header_style: { kind: 'select', values: ['band', 'plain', 'hidden'] },
  header_align: { kind: 'select', values: ['start', 'center'] },
  show_description: { kind: 'bool' },
  show_chips: { kind: 'bool' },
  show_breadcrumb: { kind: 'bool' },
  featured_style: { kind: 'select', values: ['hero', 'normal'] },
  card_style: { kind: 'select', values: ['grid', 'list', 'magazine'] },
  columns: { kind: 'int', min: 2, max: 4 },
  columns_tablet: { kind: 'int', min: 1, max: 3 },
  columns_mobile: { kind: 'int', min: 1, max: 2 },
  image_aspect: { kind: 'select', values: ['landscape', 'classic', 'square', 'portrait'] },
  show_image: { kind: 'bool' },
  show_category: { kind: 'bool' },
  show_excerpt: { kind: 'bool' },
  show_date: { kind: 'bool' },
  show_reading_time: { kind: 'bool' },
  sidebar: { kind: 'select', values: SIDEBAR_VALUES },
  extra_sections: { kind: 'select', values: ['first_page', 'all_pages'] },
};

const ARTICLE_RULES: Record<keyof BlogArticleSettings, FieldRule> = {
  header_layout: { kind: 'select', values: ['classic', 'split', 'overlay'] },
  cover_width: { kind: 'select', values: ['wide', 'content'] },
  content_width: { kind: 'select', values: ['narrow', 'medium', 'wide'] },
  font_size: { kind: 'select', values: ['sm', 'md', 'lg'] },
  show_progress: { kind: 'bool' },
  toc: { kind: 'select', values: ['inline', 'sticky', 'off'] },
  show_breadcrumb: { kind: 'bool' },
  show_excerpt: { kind: 'bool' },
  show_author: { kind: 'bool' },
  show_date: { kind: 'bool' },
  show_reading_time: { kind: 'bool' },
  show_tags: { kind: 'bool' },
  show_share: { kind: 'bool' },
  show_prev_next: { kind: 'bool' },
  show_related_products: { kind: 'bool' },
  show_related_posts: { kind: 'bool' },
  sidebar: { kind: 'select', values: SIDEBAR_VALUES },
  show_author_box: { kind: 'bool' },
};

function readWith<T>(defaults: T, rules: Record<string, FieldRule>, raw: unknown): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out as T;
  const src = raw as Record<string, unknown>;
  for (const [key, rule] of Object.entries(rules)) {
    const v = src[key];
    if (rule.kind === 'bool') {
      if (typeof v === 'boolean') out[key] = v;
    } else if (rule.kind === 'select') {
      if (typeof v === 'string' && rule.values.includes(v)) out[key] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = Math.max(rule.min, Math.min(rule.max, Math.round(v)));
    }
  }
  return out as T;
}

/** Listing settings: defaults, then every stored value of the right type and range. */
export function readBlogListingSettings(raw: unknown): BlogListingSettings {
  return readWith(BLOG_LISTING_DEFAULT_SETTINGS as BlogListingSettings, LISTING_RULES, raw);
}

/** Article settings: defaults, then every stored value of the right type and range. */
export function readBlogArticleSettings(raw: unknown): BlogArticleSettings {
  return readWith(BLOG_ARTICLE_DEFAULT_SETTINGS as BlogArticleSettings, ARTICLE_RULES, raw);
}

/** Section toggles AND-ed with the blog settings (D4). */
export function effectiveBlogToggles(
  blog: Pick<BlogMeta, 'show_author' | 'show_reading_time' | 'show_share'>,
  s: { show_author?: boolean; show_reading_time: boolean; show_share?: boolean },
  share: unknown = null,
): { author: boolean; readingTime: boolean; share: boolean } {
  return {
    author: blog.show_author && s.show_author !== false,
    readingTime: blog.show_reading_time && s.show_reading_time,
    share: blog.show_share && s.show_share !== false && share !== null && share !== undefined,
  };
}

/** Whether a sidebar widget has something to show (search always has). */
export function sidebarHasContent(blog: Pick<BlogMeta, 'sidebar_widgets'>, data: BlogSidebarData | null): boolean {
  return blog.sidebar_widgets.some((w) => {
    if (w === 'search') return true;
    if (w === 'recent') return (data?.recent?.length ?? 0) > 0;
    if (w === 'categories') return (data?.categories?.length ?? 0) > 0;
    if (w === 'tags') return (data?.tags?.length ?? 0) > 0;
    return false;
  });
}

/** The sidebar renders: not switched off, and at least one widget with data. */
export function blogSidebarRendered(side: BlogSidebarSide, blog: Pick<BlogMeta, 'sidebar_widgets'>, data: BlogSidebarData | null): boolean {
  return side !== 'none' && blog.sidebar_widgets.length > 0 && sidebarHasContent(blog, data);
}

/** Desktop column counts (4.3): beside the sidebar xl <= 3 and lg <= 2; without it lg <= 3 (four columns from xl only). */
export function blogListingColumns(s: Pick<BlogListingSettings, 'columns' | 'columns_tablet' | 'columns_mobile' | 'card_style'>, hasSidebar: boolean) {
  if (s.card_style === 'list') return { mobile: 1, tablet: 1, lg: 1, xl: 1 };
  const cols = s.columns;
  return {
    mobile: s.columns_mobile,
    tablet: s.columns_tablet,
    lg: Math.min(cols, hasSidebar ? 2 : 3),
    xl: hasSidebar ? Math.min(cols, 3) : cols,
  };
}

// Static class maps: Tailwind only sees full class names.
const MOBILE_COLS: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2' };
const TABLET_COLS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' };
const LG_COLS: Record<number, string> = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' };
const XL_COLS: Record<number, string> = { 1: 'xl:grid-cols-1', 2: 'xl:grid-cols-2', 3: 'xl:grid-cols-3', 4: 'xl:grid-cols-4' };

/** Grid classes of the card list. */
export function blogGridClass(cols: ReturnType<typeof blogListingColumns>): string {
  return [MOBILE_COLS[cols.mobile], TABLET_COLS[cols.tablet], LG_COLS[cols.lg], XL_COLS[cols.xl]].filter(Boolean).join(' ');
}

export const BLOG_ASPECT_CLASS: Record<BlogListingSettings['image_aspect'], string> = {
  landscape: 'aspect-[16/9]',
  classic: 'aspect-[4/3]',
  square: 'aspect-square',
  portrait: 'aspect-[4/5]',
};

const MOBILE_VW: Record<number, string> = { 1: '100vw', 2: '50vw' };
const TABLET_VW: Record<number, string> = { 1: '100vw', 2: '50vw', 3: '33vw' };
// Card width in px at the 80rem container (1216px inside the padding), per
// xl column count, without and with the 18rem sidebar.
const DESKTOP_PX: Record<'plain' | 'sidebar', Record<number, number>> = {
  plain: { 1: 1216, 2: 600, 3: 416, 4: 304 },
  sidebar: { 1: 880, 2: 440, 3: 300 },
};

/** Image `sizes` of the listing cards (5.2). */
export function blogCardSizes(
  s: Pick<BlogListingSettings, 'columns' | 'columns_tablet' | 'columns_mobile' | 'card_style'>,
  hasSidebar: boolean,
  variant: 'card' | 'list' | 'hero' = 'card',
): string {
  if (variant === 'hero') return BLOG_HERO_SIZES;
  if (variant === 'list' || s.card_style === 'list') return BLOG_LIST_SIZES;
  const cols = blogListingColumns(s, hasSidebar);
  const px = DESKTOP_PX[hasSidebar ? 'sidebar' : 'plain'][cols.xl] ?? 416;
  return `(max-width: 639px) ${MOBILE_VW[cols.mobile] ?? '100vw'}, (max-width: 1023px) ${TABLET_VW[cols.tablet] ?? '50vw'}, ${px}px`;
}

export const BLOG_LIST_SIZES = '(max-width: 639px) 100vw, 40vw';
export const BLOG_HERO_SIZES = '(max-width: 767px) 100vw, 60vw';

/** Article measure (`--blog-measure`) per `content_width`. */
export const BLOG_MEASURE: Record<BlogArticleSettings['content_width'], string> = {
  narrow: '38rem',
  medium: '44rem',
  wide: '52rem',
};
