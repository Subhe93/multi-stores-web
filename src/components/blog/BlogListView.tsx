// Lists of the blog (M184, 6.3): index (sticky posts first on page 1, D15),
// category and tag archives, search results. One h1, the description on
// page 1, the cards and the pagination.

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ListingPagerModel } from '@/lib/listingPageParam';
import { blogCategoryPath, blogHref } from '@/lib/blog/paths';
import type { PublicCategory, PublicPostCard } from '@/lib/blog/types';
import { BlogPostCard, type BlogCardLabels } from './BlogPostCard';
import { BlogPagination } from './BlogPagination';

export function BlogListView({
  heading,
  top,
  kicker,
  description,
  before,
  sticky = [],
  items,
  pager,
  lp,
  locale,
  cardLabels,
  paginationLabels,
  showReadingTime,
  empty,
  categories,
  categoriesLabel,
}: {
  heading: string;
  /** Rendered above the header (breadcrumb). */
  top?: ReactNode;
  /** Small label above the h1 ("Category", "Tag"). */
  kicker?: string;
  description?: string | null;
  /** Rendered between the header and the list (breadcrumb, search result count). */
  before?: ReactNode;
  sticky?: readonly PublicPostCard[];
  items: readonly PublicPostCard[];
  pager: ListingPagerModel;
  lp: string;
  locale: string;
  cardLabels: BlogCardLabels;
  paginationLabels: Parameters<typeof BlogPagination>[0]['labels'];
  showReadingTime: boolean;
  /** Shown when there is nothing to list. */
  empty?: ReactNode;
  /** Top-level categories as a chip nav (index page 1). */
  categories?: readonly PublicCategory[];
  categoriesLabel?: string;
}) {
  const [hero, ...restSticky] = sticky;
  const nothing = sticky.length === 0 && items.length === 0;
  const topLevel = (categories ?? []).filter((c) => c.depth === 1);
  return (
    <>
      {top}
      <header className="mb-8">
        {kicker && <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500">{kicker}</p>}
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{heading}</h1>
        {description && <p className="mt-3 max-w-3xl whitespace-pre-line text-gray-600">{description}</p>}
      </header>
      {topLevel.length > 0 && (
        <nav aria-label={categoriesLabel} className="mb-8">
          <ul className="flex flex-wrap gap-2">
            {topLevel.map((c) => (
              <li key={c.id}>
                <Link
                  href={blogHref(lp, blogCategoryPath(c.slug))}
                  className="inline-block rounded-full border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {before}
      {nothing ? (
        empty
      ) : (
        <>
          {hero && (
            <div className="mb-12 space-y-10" data-blog-sticky="">
              <BlogPostCard post={hero} lp={lp} locale={locale} labels={cardLabels} variant="hero" showReadingTime={showReadingTime} priority />
              {restSticky.length > 0 && (
                <div className="grid gap-8 sm:grid-cols-2">
                  {restSticky.map((p) => (
                    <BlogPostCard key={p.id} post={p} lp={lp} locale={locale} labels={cardLabels} showReadingTime={showReadingTime} />
                  ))}
                </div>
              )}
            </div>
          )}
          {items.length > 0 && (
            <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3" data-blog-list="">
              {items.map((p, i) => (
                <BlogPostCard
                  key={p.id}
                  post={p}
                  lp={lp}
                  locale={locale}
                  labels={cardLabels}
                  showReadingTime={showReadingTime}
                  priority={!hero && i === 0}
                />
              ))}
            </div>
          )}
        </>
      )}
      <BlogPagination pager={pager} labels={paginationLabels} />
    </>
  );
}
