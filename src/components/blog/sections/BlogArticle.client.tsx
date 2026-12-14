'use client';

// `blog-article` magic section (M185, plans/blog/M185-BLOG-TEMPLATES-DESIGN.md
// 4.2, 5.1, 5.3): one post, rendered from the `blog` context of the post
// route (or of the builder preview). The route renders this same component
// without a published template (built-in page, default settings), so both
// branches give the same markup. The only <h1> of the page lives here.
//
// DOM order: progress bar, <article> [breadcrumb, header, cover, (toc),
// body, tags, share, about the author (M186), previous / next], related products, related posts,
// then the sidebar. No entrance animation (the section ignores `motion`).

import { useRef } from 'react';
import Link from 'next/link';
import type { SectionRenderProps } from '@/themes/types';
import type { BlogPostContext } from '@/lib/blog/templateTypes';
import { resolveMediaUrl } from '@/lib/api';
import { blogCategoryPath, blogHref, blogTagPath } from '@/lib/blog/paths';
import { blogSidebarRendered, effectiveBlogToggles, readBlogArticleSettings, type BlogArticleSettings } from '@/lib/blog/templateSettings';
import { StoreImage } from '@/components/StoreImage';
import { BlogBreadcrumb } from '../BlogBreadcrumb';
import { BlogBody } from '../BlogBody';
import { BlogShare } from '../BlogShare';
import { BlogPostNav } from '../BlogPostNav';
import { BlogRelatedPosts, BlogRelatedProducts } from '../BlogRelated';
import { BlogSidebar, BLOG_TAG_CHIP_CLASS } from '../BlogSidebar';
import { BlogToc } from '../BlogToc.client';
import { BlogProgress } from '../BlogProgress.client';
import { BlogAuthorAvatar, BlogAuthorBox } from '../BlogAuthorBox';
import { blogDir, formatBlogDate } from '../format';
import { cx, ui } from '../ui';
import { BlogPreviewPlaceholder } from './BlogPreviewPlaceholder';
import { useBlogLabels } from './useBlogLabels';
import '../blog.css';

type Labels = ReturnType<typeof useBlogLabels>;

/** Invisible marker standing in for the name inside "By {name}" (split around the link). */
const NAME_MARK = '\u2063\u2063';

/**
 * "By {name}" with the name as a link to the author page (M186 6.4). The
 * translated sentence keeps its word order; the name part becomes the link.
 */
function Byline({ text, name, href, light }: { text: (name: string) => string; name: string; href: string | null; light: boolean }) {
  if (!href) return <>{text(name)}</>;
  const link = (
    <Link
      href={href}
      rel="author"
      className={cx(
        'underline-offset-2 hover:underline',
        light
          ? 'text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : cx(ui.text, ui.focus),
      )}
      data-blog-byline-link=""
    >
      {name}
    </Link>
  );
  const sentence = text(NAME_MARK);
  const at = sentence.indexOf(NAME_MARK);
  if (at < 0) {
    return (
      <>
        {sentence} {link}
      </>
    );
  }
  return (
    <>
      {sentence.slice(0, at)}
      {link}
      {sentence.slice(at + NAME_MARK.length)}
    </>
  );
}

/** Image `sizes` per cover column: wide (64rem), content (max 52rem) or the split half. */
const COVER_SIZES = {
  wide: '(max-width: 1024px) 100vw, 1024px',
  content: '(max-width: 768px) 100vw, 832px',
  split: '(max-width: 767px) 100vw, 512px',
} as const;

function ArticleHeader({ ctx, s, labels, light }: { ctx: BlogPostContext; s: BlogArticleSettings; labels: Labels; light: boolean }) {
  const { t } = labels;
  const { post } = ctx;
  const toggles = effectiveBlogToggles(ctx.blog, s, ctx.share);
  const date = s.show_date ? formatBlogDate(post.published_at, ctx.locale) : '';
  const minutes = toggles.readingTime ? t('readingTime', { count: Math.max(1, post.reading_minutes) }) : '';
  const author = toggles.author && ctx.byline ? ctx.byline : '';
  // The entity's own name and page; a typed name or the store has no link.
  const entity = author && ctx.author && ctx.author.name === author ? ctx.author : null;
  const metaParts = [
    author ? (
      <span key="a">
        <Byline text={(name) => t('by', { name })} name={author} href={entity?.href ?? null} light={light} />
      </span>
    ) : null,
    date ? (
      <time key="d" dateTime={post.published_at}>
        {date}
      </time>
    ) : null,
    minutes ? <span key="m">{minutes}</span> : null,
  ].filter(Boolean);
  const muted = light ? 'text-white/90' : ui.muted;
  return (
    <header>
      {s.show_breadcrumb && ctx.breadcrumb.length > 0 && (
        <BlogBreadcrumb label={t('breadcrumb')} items={ctx.breadcrumb} tone={light ? 'light' : 'default'} className="mb-6" />
      )}
      {post.category && (
        <p className="mb-4">
          <Link
            href={blogHref(ctx.lp, blogCategoryPath(post.category.slug))}
            className={cx(
              'inline-flex px-3 py-1 text-xs font-semibold uppercase tracking-wide',
              ui.rfull,
              ui.focus,
              light ? 'bg-white/20 text-white' : cx(ui.surface, ui.accentText),
            )}
          >
            {post.category.name}
          </Link>
        </p>
      )}
      <h1 className={cx('blog-title blog-title--post', light && 'blog-title--light')}>{post.title}</h1>
      {s.show_excerpt && post.excerpt && <p className={cx('mt-4 text-lg leading-relaxed sm:text-xl', muted)}>{post.excerpt}</p>}
      {metaParts.length > 0 && (
        <div className={cx('mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm', muted)} data-blog-meta="">
          {author && <BlogAuthorAvatar author={{ name: author, avatar: entity?.avatar ?? null }} size="sm" />}
          {/* Separators are their own items: a wrapped row never starts with one. */}
          {metaParts.flatMap((part, i) => [
            ...(i > 0
              ? [
                  <span key={`s${i}`} aria-hidden="true">
                    ·
                  </span>,
                ]
              : []),
            <span key={i} className="inline-flex items-center">
              {part}
            </span>,
          ])}
        </div>
      )}
    </header>
  );
}

function Cover({ ctx, className, aspect, sizes }: { ctx: BlogPostContext; className?: string; aspect: string; sizes: string }) {
  const cover = ctx.post.cover;
  if (!cover?.url) return null;
  return (
    <div className={cx('relative w-full overflow-hidden', aspect, ui.rlg, ui.surface, className)} data-blog-cover="">
      <StoreImage src={resolveMediaUrl(cover.url)} alt={cover.alt ?? ''} fill priority className="object-cover" sizes={sizes} />
    </div>
  );
}

function ArticleView({ ctx, s, labels, storeSlug, builderPreview }: { ctx: BlogPostContext; s: BlogArticleSettings; labels: Labels; storeSlug: string; builderPreview: boolean }) {
  const { t } = labels;
  const articleRef = useRef<HTMLElement>(null);
  const { post } = ctx;
  const toggles = effectiveBlogToggles(ctx.blog, s, ctx.share);
  const hasSidebar = blogSidebarRendered(s.sidebar, ctx.blog, ctx.sidebar);
  const hasCover = Boolean(post.cover?.url);
  const layout = s.header_layout === 'overlay' && !hasCover ? 'classic' : s.header_layout;
  const showToc = s.toc !== 'off' && ctx.toc.length >= 3;
  const stickyToc = showToc && s.toc === 'sticky';
  const dir = blogDir(ctx.locale);
  // Centred columns without a sidebar; start-aligned inside the main column
  // beside it. The header shares the body's measure, so the title and the
  // text start on one edge (the cover may be wider).
  const align = hasSidebar ? 'mx-auto lg:mx-0' : 'mx-auto';
  const measure = cx('max-w-[var(--blog-measure)]', align);
  const headerCol = measure;
  const coverCol = s.cover_width === 'wide' ? cx('max-w-[64rem]', align) : measure;
  const coverSizes = s.cover_width === 'wide' ? COVER_SIZES.wide : COVER_SIZES.content;
  // Beside the sidebar the sticky TOC takes the start gutter of the main
  // column at xl: the head moves with the body so both keep one edge.
  const headShift = stickyToc && hasSidebar ? 'xl:ps-[15.5rem]' : undefined;

  let head: React.ReactNode;
  if (layout === 'overlay') {
    head = (
      // The text block sets the height (min 28rem / 16:9): a long title or
      // excerpt grows the header instead of being cut at the top.
      <div
        className={cx('relative grid min-h-[28rem] w-full items-end overflow-hidden sm:min-h-[min(36rem,56.25vw)]', ui.rlg, coverCol)}
        data-blog-header="overlay"
      >
        <StoreImage src={resolveMediaUrl(post.cover!.url)} alt={post.cover!.alt ?? ''} fill priority className="object-cover" sizes={coverSizes} />
        <div className="blog-overlay-shade absolute inset-0" aria-hidden="true" />
        <div className="blog-overlay-text relative p-6 pt-24 sm:p-10 sm:pt-28">
          <ArticleHeader ctx={ctx} s={s} labels={labels} light />
        </div>
      </div>
    );
  } else if (layout === 'split') {
    head = (
      <div className={cx('max-w-[64rem]', align, hasCover && 'md:grid md:grid-cols-2 md:items-center md:gap-10')} data-blog-header="split">
        <ArticleHeader ctx={ctx} s={s} labels={labels} light={false} />
        <Cover ctx={ctx} aspect="aspect-[4/3]" className="mt-8 md:mt-0" sizes={COVER_SIZES.split} />
      </div>
    );
  } else {
    head = (
      <>
        <div className={headerCol} data-blog-header="classic">
          <ArticleHeader ctx={ctx} s={s} labels={labels} light={false} />
        </div>
        <Cover ctx={ctx} aspect="aspect-[16/9]" className={cx('mt-8', coverCol)} sizes={coverSizes} />
      </>
    );
  }

  const body = (
    <div className={cx('min-w-0', !stickyToc && measure)}>
      {showToc && !stickyToc && <BlogToc items={ctx.toc} label={t('toc')} variant="inline" />}
      <BlogBody
        segments={ctx.segments}
        products={ctx.products}
        storeSlug={storeSlug}
        lp={ctx.lp}
        locale={ctx.locale}
        currency={ctx.currency}
        viewLabel={t('viewProduct')}
        {...(builderPreview ? { placeholder: t('productPlaceholder') } : null)}
      />
      {s.show_tags && post.tags.length > 0 && (
        <div className="mt-10 flex flex-wrap items-center gap-2" data-blog-tags="">
          <span className="sr-only">{t('tags')}</span>
          <ul className="flex flex-wrap gap-2">
            {post.tags.map((tag) => (
              <li key={tag.slug}>
                <Link href={blogHref(ctx.lp, blogTagPath(tag.slug))} rel="tag" className={BLOG_TAG_CHIP_CLASS}>
                  <span aria-hidden="true" className={ui.muted}>
                    #
                  </span>
                  {tag.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {toggles.share && ctx.share && <BlogShare url={ctx.share.url} title={ctx.share.title} image={ctx.share.image} />}
      {toggles.author && s.show_author_box && ctx.author?.href && (
        <BlogAuthorBox
          author={ctx.author}
          labels={{
            heading: t('aboutAuthor'),
            allPosts: t('authorPostsLink', { name: ctx.author.name }),
            profiles: t('authorProfiles', { name: ctx.author.name }),
            website: t('authorWebsite'),
            on: (network) => t('authorOn', { name: ctx.author!.name, network }),
          }}
        />
      )}
      {s.show_prev_next && <BlogPostNav previous={post.previous} next={post.next} lp={ctx.lp} labels={labels.nav} />}
    </div>
  );

  const main = (
    <div className="min-w-0" data-blog-main="">
      <article ref={articleRef} lang={ctx.locale} dir={dir} className="pt-10 lg:pt-14">
        <div className={headShift}>{head}</div>
        <div className="mt-10">
          {stickyToc ? (
            hasSidebar ? (
              <div className="xl:grid xl:max-w-[calc(var(--blog-measure)+15.5rem)] xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-10" data-blog-toc-layout="">
                <BlogToc items={ctx.toc} label={t('toc')} variant="sticky" />
                <div className={cx('min-w-0', measure, 'xl:mx-0')}>{body}</div>
              </div>
            ) : (
              // Body on the page axis, TOC in the start gutter, an empty
              // gutter of the same width at the end.
              <div
                className="mx-auto xl:grid xl:max-w-[calc(var(--blog-measure)+31rem)] xl:grid-cols-[13rem_minmax(0,var(--blog-measure))_13rem] xl:gap-10"
                data-blog-toc-layout=""
              >
                <BlogToc items={ctx.toc} label={t('toc')} variant="sticky" />
                <div className={cx('min-w-0', measure, 'xl:mx-0')}>{body}</div>
              </div>
            )
          ) : (
            body
          )}
        </div>
      </article>
      {s.show_related_products && (
        <BlogRelatedProducts
          ids={ctx.relatedProductIds}
          products={ctx.products}
          lp={ctx.lp}
          currency={ctx.currency}
          heading={t('relatedProducts')}
          withSidebar={hasSidebar}
        />
      )}
      {s.show_related_posts && (
        <BlogRelatedPosts
          posts={post.related_posts}
          lp={ctx.lp}
          locale={ctx.locale}
          heading={t('morePosts')}
          labels={labels.card}
          showReadingTime={toggles.readingTime}
          withSidebar={hasSidebar}
        />
      )}
    </div>
  );

  return (
    <div className="blog-article" data-content-width={s.content_width} data-font-size={s.font_size} data-blog-article="" data-blog-scope="">
      {s.show_progress && !ctx.storeProgressBar && <BlogProgress target={articleRef} dir={dir} />}
      <div className={cx(ui.frame, 'pb-16 lg:pb-24')} data-blog-frame="">
        {hasSidebar ? (
          <div className={cx('grid gap-10 lg:gap-12', s.sidebar === 'start' ? 'lg:grid-cols-[18rem_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_18rem]')}>
            {main}
            <BlogSidebar
              widgets={ctx.blog.sidebar_widgets}
              data={ctx.sidebar}
              lp={ctx.lp}
              locale={ctx.locale}
              labels={labels.sidebar}
              className={cx('lg:pt-14', s.sidebar === 'start' && 'lg:order-first')}
            />
          </div>
        ) : (
          main
        )}
      </div>
    </div>
  );
}

export function BlogArticle({ blog, settings, storeSlug, builderPreview }: SectionRenderProps) {
  const labels = useBlogLabels();
  const ctx = blog?.kind === 'post' ? blog : undefined;
  if (!ctx) return builderPreview ? <BlogPreviewPlaceholder text={labels.t('previewNoPost')} kind="post" /> : null;
  return <ArticleView ctx={ctx} s={readBlogArticleSettings(settings)} labels={labels} storeSlug={storeSlug} builderPreview={Boolean(builderPreview)} />;
}
