// Blog sidebar (M184, D21, 6.3; redesigned M185 5.2): the widgets the owner
// switched on, in the owner's order, each a card <section> with an h2
// inside one <aside>. Empty widgets are not rendered; no widget at all
// renders nothing. Recent posts carry a thumbnail and the date when the API
// sends them; tags are chips. Placed after the main column in the DOM
// (reading order); its side on large screens is the caller's grid.

import Link from 'next/link';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { blogCategoryPath, blogHref, blogPostPath, blogTagPath } from '@/lib/blog/paths';
import { buildTagCloud } from '@/lib/blog/tagCloud';
import type { BlogSidebarCategory, BlogSidebarData, BlogWidget } from '@/lib/blog/types';
import { BlogSearchForm } from './BlogSearchForm';
import { formatBlogDate } from './format';
import { cx, ui } from './ui';

export interface BlogSidebarLabels {
  sidebar: string;
  search: string;
  searchLabel: string;
  searchPlaceholder: string;
  searchSubmit: string;
  recentPosts: string;
  categories: string;
  tagCloud: string;
  tagCount: (name: string, count: number) => string;
}

interface CategoryNode {
  cat: BlogSidebarCategory;
  children: CategoryNode[];
}

/** Nested tree of the flat, tree-ordered category list (parent = nearest translated ancestor). */
export function categoryTree(list: readonly BlogSidebarCategory[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>();
  for (const cat of list) nodes.set(cat.id, { cat, children: [] });
  const roots: CategoryNode[] = [];
  for (const cat of list) {
    const node = nodes.get(cat.id)!;
    const parent = cat.parent_id ? nodes.get(cat.parent_id) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Chip of a tag (sidebar cloud and post tags). */
export const BLOG_TAG_CHIP_CLASS = cx(
  'inline-flex h-9 items-center gap-0.5 border px-3 text-sm motion-safe:transition-colors',
  ui.rfull,
  ui.border,
  ui.text,
  ui.hoverSurface,
  ui.focus,
);

function CategoryList({ nodes, lp, nested }: { nodes: CategoryNode[]; lp: string; nested?: boolean }) {
  return (
    <ul className={cx('divide-y', ui.divide, nested && cx('ms-1 border-s border-t ps-4', ui.border))}>
      {nodes.map(({ cat, children }) => (
        <li key={cat.id}>
          <div className="flex items-center justify-between gap-3 py-2">
            <Link href={blogHref(lp, blogCategoryPath(cat.slug))} className={cx('min-w-0 break-words text-sm hover:underline', ui.text, ui.focus)}>
              {cat.name}
            </Link>
            {cat.post_count !== null && (
              <span className={cx('shrink-0 px-2 py-0.5 text-xs tabular-nums', ui.rfull, ui.surface, ui.muted)}>{cat.post_count}</span>
            )}
          </div>
          {children.length > 0 && <CategoryList nodes={children} lp={lp} nested />}
        </li>
      ))}
    </ul>
  );
}

export function BlogSidebar({
  widgets,
  data,
  lp,
  locale,
  labels,
  searchValue = '',
  className,
}: {
  widgets: readonly BlogWidget[];
  data: BlogSidebarData | null;
  lp: string;
  locale: string;
  labels: BlogSidebarLabels;
  searchValue?: string;
  className?: string;
}) {
  const sections = widgets.flatMap((w) => {
    const headingId = `blog-widget-${w}`;
    const wrap = (title: string, body: React.ReactNode) => [
      <section key={w} aria-labelledby={headingId} className={cx('border p-5', ui.rlg, ui.border, ui.bg)} data-blog-widget={w}>
        <h2 id={headingId} className={cx('mb-4 text-xs font-semibold uppercase tracking-[0.12em]', ui.muted)}>
          {title}
        </h2>
        {body}
      </section>,
    ];
    if (w === 'search') {
      return wrap(labels.search, <BlogSearchForm lp={lp} id="sidebar" defaultValue={searchValue} labels={labels} />);
    }
    if (w === 'recent') {
      const recent = data?.recent ?? [];
      if (recent.length === 0) return [];
      return wrap(
        labels.recentPosts,
        <ul className="flex flex-col gap-4">
          {recent.map((p) => {
            const href = blogHref(lp, blogPostPath(p.slug));
            const date = p.published_at ? formatBlogDate(p.published_at, locale) : '';
            return (
              <li key={p.slug} className="group flex items-start gap-3">
                <Link href={href} tabIndex={-1} aria-hidden="true" className={cx('relative h-14 w-14 shrink-0 overflow-hidden', ui.rmd, ui.surface)}>
                  {p.cover?.url && <StoreImage src={resolveMediaUrl(p.cover.url)} alt="" fill className="object-cover" sizes="56px" />}
                </Link>
                <div className="min-w-0">
                  <Link href={href} className={cx('line-clamp-2 break-words text-sm font-medium leading-snug hover:underline', ui.text, ui.focus)}>
                    {p.title}
                  </Link>
                  {date && (
                    <time dateTime={p.published_at} className={cx('mt-1 block text-xs', ui.muted)}>
                      {date}
                    </time>
                  )}
                </div>
              </li>
            );
          })}
        </ul>,
      );
    }
    if (w === 'categories') {
      const cats = data?.categories ?? [];
      if (cats.length === 0) return [];
      return wrap(labels.categories, <CategoryList nodes={categoryTree(cats)} lp={lp} />);
    }
    if (w === 'tags') {
      const cloud = buildTagCloud(data?.tags, locale);
      if (cloud.length === 0) return [];
      return wrap(
        labels.tagCloud,
        <ul className="flex flex-wrap gap-2">
          {cloud.map((tag) => (
            <li key={tag.slug}>
              <Link
                href={blogHref(lp, blogTagPath(tag.slug))}
                aria-label={labels.tagCount(tag.name, tag.post_count)}
                className={BLOG_TAG_CHIP_CLASS}
                data-tag-step={tag.step}
              >
                <span aria-hidden="true" className={ui.muted}>
                  #
                </span>
                {tag.name}
              </Link>
            </li>
          ))}
        </ul>,
      );
    }
    return [];
  });
  if (sections.length === 0) return null;
  return (
    <aside aria-label={labels.sidebar} className={cx('flex min-w-0 flex-col gap-6', className)} data-blog-sidebar="">
      {sections}
    </aside>
  );
}
