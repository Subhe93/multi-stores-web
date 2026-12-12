// One post in a list (M184, plans/blog/BLOG-DESIGN.md 6.3): one <article>
// with the cover as featured image, the category link, the title link, the
// excerpt (owner excerpt or auto excerpt, D22), a "Read more" link whose
// accessible name carries the title (WordPress pattern), the date and the
// reading time. No nested links and no whole-card link.
//
// No hooks and no 'use client': rendered by the server pages and by the
// client latest-posts section, with labels from either side.

import Link from 'next/link';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { blogCategoryPath, blogHref, blogPostPath } from '@/lib/blog/paths';
import type { PublicPostCard } from '@/lib/blog/types';
import { formatBlogDate } from './format';

export interface BlogCardLabels {
  readMore: string;
  /** Visually hidden tail of the "Read more" link (": {title}"). */
  readMoreAbout: (title: string) => string;
  readingTime: (minutes: number) => string;
}

export function BlogPostCard({
  post,
  lp,
  locale,
  labels,
  headingLevel = 'h2',
  variant = 'card',
  showReadingTime = true,
  showExcerpt = true,
  showDate = true,
  showImage = true,
  aspectClass = 'aspect-[16/9]',
  priority = false,
}: {
  post: PublicPostCard;
  /** Link prefix of the request ('' / '/ar' / '/de-at'). */
  lp: string;
  locale: string;
  labels: BlogCardLabels;
  headingLevel?: 'h2' | 'h3';
  /** 'hero' = the large first sticky post of the index (D15). */
  variant?: 'card' | 'hero';
  showReadingTime?: boolean;
  showExcerpt?: boolean;
  showDate?: boolean;
  showImage?: boolean;
  aspectClass?: string;
  priority?: boolean;
}) {
  const href = blogHref(lp, blogPostPath(post.slug));
  const Heading = headingLevel;
  const hero = variant === 'hero';
  const date = showDate ? formatBlogDate(post.published_at, locale) : '';
  const cover = showImage && post.cover?.url ? resolveMediaUrl(post.cover.url) : '';
  return (
    <article className={hero ? 'grid gap-6 md:grid-cols-2 md:items-center' : 'flex flex-col gap-3'} data-blog-card={variant}>
      {cover && (
        <div className={`relative w-full overflow-hidden rounded-lg bg-gray-100 ${aspectClass}`}>
          {/* The title next to it names the post: the cover alt is the owner's text or empty. */}
          <StoreImage
            src={cover}
            alt={post.cover?.alt ?? ''}
            fill
            className="object-cover"
            sizes={hero ? '(max-width: 768px) 100vw, 50vw' : '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw'}
            {...(priority ? { priority: true } : null)}
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        {post.category && (
          <Link
            href={blogHref(lp, blogCategoryPath(post.category.slug))}
            className="text-xs font-medium uppercase tracking-wide text-gray-500 hover:text-gray-900"
          >
            {post.category.name}
          </Link>
        )}
        <Heading className={hero ? 'text-2xl md:text-3xl font-semibold leading-tight' : 'text-lg font-semibold leading-snug'}>
          <Link href={href} className="hover:underline">
            {post.title}
          </Link>
        </Heading>
        {(date || (showReadingTime && post.reading_minutes > 0)) && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-gray-500">
            {date && <time dateTime={post.published_at}>{date}</time>}
            {date && showReadingTime && <span aria-hidden="true">·</span>}
            {showReadingTime && <span>{labels.readingTime(Math.max(1, post.reading_minutes))}</span>}
          </p>
        )}
        {showExcerpt && post.excerpt && <p className="text-gray-700 leading-relaxed">{post.excerpt}</p>}
        <p>
          <Link href={href} className="text-sm font-medium underline underline-offset-4 hover:no-underline">
            {labels.readMore}
            <span className="sr-only">{labels.readMoreAbout(post.title)}</span>
          </Link>
        </p>
      </div>
    </article>
  );
}
