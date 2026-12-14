'use client';

// `blog-article` magic section (M185, plans/blog/M185-BLOG-TEMPLATES-DESIGN.md
// 4.2, 5.1, 5.3): one post, rendered from the `blog` context of the post
// route (or of the builder preview). The route renders this same component
// without a published template (built-in page, default settings), so both
// branches give the same markup. The only <h1> of the page lives here.
//
// DOM order: progress bar, <article> [breadcrumb, header, cover, (toc),
// body, tags, share, previous / next], related products, related posts,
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
import { blogDir, formatBlogDate } from '../format';
import { cx, ui } from '../ui';
import { BlogPreviewPlaceholder } from './BlogPreviewPlaceholder';
import { useBlogLabels } from './useBlogLabels';
import '../blog.css';

type Labels = ReturnType<typeof useBlogLabels>;

/** First user-perceived character of a name (avatar initial). */
function initialOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)[Symbol.iterator]().next();
    return (seg.value?.segment ?? trimmed[0] ?? '').toUpperCase();
  } catch {
    return (Array.from(trimmed)[0] ?? '').toUpperCase();
  }
}

const COVER_SIZES = '(max-width: 1024px) 100vw, 1024px';

function ArticleHeader({ ctx, s, labels, light }: { ctx: BlogPostContext; s: BlogArticleSettings; labels: Labels; light: boolean }) {
  const { t } = labels;
  const { post } = ctx;
  const toggles = effectiveBlogToggles(ctx.blog, s, ctx.share);
  const date = s.show_date ? formatBlogDate(post.published_at, ctx.locale) : '';
  const minutes = toggles.readingTime ? t('readingTime', { count: Math.max(1, post.reading_minutes) }) : '';
  const author = toggles.author && ctx.byline ? ctx.byline : '';
  const metaParts = [
    author ? <span key="a">{t('by', { name: author })}</span> : null,
    date ? (
      <time key="d" dateTime={post.published_at}>
        {date}
      </time>
    ) : null,
    minutes ? <span key="m">{minutes}</span> : null,
  ].filter(Boolean);
  const muted = light ? 'text-white/85' : ui.muted;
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
              light ? 'bg-white/15 text-white' : cx(ui.surface, ui.primaryText),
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
          {author && (
            <span
              aria-hidden="true"
              className={cx('inline-flex h-9 w-9 items-center justify-center font-semibold', ui.rfull, ui.primaryBg, ui.onPrimary)}
              data-on-primary=""
            >
              {initialOf(author)}
            </span>
          )}
          {metaParts.map((part, i) => (
            <span key={i} className="inline-flex items-center gap-3">
              {i > 0 && <span aria-hidden="true">·</span>}
              {part}
            </span>
          ))}
        </div>
      )}
    </header>
  );
}

function Cover({ ctx, className, aspect }: { ctx: BlogPostContext; className?: string; aspect: string }) {
  const cover = ctx.post.cover;
  if (!cover?.url) return null;
  return (
    <div className={cx('relative w-full overflow-hidden', aspect, ui.rlg, ui.surface, className)} data-blog-cover="">
      <StoreImage src={resolveMediaUrl(cover.url)} alt={cover.alt ?? ''} fill priority className="object-cover" sizes={COVER_SIZES} />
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
  // Centred columns without a sidebar; start-aligned inside the main column beside it.
  const align = hasSidebar ? 'mx-auto lg:mx-0' : 'mx-auto';
  const headerCol = cx('max-w-[max(var(--blog-measure),48rem)]', align);
  const coverCol = s.cover_width === 'wide' ? cx('max-w-[64rem]', align) : cx('max-w-[var(--blog-measure)]', align);
  const measure = cx('max-w-[var(--blog-measure)]', align);

  let head: React.ReactNode;
  if (layout === 'overlay') {
    head = (
      <div className={cx('relative aspect-[4/5] w-full overflow-hidden sm:aspect-[16/9]', ui.rlg, coverCol)} data-blog-header="overlay">
        <StoreImage src={resolveMediaUrl(post.cover!.url)} alt={post.cover!.alt ?? ''} fill priority className="object-cover" sizes={COVER_SIZES} />
        <div className="blog-overlay-shade absolute inset-0" aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 p-6 sm:p-10">
          <ArticleHeader ctx={ctx} s={s} labels={labels} light />
        </div>
      </div>
    );
  } else if (layout === 'split') {
    head = (
      <div className={cx('max-w-[64rem]', align, hasCover && 'md:grid md:grid-cols-2 md:items-center md:gap-10')} data-blog-header="split">
        <ArticleHeader ctx={ctx} s={s} labels={labels} light={false} />
        <Cover ctx={ctx} aspect="aspect-[4/3]" className="mt-8 md:mt-0" />
      </div>
    );
  } else {
    head = (
      <>
        <div className={headerCol} data-blog-header="classic">
          <ArticleHeader ctx={ctx} s={s} labels={labels} light={false} />
        </div>
        <Cover ctx={ctx} aspect="aspect-[16/9]" className={cx('mt-8', coverCol)} />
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
      {s.show_prev_next && <BlogPostNav previous={post.previous} next={post.next} lp={ctx.lp} labels={labels.nav} />}
    </div>
  );

  const main = (
    <div className="min-w-0" data-blog-main="">
      <article ref={articleRef} lang={ctx.locale} dir={dir} className="pt-10 lg:pt-14">
        {head}
        <div className="mt-10">
          {stickyToc ? (
            <div className={cx('xl:grid xl:max-w-[calc(var(--blog-measure)+15.5rem)] xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-10', align)} data-blog-toc-layout="">
              <BlogToc items={ctx.toc} label={t('toc')} variant="sticky" />
              <div className={cx('min-w-0', measure, 'xl:mx-0')}>{body}</div>
            </div>
          ) : (
            body
          )}
        </div>
      </article>
      {s.show_related_products && (
        <BlogRelatedProducts ids={ctx.relatedProductIds} products={ctx.products} lp={ctx.lp} currency={ctx.currency} heading={t('relatedProducts')} />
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
    <div className="blog-article" data-content-width={s.content_width} data-font-size={s.font_size} data-blog-article="">
      {s.show_progress && !ctx.storeProgressBar && <BlogProgress target={articleRef} />}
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
