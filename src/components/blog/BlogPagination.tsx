// Pagination of the blog lists (M184, 6.1, 6.3): real links in a <nav>,
// `aria-current="page"` on the current page, no rel=prev/next.

import Link from 'next/link';
import type { ListingPagerModel } from '@/lib/listingPageParam';

export function BlogPagination({
  pager,
  labels,
}: {
  pager: ListingPagerModel;
  labels: { pagination: string; previous: string; next: string; page: (n: number) => string };
}) {
  if (pager.totalPages <= 1) return null;
  const linkClass = 'inline-flex min-w-9 items-center justify-center rounded-md border px-3 py-1.5 text-sm';
  return (
    <nav aria-label={labels.pagination} className="mt-10">
      <ul className="flex flex-wrap items-center justify-center gap-2">
        {pager.prevHref && (
          <li>
            <Link href={pager.prevHref} className={`${linkClass} border-gray-300 hover:bg-gray-50`}>
              {labels.previous}
            </Link>
          </li>
        )}
        {pager.items.map((item, i) =>
          item === null ? (
            <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-gray-400">
              …
            </li>
          ) : (
            <li key={item.page}>
              {item.current ? (
                <span aria-current="page" className={`${linkClass} border-gray-900 bg-gray-900 text-white`}>
                  <span className="sr-only">{labels.page(item.page)}</span>
                  <span aria-hidden="true">{item.page}</span>
                </span>
              ) : (
                <Link href={item.href} className={`${linkClass} border-gray-300 hover:bg-gray-50`} aria-label={labels.page(item.page)}>
                  {item.page}
                </Link>
              )}
            </li>
          ),
        )}
        {pager.nextHref && (
          <li>
            <Link href={pager.nextHref} className={`${linkClass} border-gray-300 hover:bg-gray-50`}>
              {labels.next}
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
