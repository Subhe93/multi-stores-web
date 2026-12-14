// M186 (plans/blog/M186-BLOG-AUTHORS-SCHEMA-DESIGN.md 6.4): the author parts
// of the blog: the round avatar (photo or initial), the profile icon links
// and the "About the author" box after a post body. Server / client safe:
// no hooks, every label comes in as a prop.

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import type { BlogAuthorLinkKind, BlogAuthorView } from '@/lib/blog/templateTypes';
import { StoreImage } from '@/components/StoreImage';
import { SocialIconSvg, type SocialPlatform } from '@/themes/minimal/sections/_shared/socialIcons';
import { cx, ui } from './ui';

/** Brand names of the networks (not translated). */
export const BLOG_AUTHOR_NETWORK: Record<BlogAuthorLinkKind, string> = {
  website: 'Website',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
};

/** Icon of a link kind: the social registry has no `x`, its `twitter` icon stands in. */
const ICON: Record<BlogAuthorLinkKind, SocialPlatform> = {
  website: 'website',
  instagram: 'instagram',
  linkedin: 'linkedin',
  x: 'twitter',
  facebook: 'facebook',
  tiktok: 'tiktok',
  youtube: 'youtube',
};

/** First user-perceived character of a name (avatar initial). */
export function authorInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)[Symbol.iterator]().next();
    return (seg.value?.segment ?? trimmed[0] ?? '').toUpperCase();
  } catch {
    return (Array.from(trimmed)[0] ?? '').toUpperCase();
  }
}

const AVATAR_SIZE: Record<'sm' | 'md' | 'lg', { box: string; px: number; text: string }> = {
  sm: { box: 'h-9 w-9', px: 36, text: '' },
  md: { box: 'h-20 w-20', px: 80, text: 'text-2xl' },
  lg: { box: 'h-24 w-24', px: 96, text: 'text-3xl' },
};

/** Round author avatar: the photo, else the initial on the primary colour. Decorative (alt ""). */
export function BlogAuthorAvatar({ author, size, className }: { author: Pick<BlogAuthorView, 'name' | 'avatar'>; size: 'sm' | 'md' | 'lg'; className?: string }) {
  const s = AVATAR_SIZE[size];
  if (author.avatar?.url) {
    return (
      <span className={cx('relative inline-block shrink-0 overflow-hidden', s.box, ui.rfull, ui.surface, className)} data-blog-author-avatar="photo">
        <StoreImage src={resolveMediaUrl(author.avatar.url)} alt="" fill sizes={`${s.px}px`} className="object-cover" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 items-center justify-center font-semibold', s.box, s.text, ui.rfull, ui.primaryBg, ui.onPrimary, className)}
      data-on-primary=""
      data-blog-author-avatar="initial"
    >
      {authorInitial(author.name)}
    </span>
  );
}

export interface BlogAuthorLinkLabels {
  /** `authorProfiles` ("Profiles of {name}"). */
  profiles: string;
  /** `authorWebsite`. */
  website: string;
  /** `authorOn` ("{name} on {network}"). */
  on: (network: string) => string;
}

/** Profile icon links of an author (hrefs used as stored: absolute http(s) URLs from the API). */
export function BlogAuthorLinks({
  links,
  labels,
  size = 'md',
  className,
}: {
  links: BlogAuthorView['links'];
  labels: BlogAuthorLinkLabels;
  size?: 'sm' | 'md';
  className?: string;
}) {
  if (links.length === 0) return null;
  const box = size === 'sm' ? 'h-9 w-9' : 'h-10 w-10';
  return (
    <ul aria-label={labels.profiles} className={cx('flex flex-wrap gap-2', className)} data-blog-author-links="">
      {links.map((l) => (
        <li key={l.kind}>
          <a
            href={l.url}
            target="_blank"
            rel="me noopener noreferrer"
            aria-label={l.kind === 'website' ? labels.website : labels.on(BLOG_AUTHOR_NETWORK[l.kind])}
            className={cx('inline-flex items-center justify-center border motion-safe:transition-colors', box, ui.rfull, ui.border, ui.bg, ui.text, ui.hoverSurface, ui.focus)}
            data-blog-author-link={l.kind}
            data-icon={ICON[l.kind]}
          >
            <SocialIconSvg platform={ICON[l.kind]} width={16} height={16} />
          </a>
        </li>
      ))}
    </ul>
  );
}

export interface BlogAuthorBoxLabels extends BlogAuthorLinkLabels {
  /** `aboutAuthor`. */
  heading: string;
  /** `authorPostsLink` ("All posts by {name}"). */
  allPosts: string;
}

/** "About the author" after the post body (entities with a live author page only). */
export function BlogAuthorBox({ author, labels }: { author: BlogAuthorView; labels: BlogAuthorBoxLabels }) {
  if (!author.href) return null;
  return (
    <section
      aria-labelledby="blog-author-box-title"
      data-blog-author-box=""
      className={cx('mt-14 flex flex-col gap-5 border p-6 sm:flex-row sm:gap-6 sm:p-8', ui.rlg, ui.border, ui.surface)}
    >
      <BlogAuthorAvatar author={author} size="md" />
      <div className="min-w-0 flex-1 text-start">
        <h2 id="blog-author-box-title" className={cx('text-xs font-semibold uppercase tracking-[0.12em]', ui.muted)}>
          {labels.heading}
        </h2>
        <p className={cx('mt-2 font-[family-name:var(--theme-font-heading)] text-xl font-semibold', ui.text)}>
          <Link href={author.href} rel="author" className={cx('hover:underline', ui.focus)}>
            {author.name}
          </Link>
        </p>
        {author.jobTitle && <p className={cx('text-sm', ui.muted)}>{author.jobTitle}</p>}
        {author.bio && <p className={cx('mt-3 whitespace-pre-line text-[0.9375rem] leading-relaxed', ui.text)}>{author.bio}</p>}
        <BlogAuthorLinks links={author.links} labels={labels} size="sm" className="mt-4" />
        <p className="mt-5">
          <Link href={author.href} className={cx('group inline-flex items-center gap-1.5 text-sm font-semibold', ui.link, ui.focus)} data-blog-author-posts="">
            {labels.allPosts}
            <ArrowRight
              className="h-4 w-4 rtl:rotate-180 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5 motion-safe:rtl:group-hover:-translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </p>
      </div>
    </section>
  );
}
