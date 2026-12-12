// Visible breadcrumb of the blog pages (M184, D19, 6.3): Home / Blog /
// category ancestors / category (/ post). The last item is the current page
// (`aria-current="page"`, not a link). Separators follow the reading
// direction.

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

export interface BlogCrumb {
  name: string;
  /** Localized href; absent on the current page. */
  href?: string;
}

export function BlogBreadcrumb({ items, label }: { items: readonly BlogCrumb[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={label} className="mb-6 text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-gray-500">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${i}-${c.name}`} className="inline-flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-300 rtl:rotate-180" aria-hidden="true" />}
              {last || !c.href ? (
                <span aria-current={last ? 'page' : undefined} className={last ? 'font-medium text-gray-700' : undefined}>
                  {c.name}
                </span>
              ) : (
                <Link href={c.href} className="hover:text-gray-800">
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
