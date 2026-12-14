'use client';

// `blog-listing` magic section (M185, plans/blog/M185-BLOG-TEMPLATES-DESIGN.md
// 4.1, 5.1, 5.2): the core of the blog index, the search results and the
// category / tag archives (M186: and the author archive), rendered from the `blog` context of the route (or
// of the builder preview). The routes render this same component without a
// published template (built-in page, default settings), so both branches
// give the same markup. The only <h1> of the page lives here. No entrance
// animation (the section ignores `motion`); hover motion is motion-safe.

import { Newspaper } from 'lucide-react';
import Link from 'next/link';
import type { SectionRenderProps } from '@/themes/types';
import type { BlogListingContext } from '@/lib/blog/templateTypes';
import {
  blogCardSizes,
  blogGridClass,
  blogListingColumns,
  blogSidebarRendered,
  BLOG_ASPECT_CLASS,
  readBlogListingSettings,
  type BlogListingSettings,
} from '@/lib/blog/templateSettings';
import { BLOG_PATH, blogHref } from '@/lib/blog/paths';
import { BlogPostCard } from '../BlogPostCard';
import { BlogPagination } from '../BlogPagination';
import { BlogSidebar } from '../BlogSidebar';
import { BlogBreadcrumb } from '../BlogBreadcrumb';
import { BlogSearchForm } from '../BlogSearchForm';
import { BlogAuthorAvatar, BlogAuthorLinks } from '../BlogAuthorBox';
import { cx, ui } from '../ui';
import { BlogPreviewPlaceholder } from './BlogPreviewPlaceholder';
import { useBlogLabels } from './useBlogLabels';
import '../blog.css';

type Labels = ReturnType<typeof useBlogLabels>;

function Chips({ ctx, label, center }: { ctx: BlogListingContext; label: string; center: boolean }) {
  return (
    <nav aria-label={label} className="mt-8" data-blog-chips="">
      <ul className={cx('-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0', center && 'sm:justify-center')}>
        {ctx.chips.map((c) => (
          <li key={c.id} className="snap-start">
            <Link
              href={c.href}
              aria-current={c.current ? 'page' : undefined}
              className={cx(
                'inline-flex h-11 items-center whitespace-nowrap border px-4 text-sm font-medium motion-safe:transition-colors',
                ui.rfull,
                ui.focus,
                c.current ? cx('border-transparent', ui.primaryBg, ui.onPrimary) : cx(ui.border, ui.bg, ui.text, ui.hoverSurface),
              )}
              {...(c.current ? { 'data-on-primary': '' } : null)}
            >
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function headingOf(ctx: BlogListingContext, labels: Labels): string {
  if (ctx.mode === 'search') return labels.t('searchTitle', { q: ctx.search });
  if (ctx.term) return ctx.term.name;
  return ctx.blog.title || labels.t('title');
}

/** Page header parts in order: breadcrumb, kicker, h1, description, search, chips. */
function HeaderParts({ ctx, s, labels, hidden }: { ctx: BlogListingContext; s: BlogListingSettings; labels: Labels; hidden: boolean }) {
  const { t } = labels;
  const center = s.header_align === 'center';
  const kicker = ctx.mode === 'category' ? t('category') : ctx.mode === 'tag' ? t('tag') : ctx.mode === 'author' ? t('author') : '';
  const description =
    ctx.page === 1 && s.show_description && !hidden ? (ctx.term ? ctx.term.description : ctx.mode === 'index' ? ctx.blog.description : null) : null;
  const showCrumbs = s.show_breadcrumb && ctx.breadcrumb.length > 0 && (ctx.mode === 'category' || ctx.mode === 'tag' || ctx.mode === 'author');
  // M186: the author header (avatar beside the h1, job title, links, count).
  const author = ctx.mode === 'author' && !hidden ? ctx.author : null;
  const showChips = s.show_chips && ctx.chips.length > 0 && (ctx.mode === 'index' || ctx.mode === 'category');
  return (
    <>
      {showCrumbs && (
        <BlogBreadcrumb label={t('breadcrumb')} items={ctx.breadcrumb} className={cx('mb-5', center && '[&_ol]:justify-center')} />
      )}
      {kicker && !hidden && <p className={cx('mb-3 text-xs font-semibold uppercase tracking-[0.12em]', ui.accentText)}>{kicker}</p>}
      {author ? (
        <div className={cx('flex gap-5', center ? 'flex-col items-center' : 'items-center')} data-blog-author-head="">
          <BlogAuthorAvatar author={author} size="lg" />
          <div className="min-w-0">
            <h1 className="blog-title blog-title--listing">{headingOf(ctx, labels)}</h1>
            {author.jobTitle && <p className={cx('mt-2 text-base sm:text-lg', ui.muted)}>{author.jobTitle}</p>}
          </div>
        </div>
      ) : (
        <h1 className={hidden ? 'sr-only' : 'blog-title blog-title--listing'}>{headingOf(ctx, labels)}</h1>
      )}
      {description && (
        <p className={cx('mt-4 max-w-[42rem] whitespace-pre-line text-base leading-relaxed sm:text-lg', ui.muted, center && 'mx-auto')}>{description}</p>
      )}
      {ctx.mode === 'search' && (
        <div className={cx('mt-6 max-w-xl space-y-4', center && 'mx-auto')}>
          <p role="status" className={cx('text-sm', ui.muted)}>
            {t('searchCount', { count: ctx.total })}
          </p>
          <BlogSearchForm lp={ctx.lp} id="results" defaultValue={ctx.search} labels={labels.sidebar} size="lg" />
        </div>
      )}
      {author && (
        <>
          <BlogAuthorLinks
            links={author.links}
            labels={{
              profiles: t('authorProfiles', { name: author.name }),
              website: t('authorWebsite'),
              on: (network) => t('authorOn', { name: author.name, network }),
            }}
            className={cx('mt-5', center && 'justify-center')}
          />
          {author.postCount > 0 && (
            <p className={cx('mt-4 text-sm', ui.muted)} data-blog-author-count="">
              {t('authorPostCount', { count: author.postCount })}
            </p>
          )}
        </>
      )}
      {showChips && <Chips ctx={ctx} label={t('categories')} center={center} />}
    </>
  );
}

function EmptyState({ ctx, labels }: { ctx: BlogListingContext; labels: Labels }) {
  const { t } = labels;
  const text = ctx.mode === 'search' ? t('noResults') : ctx.mode === 'index' ? t('empty') : t('emptyCategory');
  return (
    <div className="flex flex-col items-center py-16 text-center" data-blog-empty="">
      <span className={cx('mb-4 inline-flex h-14 w-14 items-center justify-center', ui.rfull, ui.surface, ui.muted)}>
        <Newspaper className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className={ui.muted}>{text}</p>
      {(ctx.mode === 'category' || ctx.mode === 'tag' || ctx.mode === 'author') && (
        <Link
          href={blogHref(ctx.lp, BLOG_PATH)}
          className={cx('mt-6 inline-flex h-11 items-center border px-5 text-sm font-medium motion-safe:transition-colors', ui.rfull, ui.border, ui.bg, ui.text, ui.hoverSurface, ui.focus)}
          data-blog-empty-action=""
        >
          {t('allPosts')}
        </Link>
      )}
    </div>
  );
}

function ListingView({ ctx, settings, labels }: { ctx: BlogListingContext; settings: BlogListingSettings; labels: Labels }) {
  const s = settings;
  const blog = ctx.blog;
  const hasSidebar = blogSidebarRendered(s.sidebar, blog, ctx.sidebar);
  const readingTime = blog.show_reading_time && s.show_reading_time;
  const featuredHero = ctx.mode === 'index' && s.featured_style === 'hero' && ctx.sticky.length > 0;
  const [hero, ...restSticky] = featuredHero ? ctx.sticky : [undefined, ...ctx.sticky];
  const gridPosts = [...restSticky.filter((p): p is NonNullable<typeof p> => Boolean(p)), ...ctx.items];
  const nothing = ctx.sticky.length === 0 && ctx.items.length === 0;
  const hidden = s.header_style === 'hidden';
  const center = s.header_align === 'center';
  const cols = blogListingColumns(s, hasSidebar);
  const list = s.card_style === 'list';
  const magazineFirst = s.card_style === 'magazine' && ctx.page === 1 && gridPosts.length > 0;
  const aspect = BLOG_ASPECT_CLASS[s.image_aspect];

  const card = (post: (typeof gridPosts)[number], i: number, variant: 'card' | 'list', large = false) => (
    <BlogPostCard
      key={post.id}
      post={post}
      lp={ctx.lp}
      locale={ctx.locale}
      labels={labels.card}
      variant={variant}
      showReadingTime={readingTime}
      showExcerpt={s.show_excerpt}
      showDate={s.show_date}
      showImage={s.show_image}
      showCategory={s.show_category}
      aspectClass={aspect}
      sizes={blogCardSizes(s, hasSidebar, variant)}
      priority={!hero && i === 0}
      large={large}
    />
  );

  const main = (
    <div className="min-w-0" data-blog-main="">
      {hidden && (
        <div className={cx('mb-10', center && 'text-center')}>
          <HeaderParts ctx={ctx} s={s} labels={labels} hidden />
        </div>
      )}
      {nothing ? (
        <EmptyState ctx={ctx} labels={labels} />
      ) : (
        <>
          {hero && (
            <div className="mb-12 lg:mb-16" data-blog-sticky="">
              <BlogPostCard
                post={hero}
                lp={ctx.lp}
                locale={ctx.locale}
                labels={labels.card}
                variant="hero"
                showReadingTime={readingTime}
                showExcerpt={s.show_excerpt}
                showDate={s.show_date}
                showImage={s.show_image}
                showCategory={s.show_category}
                sizes={blogCardSizes(s, hasSidebar, 'hero')}
                priority
              />
            </div>
          )}
          {gridPosts.length > 0 &&
            (list ? (
              <div className="flex flex-col" data-blog-list="list">
                {gridPosts.map((p, i) => (
                  <div key={p.id} className={cx('mb-8 border-b pb-8 last:mb-0 last:border-b-0 last:pb-0', ui.border)}>
                    {card(p, i, 'list')}
                  </div>
                ))}
              </div>
            ) : (
              <div className={cx('grid gap-x-6 gap-y-12 lg:gap-x-8', blogGridClass(cols))} data-blog-list={s.card_style}>
                {gridPosts.map((p, i) =>
                  magazineFirst && i === 0 ? (
                    <div key={p.id} className="col-span-full" data-blog-lead="">
                      {card(p, i, 'list', true)}
                    </div>
                  ) : (
                    card(p, i, 'card')
                  ),
                )}
              </div>
            ))}
        </>
      )}
      <BlogPagination pager={ctx.pager} labels={labels.pagination} />
    </div>
  );

  return (
    <div data-blog-listing={ctx.mode} data-blog-scope="">
      {!hidden &&
        (s.header_style === 'band' ? (
          <div className={cx('mb-10 w-full border-b pb-8 pt-10 sm:pb-10 sm:pt-14 lg:mb-14 lg:pb-14 lg:pt-20', ui.surface, ui.border)} data-blog-header="band">
            <header className={cx(ui.frame, center && 'text-center')}>
              <HeaderParts ctx={ctx} s={s} labels={labels} hidden={false} />
            </header>
          </div>
        ) : (
          <div className={ui.frame}>
            <header className={cx('mb-10 border-b pb-6 pt-10 lg:pt-14', ui.border, center && 'text-center')} data-blog-header="plain">
              <HeaderParts ctx={ctx} s={s} labels={labels} hidden={false} />
            </header>
          </div>
        ))}
      <div className={cx(ui.frame, 'pb-16 lg:pb-24', hidden && 'pt-10 lg:pt-14')} data-blog-frame="">
        {hasSidebar ? (
          <div className={cx('grid gap-10 lg:gap-12', s.sidebar === 'start' ? 'lg:grid-cols-[18rem_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_18rem]')}>
            {main}
            <BlogSidebar
              widgets={blog.sidebar_widgets}
              data={ctx.sidebar}
              lp={ctx.lp}
              locale={ctx.locale}
              labels={labels.sidebar}
              searchValue={ctx.search}
              className={s.sidebar === 'start' ? 'lg:order-first' : undefined}
            />
          </div>
        ) : (
          main
        )}
      </div>
    </div>
  );
}

export function BlogListing({ blog, settings, builderPreview }: SectionRenderProps) {
  const labels = useBlogLabels();
  const ctx = blog?.kind === 'listing' ? blog : undefined;
  if (!ctx) return builderPreview ? <BlogPreviewPlaceholder text={labels.t('previewEmpty')} kind="listing" /> : null;
  return <ListingView ctx={ctx} settings={readBlogListingSettings(settings)} labels={labels} />;
}
