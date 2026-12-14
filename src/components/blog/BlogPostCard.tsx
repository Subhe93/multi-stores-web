// One post in a list (M184 6.3, redesigned in M185 5.2): one <article> with
// the cover (a second, non-focusable link to the post), the category link,
// the title link, the meta row (date, reading time), the excerpt (owner
// excerpt or auto excerpt, D22) and a "Read more" link whose accessible name
// carries the title (WordPress pattern). No nested links and no whole-card
// link. Editorial look: no box, the image zooms and the title underline
// grows on hover (motion-safe only).
//
// No hooks and no 'use client': rendered by the blog magic sections and by
// the latest-posts section, with labels from either side.

import Link from 'next/link';
import { ArrowRight, Newspaper } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { blogCategoryPath, blogHref, blogPostPath } from '@/lib/blog/paths';
import type { PublicPostCard } from '@/lib/blog/types';
import { formatBlogDate } from './format';
import { cx, ui } from './ui';

export interface BlogCardLabels {
  readMore: string;
  /** Visually hidden tail of the "Read more" link (": {title}"). */
  readMoreAbout: (title: string) => string;
  readingTime: (minutes: number) => string;
  /** Badge of the hero card ("Featured"); optional for older callers. */
  featured?: string;
}

export type BlogCardVariant = 'card' | 'list' | 'hero';

/** Title link: the underline grows from the reading start on hover. */
export const BLOG_TITLE_LINK_CLASS = cx(
  'bg-[linear-gradient(currentColor,currentColor)] bg-no-repeat bg-[length:0%_1px] bg-[position:0_100%] rtl:bg-[position:100%_100%]',
  'motion-safe:transition-[background-size] motion-safe:duration-300 group-hover:bg-[length:100%_1px] focus-visible:bg-[length:100%_1px]',
  ui.focus,
);

const DEFAULT_SIZES = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw';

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
  showCategory = true,
  aspectClass = 'aspect-[16/9]',
  sizes,
  priority = false,
  large = false,
}: {
  post: PublicPostCard;
  /** Link prefix of the request ('' / '/ar' / '/de-at'). */
  lp: string;
  locale: string;
  labels: BlogCardLabels;
  headingLevel?: 'h2' | 'h3';
  /** 'hero' = the large first sticky post of the index (D15); 'list' = image beside the text. */
  variant?: BlogCardVariant;
  showReadingTime?: boolean;
  showExcerpt?: boolean;
  showDate?: boolean;
  showImage?: boolean;
  showCategory?: boolean;
  aspectClass?: string;
  /** Image `sizes` (blogCardSizes); a generic value when unset. */
  sizes?: string;
  priority?: boolean;
  /** Larger title (first item of the magazine layout). */
  large?: boolean;
}) {
  const href = blogHref(lp, blogPostPath(post.slug));
  const Heading = headingLevel;
  const hero = variant === 'hero';
  const list = variant === 'list';
  const date = showDate ? formatBlogDate(post.published_at, locale) : '';
  const cover = showImage && post.cover?.url ? resolveMediaUrl(post.cover.url) : '';
  const minutes = showReadingTime ? labels.readingTime(Math.max(1, post.reading_minutes)) : '';

  const imageAspect = hero ? 'aspect-[4/3] md:aspect-[16/10]' : aspectClass;
  // A grid card without a cover keeps the image box (a tinted panel), so
  // the titles of one row stay on one line.
  const placeholder = !cover && showImage && variant === 'card';
  const image = cover ? (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden="true"
      className={cx('relative block w-full overflow-hidden', ui.rlg, ui.surface, imageAspect, hero && 'md:col-span-7')}
    >
      {/* The title next to it names the post: the cover alt is the owner's text or empty. */}
      <StoreImage
        src={cover}
        alt={post.cover?.alt ?? ''}
        fill
        className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-[1.04]"
        sizes={sizes ?? (hero ? '(max-width: 767px) 100vw, 60vw' : DEFAULT_SIZES)}
        {...(priority ? { priority: true } : null)}
      />
    </Link>
  ) : placeholder ? (
    <Link
      href={href}
      tabIndex={-1}
      aria-hidden="true"
      className={cx('flex w-full items-center justify-center', ui.rlg, ui.surface, ui.muted, imageAspect)}
      data-blog-card-placeholder=""
    >
      <Newspaper className="h-8 w-8 opacity-50" aria-hidden="true" />
    </Link>
  ) : null;

  const titleSize = hero
    ? 'blog-title blog-title--hero'
    : large
      ? 'text-2xl md:text-3xl leading-tight'
      : list
        ? 'text-xl sm:text-2xl leading-snug'
        : 'text-xl leading-snug';

  return (
    <article
      className={cx(
        'group',
        hero
          ? cx('grid gap-6', cover && 'md:grid-cols-12 md:items-center md:gap-10')
          : list
            ? cx('grid gap-5', cover && 'sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-center')
            : 'flex flex-col',
      )}
      data-blog-card={variant}
    >
      {image}
      {/* Without a cover the hero text runs full width on a readable measure. */}
      <div className={cx('flex min-w-0 flex-col gap-2', !hero && !list && (cover || placeholder) && 'mt-4', hero && '@container', hero && (cover ? 'md:col-span-5' : 'max-w-[48rem]'))}>
        {hero && labels.featured && (
          <p>
            <span className={cx('inline-flex px-3 py-1 text-xs font-semibold uppercase tracking-wide', ui.rfull, ui.primaryBg, ui.onPrimary)} data-on-primary="">
              {labels.featured}
            </span>
          </p>
        )}
        {showCategory && post.category && (
          <Link
            href={blogHref(lp, blogCategoryPath(post.category.slug))}
            className={cx('self-start text-xs font-semibold uppercase tracking-[0.1em] hover:underline', ui.accentText, ui.focus)}
          >
            {post.category.name}
          </Link>
        )}
        <Heading className={cx('break-words font-[family-name:var(--theme-font-heading)] [font-weight:var(--theme-weight-heading,700)] hyphens-auto', ui.text, titleSize)}>
          <Link href={href} className={BLOG_TITLE_LINK_CLASS}>
            {post.title}
          </Link>
        </Heading>
        {(date || minutes) && (
          <p className={cx('flex flex-wrap items-center gap-x-2 text-sm', ui.muted)}>
            {date && <time dateTime={post.published_at}>{date}</time>}
            {date && minutes && <span aria-hidden="true">·</span>}
            {minutes && <span>{minutes}</span>}
          </p>
        )}
        {showExcerpt && post.excerpt && (
          <p className={cx('leading-relaxed', hero ? 'text-lg line-clamp-4' : 'text-[0.9375rem] line-clamp-3', ui.muted)}>{post.excerpt}</p>
        )}
        <p className="mt-1">
          <Link href={href} className={cx('inline-flex items-center gap-1.5 text-sm font-semibold', ui.link, ui.focus)}>
            {labels.readMore}
            <span className="sr-only">{labels.readMoreAbout(post.title)}</span>
            <ArrowRight
              className="h-4 w-4 rtl:rotate-180 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5 motion-safe:rtl:group-hover:-translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </p>
      </div>
    </article>
  );
}
