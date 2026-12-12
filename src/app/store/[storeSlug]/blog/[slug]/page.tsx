import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl, getSingleReadPreviewToken } from '@/lib/api';
import { StoreUnavailableError } from '@/lib/apiAvailability';
import { buildStoreOrigin, storeLocalePath } from '@/lib/storeUrl';
import { canonicalRedirectHref, routeSlug } from '@/lib/slugRoute';
import { buildTwitterMeta, ldJsonSafe } from '@/lib/jsonld';
import { buildStoreOpenGraph, ogFallbackImage, ogImageUrl, requestCountry } from '@/lib/storeOpenGraph';
import { metaDescriptionFallback } from '@/lib/pageExcerpt';
import { collapseWhitespace } from '@/lib/htmlText';
import { isReviewLocale } from '@/lib/storeLocales';
import { organizationId, storeBrandName } from '@/lib/storeBrand';
import { productLinkRewriter } from '@/lib/productLinkCanonical.server';
import { preloadBlogProducts } from '@/lib/preloadSections';
import { MarketPathsRegistrar } from '@/hooks/useMarket';
import { BlogPreviewBanner } from '@/components/layout/ProductPreview';
import {
  blogCategoryPath,
  blogFallbackLocale,
  blogHref,
  blogLocalePrefix,
  blogPathByLocale,
  blogPostAlternates,
  blogPostPath,
  blogSlugRedirect,
  blogTagPath,
  BLOG_FEED_PATH,
  BLOG_PATH,
  servedLocales,
  switcherPathByLocale,
} from '@/lib/blog/paths';
import { blogLabels, isBlogNotFound, loadBlogRequest, loadBlogSidebar, type BlogRequest } from '@/lib/blog/page.server';
import { blogCardProductIds, blogEmbedIds, splitBlogBody, withCardSlots, type BlogBodySegment } from '@/lib/blog/body';
import { localizeBodyLinks } from '@/lib/blog/localizeBodyLinks';
import { buildBlogBreadcrumbLd, buildBlogPostingLd } from '@/lib/blog/jsonLd';
import type { PublicPost } from '@/lib/blog/types';
import { StoreImage } from '@/components/StoreImage';
import { BlogShell } from '@/components/blog/BlogShell';
import { BlogSidebar } from '@/components/blog/BlogSidebar';
import { BlogBreadcrumb } from '@/components/blog/BlogBreadcrumb';
import { BlogBody } from '@/components/blog/BlogBody';
import { BlogShare } from '@/components/blog/BlogShare';
import { BlogPostNav } from '@/components/blog/BlogPostNav';
import { BlogRelatedPosts, BlogRelatedProducts } from '@/components/blog/BlogRelated';
import { formatBlogDate } from '@/components/blog/format';

// One blog post (store app `blog`, M184; plans/blog/BLOG-DESIGN.md 6.1-6.5).
//
// Redirects (product M164 rules): a post requested with another locale's
// slug or another letter case gets one 308 to the slug of the served locale;
// a locale without a public translation gets a 307 to the post in the
// fallback locale (D5). Owner previews, market previews, review locales and
// focused stores keep the case rule only and render the fallback, noindex.

interface BlogPostProps {
  params: Promise<{ storeSlug: string; slug: string }>;
  searchParams: Promise<{ lang?: string; [key: string]: string | string[] | undefined }>;
}

const loadPostCached = cache(
  async (storeSlug: string, postSlug: string, locale: string, marketKey: string, marketPreview: boolean): Promise<PublicPost> => {
    const market = marketKey ? (marketPreview ? { key: marketKey, preview: true as const } : { key: marketKey }) : undefined;
    try {
      return await storefront.getBlogPost(storeSlug, postSlug, locale, market);
    } catch (err) {
      if (isBlogNotFound(err)) notFound();
      throw new StoreUnavailableError();
    }
  },
);

function loadPost(req: BlogRequest, postSlug: string): Promise<PublicPost> {
  return loadPostCached(req.storeSlug, postSlug, req.locale, req.marketKey?.key ?? '', req.marketKey?.preview === true);
}

/** A post the public would not get: an owner preview, a fallback-locale render, a market preview, a review locale or a preview token. */
async function isPreviewing(req: BlogRequest, post: PublicPost): Promise<boolean> {
  return (
    post.preview ||
    req.marketKey?.preview === true ||
    isReviewLocale(req.locale) ||
    Boolean(await getSingleReadPreviewToken(req.storeSlug))
  );
}

/** Public translations plus the served one (a draft preview has none public). */
function postTranslations(post: PublicPost): { locale: string; slug: string }[] {
  const rows = post.translations.map((t) => ({ locale: t.locale, slug: t.slug }));
  if (!rows.some((r) => r.locale === post.locale)) rows.push({ locale: post.locale, slug: post.slug });
  return rows;
}

function postAlternates(req: BlogRequest, post: PublicPost, noindex: boolean) {
  return blogPostAlternates({
    storeSlug: req.storeSlug,
    store: req.store,
    translations: noindex ? postTranslations(post) : post.translations,
    locale: post.locale,
    pathPrefix: post.locale === post.requested_locale ? req.pathPrefix : undefined,
    noindex,
  });
}

/** Absolute image of the post for Open Graph / JSON-LD: cover, else the first body image. */
function postImage(post: PublicPost): { url: string; alt: string | null } | null {
  if (post.cover?.url) return { url: resolveMediaUrl(post.cover.url), alt: post.cover.alt };
  if (post.first_image_url) return { url: resolveMediaUrl(post.first_image_url), alt: null };
  return null;
}

export async function generateMetadata({ params, searchParams }: BlogPostProps): Promise<Metadata> {
  const { storeSlug, slug: rawSlug } = await params;
  const { lang } = await searchParams;
  try {
    const req = await loadBlogRequest(storeSlug, lang, blogPostPath(rawSlug));
    const post = await loadPost(req, routeSlug(rawSlug));
    const previewing = (await isPreviewing(req, post)) || post.locale !== post.requested_locale;
    const noindex = previewing || req.noindex;
    const alternates = postAlternates(req, post, noindex);
    const title = post.meta_title || post.title;
    const description = collapseWhitespace(post.meta_desc) || collapseWhitespace(post.excerpt) || metaDescriptionFallback(post.body_html);
    const image = postImage(post);
    const og = buildStoreOpenGraph({
      title,
      description,
      url: alternates.canonical,
      image: image?.url,
      fallbackImage: ogFallbackImage(req.store, resolveMediaUrl),
      imageAlt: image?.alt ?? null,
      locale: post.locale,
      country: requestCountry(req.store.market, req.pathPrefix),
    });
    const origin = buildStoreOrigin(storeSlug, req.store.custom_domain || null, req.store.market);
    const blogTitle = post.blog.title || (await getTranslations({ locale: req.locale, namespace: 'blog' }))('title');
    return {
      title: `${title} — ${req.storeName}`.trim(),
      description,
      alternates: {
        ...alternates,
        types: { 'application/rss+xml': [{ url: storeLocalePath(origin, req.locale, req.primaryLocale, BLOG_FEED_PATH, req.pathPrefix), title: blogTitle }] },
      },
      robots: noindex ? { index: false, follow: false } : { 'max-image-preview': 'large' },
      openGraph: {
        ...og,
        type: 'article',
        publishedTime: post.published_at,
        modifiedTime: post.modified_at,
        ...(post.category ? { section: post.category.name } : {}),
        ...(post.tags.length ? { tags: post.tags.map((t) => t.name) } : {}),
      },
      twitter: buildTwitterMeta({ title, description, image: ogImageUrl(og.images?.[0]) }),
    };
  } catch {
    return {};
  }
}

export default async function BlogPostPage({ params, searchParams }: BlogPostProps) {
  const { storeSlug, slug: rawSlug } = await params;
  const query = await searchParams;
  const req = await loadBlogRequest(storeSlug, query.lang, blogPostPath(rawSlug));
  const [post, sidebarData, labels] = await Promise.all([
    loadPost(req, routeSlug(rawSlug)),
    loadBlogSidebar(req),
    blogLabels(req.locale),
  ]);
  const { t } = labels;
  const previewing = await isPreviewing(req, post);
  const allowRedirect = !previewing && !req.focus;

  // D5: no public translation in the requested locale.
  const fallbackRender = post.locale !== post.requested_locale;
  if (fallbackRender && allowRedirect) {
    const rest = { ...query };
    delete rest.lang;
    redirect(canonicalRedirectHref(blogPostPath(post.slug), rest, blogLocalePrefix(req.store, post.locale, req.pathCountry)));
  }
  if (!fallbackRender) {
    const target = blogSlugRedirect({
      rawSlug,
      servedSlug: post.slug,
      slugs: post.translations.map((tr) => tr.slug),
      allowLocaleRedirect: allowRedirect,
    });
    if (target) permanentRedirect(canonicalRedirectHref(blogPostPath(target), query, req.pathPrefix));
  }

  const blog = post.blog;
  const noindex = previewing || fallbackRender || req.noindex;
  const canonical = postAlternates(req, post, noindex).canonical;

  // Body: product embeds as live cards (related products first, at most 12
  // distinct per page), every other piece with its links resolved and
  // localized.
  const rewriter = await productLinkRewriter(storeSlug, req.store, post.locale);
  const rawSegments = splitBlogBody(post.body_html);
  const relatedIds = post.products.map((p) => p.id.toLowerCase());
  const cardIds = blogCardProductIds(relatedIds, blogEmbedIds(rawSegments));
  const [products, segments] = await Promise.all([
    preloadBlogProducts(storeSlug, cardIds, {
      locale: post.locale,
      fallbackLocale: blogFallbackLocale(req.store),
      marketRef: req.marketKey,
      refSlug: rewriter.refSlug,
    }),
    Promise.all(
      withCardSlots(rawSegments, new Set(cardIds)).map(async (seg): Promise<BlogBodySegment> =>
        seg.kind === 'html' ? { kind: 'html', html: localizeBodyLinks((await rewriter.html(seg.html, req.lp)) ?? '', req.lp) } : seg,
      ),
    ),
  ]);

  const commonT = await getTranslations({ locale: req.locale, namespace: 'common' });
  const blogTitle = blog.title || t('title');
  const origin = buildStoreOrigin(storeSlug, req.store.custom_domain || null, req.store.market);
  const abs = (path: string) => storeLocalePath(origin, req.locale, req.primaryLocale, path, req.pathPrefix);
  const crumbs = [
    { name: commonT('home'), path: '' },
    { name: blogTitle, path: BLOG_PATH },
    ...post.category_ancestors.map((c) => ({ name: c.name, path: blogCategoryPath(c.slug) })),
    ...(post.category ? [{ name: post.category.name, path: blogCategoryPath(post.category.slug) }] : []),
  ];
  const image = postImage(post);
  const storeName = storeBrandName(req.store) || req.storeName;
  const withLd = !noindex;
  const date = formatBlogDate(post.published_at, post.locale);
  const byline = post.author_name?.trim() || storeName;

  const sidebar =
    blog.sidebar_widgets.length > 0 ? (
      <BlogSidebar widgets={blog.sidebar_widgets} data={sidebarData} lp={req.lp} locale={req.locale} labels={labels.sidebar} />
    ) : undefined;

  return (
    <>
      {post.preview && <BlogPreviewBanner storeSlug={storeSlug} />}
      {/* Markets app: the switcher lands on the translated slug, or on the blog index. */}
      {req.store.market && (
        <MarketPathsRegistrar pathByLocale={switcherPathByLocale(blogPathByLocale(post.translations, blogPostPath), servedLocales(req.store))} />
      )}
      <BlogShell locale={req.locale} sidebar={sidebar}>
        {withLd && (
          <>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: ldJsonSafe(
                  buildBlogPostingLd({
                    canonical,
                    headline: post.title,
                    description: collapseWhitespace(post.meta_desc) || post.excerpt || null,
                    image: image?.url ?? ogFallbackImage(req.store, resolveMediaUrl) ?? null,
                    datePublished: post.published_at,
                    dateModified: post.modified_at,
                    authorName: post.author_name,
                    organizationId: organizationId(origin),
                    storeUrl: abs(''),
                    storeName,
                    inLanguage: post.locale,
                    section: post.category?.name ?? null,
                    keywords: post.tags.map((tag) => tag.name),
                  }),
                ),
              }}
            />
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: ldJsonSafe(
                  buildBlogBreadcrumbLd([...crumbs.map((c) => ({ name: c.name, url: abs(c.path) })), { name: post.title, url: canonical }]),
                ),
              }}
            />
          </>
        )}
        <article lang={post.locale} dir={post.locale === 'ar' ? 'rtl' : 'ltr'}>
          <BlogBreadcrumb
            label={t('breadcrumb')}
            items={[...crumbs.map((c) => ({ name: c.name, href: c.path ? blogHref(req.lp, c.path) : `${req.lp}/` })), { name: post.title }]}
          />
          <header className="mb-8">
            <h1 className="text-3xl font-bold leading-tight tracking-tight md:text-4xl">{post.title}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-gray-500">
              {blog.show_author && <span>{t('by', { name: byline })}</span>}
              {blog.show_author && date && <span aria-hidden="true">·</span>}
              {date && <time dateTime={post.published_at}>{date}</time>}
              {blog.show_reading_time && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{t('readingTime', { count: Math.max(1, post.reading_minutes) })}</span>
                </>
              )}
            </p>
          </header>
          {post.cover?.url && (
            <div className="relative mb-8 aspect-[16/9] w-full overflow-hidden rounded-lg bg-gray-100">
              <StoreImage
                src={resolveMediaUrl(post.cover.url)}
                alt={post.cover.alt ?? ''}
                fill
                priority
                className="object-cover"
                sizes="(max-width: 1024px) 100vw, 768px"
              />
            </div>
          )}
          <BlogBody
            segments={segments}
            products={products}
            storeSlug={storeSlug}
            lp={req.lp}
            locale={post.locale}
            currency={req.currency}
            viewLabel={t('viewProduct')}
          />
          {post.tags.length > 0 && (
            <div className="mt-8 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-gray-500">{t('tags')}:</span>
              <ul className="flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <li key={tag.slug}>
                    <Link href={blogHref(req.lp, blogTagPath(tag.slug))} rel="tag" className="rounded-full border border-gray-300 px-3 py-1 hover:bg-gray-50">
                      {tag.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {blog.show_share && !noindex && <BlogShare url={canonical} title={post.title} image={image?.url ?? null} />}
          <BlogPostNav previous={post.previous} next={post.next} lp={req.lp} labels={labels.nav} />
        </article>
        <BlogRelatedProducts ids={relatedIds} products={products} lp={req.lp} currency={req.currency} heading={t('relatedProducts')} />
        <BlogRelatedPosts
          posts={post.related_posts}
          lp={req.lp}
          locale={req.locale}
          heading={t('morePosts')}
          labels={labels.card}
          showReadingTime={blog.show_reading_time}
        />
      </BlogShell>
    </>
  );
}
