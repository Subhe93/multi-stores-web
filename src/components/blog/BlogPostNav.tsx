// Previous / next post (M184, D20, 6.3): previous = older, next = newer, by
// publication date across the whole blog in the same locale. Arrows are
// icons that mirror in RTL; nothing renders when both ends are null.

import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { blogHref, blogPostPath } from '@/lib/blog/paths';
import type { PostNavLink } from '@/lib/blog/types';

export function BlogPostNav({
  previous,
  next,
  lp,
  labels,
}: {
  previous: PostNavLink | null;
  next: PostNavLink | null;
  lp: string;
  labels: { postNavigation: string; previous: string; next: string; previousPost: (title: string) => string; nextPost: (title: string) => string };
}) {
  if (!previous && !next) return null;
  return (
    <nav aria-label={labels.postNavigation} className="mt-12 grid gap-4 border-t border-gray-200 pt-6 sm:grid-cols-2">
      <div>
        {previous && (
          <Link
            href={blogHref(lp, blogPostPath(previous.slug))}
            rel="prev"
            aria-label={labels.previousPost(previous.title)}
            className="group flex flex-col gap-1"
          >
            <span className="inline-flex items-center gap-1 text-sm text-gray-500">
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" data-icon="previous" />
              {labels.previous}
            </span>
            <span className="font-medium group-hover:underline">{previous.title}</span>
          </Link>
        )}
      </div>
      <div className="sm:text-end">
        {next && (
          <Link
            href={blogHref(lp, blogPostPath(next.slug))}
            rel="next"
            aria-label={labels.nextPost(next.title)}
            className="group flex flex-col gap-1 sm:items-end"
          >
            <span className="inline-flex items-center gap-1 text-sm text-gray-500">
              {labels.next}
              <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" data-icon="next" />
            </span>
            <span className="font-medium group-hover:underline">{next.title}</span>
          </Link>
        )}
      </div>
    </nav>
  );
}
