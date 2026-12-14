// Visible breadcrumb of the blog pages (M184, D19, 6.3; restyled M185 5.2):
// Home / Blog / category ancestors / category (/ post). The last item is the
// current page (`aria-current="page"`, not a link). Separators follow the
// reading direction. `tone="light"` is the white variant on a cover image.

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cx, ui } from './ui';

export interface BlogCrumb {
  name: string;
  /** Localized href; absent on the current page. */
  href?: string;
}

export function BlogBreadcrumb({
  items,
  label,
  tone = 'default',
  className,
}: {
  items: readonly BlogCrumb[];
  label: string;
  tone?: 'default' | 'light';
  className?: string;
}) {
  if (items.length === 0) return null;
  const light = tone === 'light';
  return (
    <nav aria-label={label} className={cx('text-sm', className ?? 'mb-6')}>
      <ol className={cx('flex flex-wrap items-center gap-x-1.5 gap-y-1', light ? 'text-white/90' : ui.muted)}>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${i}-${c.name}`} className="inline-flex min-w-0 items-center gap-1.5">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60 rtl:rotate-180" aria-hidden="true" />}
              {last || !c.href ? (
                <span
                  aria-current={last ? 'page' : undefined}
                  className={cx('min-w-0 [overflow-wrap:anywhere]', last && 'line-clamp-2', last && (light ? 'font-medium text-white' : cx('font-medium', ui.text)))}
                >
                  {c.name}
                </span>
              ) : (
                <Link href={c.href} className={cx('min-w-0 [overflow-wrap:anywhere] hover:underline', light ? 'hover:text-white' : ui.hoverText, ui.focus)}>
                  {c.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
