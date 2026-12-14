// Pagination of the blog lists (M184, 6.1, 6.3; restyled M185 5.2): real
// links in a <nav>, `aria-current="page"` on the current page, no
// rel=prev/next. Items are 44px round targets in the theme colours.

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ListingPagerModel } from '@/lib/listingPageParam';
import { cx, ui } from './ui';

const ITEM = cx('inline-flex h-11 min-w-11 items-center justify-center gap-1 border px-4 text-sm', ui.rfull, ui.focus);
const IDLE = cx(ITEM, ui.border, ui.text, ui.hoverSurface, 'motion-safe:transition-colors');
const CURRENT = cx(ITEM, 'border-transparent font-semibold', ui.primaryBg, ui.onPrimary);

export function BlogPagination({
  pager,
  labels,
}: {
  pager: ListingPagerModel;
  labels: { pagination: string; previous: string; next: string; page: (n: number) => string };
}) {
  if (pager.totalPages <= 1) return null;
  return (
    <nav aria-label={labels.pagination} className="mt-14">
      <ul className="flex flex-wrap items-center justify-center gap-2">
        {pager.prevHref && (
          <li>
            <Link href={pager.prevHref} className={IDLE}>
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              {labels.previous}
            </Link>
          </li>
        )}
        {pager.items.map((item, i) =>
          item === null ? (
            <li key={`gap-${i}`} aria-hidden="true" className={cx('px-1', ui.muted)}>
              …
            </li>
          ) : (
            <li key={item.page}>
              {item.current ? (
                <span aria-current="page" className={CURRENT} data-on-primary="">
                  <span className="sr-only">{labels.page(item.page)}</span>
                  <span aria-hidden="true">{item.page}</span>
                </span>
              ) : (
                <Link href={item.href} className={IDLE} aria-label={labels.page(item.page)}>
                  {item.page}
                </Link>
              )}
            </li>
          ),
        )}
        {pager.nextHref && (
          <li>
            <Link href={pager.nextHref} className={IDLE}>
              {labels.next}
              <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
