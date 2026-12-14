// Previous / next post (M184, D20, 6.3; card style M185 5.3): previous =
// older, next = newer, by publication date across the whole blog in the
// same locale. Each side is one link card with the cover thumbnail (when the
// API sends it), the label and the title; arrows mirror in RTL and nudge on
// hover (motion-safe). Nothing renders when both ends are null; a lone
// "next" keeps the second column on wider screens.

import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { blogHref, blogPostPath } from '@/lib/blog/paths';
import type { PostNavLink } from '@/lib/blog/types';
import { cx, ui } from './ui';

type NavLabels = { postNavigation: string; previous: string; next: string; previousPost: (title: string) => string; nextPost: (title: string) => string };

function NavCard({ link, lp, rel, labels }: { link: PostNavLink; lp: string; rel: 'prev' | 'next'; labels: NavLabels }) {
  const next = rel === 'next';
  const Arrow = next ? ArrowRight : ArrowLeft;
  return (
    <Link
      href={blogHref(lp, blogPostPath(link.slug))}
      rel={rel}
      aria-label={next ? labels.nextPost(link.title) : labels.previousPost(link.title)}
      className={cx(
        'group flex h-full items-center gap-4 border p-4 motion-safe:transition-colors',
        next && 'sm:flex-row-reverse sm:text-end',
        ui.rlg,
        ui.border,
        ui.hoverPrimaryBorder,
        ui.focus,
      )}
      data-blog-nav={rel}
    >
      {link.cover?.url && (
        <span className={cx('relative block h-16 w-16 shrink-0 overflow-hidden', ui.rmd, ui.surface)}>
          <StoreImage src={resolveMediaUrl(link.cover.url)} alt="" fill className="object-cover" sizes="64px" />
        </span>
      )}
      <span className="flex min-w-0 flex-col gap-1">
        <span className={cx('inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide', next && 'sm:justify-end', ui.muted)}>
          {!next && (
            <Arrow
              className="h-4 w-4 rtl:rotate-180 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:-translate-x-0.5 motion-safe:rtl:group-hover:translate-x-0.5"
              aria-hidden="true"
              data-icon="previous"
            />
          )}
          {next ? labels.next : labels.previous}
          {next && (
            <Arrow
              className="h-4 w-4 rtl:rotate-180 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5 motion-safe:rtl:group-hover:-translate-x-0.5"
              aria-hidden="true"
              data-icon="next"
            />
          )}
        </span>
        <span className={cx('line-clamp-2 break-words text-sm font-semibold sm:text-base', ui.text)}>{link.title}</span>
      </span>
    </Link>
  );
}

export function BlogPostNav({
  previous,
  next,
  lp,
  labels,
}: {
  previous: PostNavLink | null;
  next: PostNavLink | null;
  lp: string;
  labels: NavLabels;
}) {
  if (!previous && !next) return null;
  return (
    <nav aria-label={labels.postNavigation} className="mt-14 grid gap-4 sm:grid-cols-2">
      {previous && <NavCard link={previous} lp={lp} rel="prev" labels={labels} />}
      {next && (
        <div className={previous ? undefined : 'sm:col-start-2'}>
          <NavCard link={next} lp={lp} rel="next" labels={labels} />
        </div>
      )}
    </nav>
  );
}
