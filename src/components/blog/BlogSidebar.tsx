// Blog sidebar (M184, D21, 6.3): the widgets the owner switched on, in the
// owner's order, each a <section> with an h2 inside one <aside>. Empty
// widgets are not rendered; no widget at all renders nothing. Placed after
// the main column in the DOM (reading order), at the inline end on large
// screens (logical classes, so RTL mirrors it).

import Link from 'next/link';
import { blogCategoryPath, blogHref, blogPostPath, blogTagPath } from '@/lib/blog/paths';
import { buildTagCloud, TAG_CLOUD_CLASSES } from '@/lib/blog/tagCloud';
import type { BlogSidebarCategory, BlogSidebarData, BlogWidget } from '@/lib/blog/types';
import { BlogSearchForm } from './BlogSearchForm';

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

function CategoryList({ nodes, lp, nested }: { nodes: CategoryNode[]; lp: string; nested?: boolean }) {
  return (
    <ul className={nested ? 'mt-1 space-y-1 ps-4' : 'space-y-1'}>
      {nodes.map(({ cat, children }) => (
        <li key={cat.id}>
          <Link href={blogHref(lp, blogCategoryPath(cat.slug))} className="text-gray-700 hover:text-gray-900 hover:underline">
            {cat.name}
          </Link>
          {cat.post_count !== null && <span className="ms-1 text-gray-500">({cat.post_count})</span>}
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
}: {
  widgets: readonly BlogWidget[];
  data: BlogSidebarData | null;
  lp: string;
  locale: string;
  labels: BlogSidebarLabels;
  searchValue?: string;
}) {
  const sections = widgets.flatMap((w) => {
    const headingId = `blog-widget-${w}`;
    const wrap = (title: string, body: React.ReactNode) => [
      <section key={w} aria-labelledby={headingId} className="space-y-3">
        <h2 id={headingId} className="text-base font-semibold">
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
        <ul className="space-y-2">
          {recent.map((p) => (
            <li key={p.slug}>
              <Link href={blogHref(lp, blogPostPath(p.slug))} className="text-gray-700 hover:text-gray-900 hover:underline">
                {p.title}
              </Link>
            </li>
          ))}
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
        <ul className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {cloud.map((tag) => (
            <li key={tag.slug}>
              <Link
                href={blogHref(lp, blogTagPath(tag.slug))}
                aria-label={labels.tagCount(tag.name, tag.post_count)}
                className={`${TAG_CLOUD_CLASSES[tag.step]} text-gray-700 hover:text-gray-900 hover:underline`}
                data-tag-step={tag.step}
              >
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
    <aside aria-label={labels.sidebar} className="space-y-8">
      {sections}
    </aside>
  );
}
