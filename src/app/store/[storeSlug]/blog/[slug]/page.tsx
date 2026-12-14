import type { Metadata } from 'next';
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
import { storeBrandName } from '@/lib/storeBrand';
import { productLinkRewriter } from '@/lib/productLinkCanonical.server';
import { preloadBlogProducts } from '@/lib/preloadSections';
import { MarketPathsRegistrar } from '@/hooks/useMarket';
import { BlogPreviewBanner } from '@/components/layout/ProductPreview';
import {
  blogCategoryPath,
  blogFallbackLocale,
  blogLocalePrefix,
  blogPathByLocale,
  blogPostAlternates,
  blogPostPath,
  blogSlugRedirect,
  BLOG_FEED_PATH,
  BLOG_PATH,
  servedLocales,
  switcherPathByLocale,
} from '@/lib/blog/paths';
import { blogLabels, blogLdContext, isBlogNotFound, loadBlogRequest, loadBlogSidebar, type BlogRequest } from '@/lib/blog/page.server';
import { blogCardProductIds, blogEmbedIds, splitBlogBody, withCardSlots, type BlogBodySegment } from '@/lib/blog/body';
import { localizeBodyLinks } from '@/lib/blog/localizeBodyLinks';
import { blogLdAllowed, buildBlogPostGraph, ldAuthorOf, type LdAuthor, type LdImageInput } from '@/lib/blog/jsonLd';
import type { PublicPost } from '@/lib/blog/types';
import { blogPostContext, blogTemplateSections, BLOG_ARTICLE_SECTION_KEY } from '@/lib/blog/templateContext';
import { effectiveBlogToggles, readBlogArticleSettings } from '@/lib/blog/templateSettings';
import { blogTemplateNode, type PublishedBlogTemplate } from '@/lib/blog/templateRender.server';
import { readCreative } from '@/themes/creative/creativeAttrs';
import type { ThemeCustomizations } from '@/themes/types';
import { blogDir } from '@/components/blog/format';
import { BlogArticleSection } from '@/components/blog/sections/BlogArticleSection';
import { BLOG_ARTICLE_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

// One blog post (store app `blog`, M184; plans/blog/BLOG-DESIGN.md 6.1-6.5).
//
// Redirects (product M164 rules): a post requested with another locale's
// slug or another letter case gets one 308 to the slug of the served locale;
// a locale without a public translation gets a 307 to the post in the
// fallback locale (D5). Owner previews, market previews, review locales and
// focused stores keep the case rule only and render the fallback, noindex.
//
// M185: a published BLOG_POST_TEMPLATE renders its sections around the
// `blog-article` magic section; without one the route renders that same
// section with its defaults (the built-in page).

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

/** Absolute image of the post for Open Graph / JSON-LD: cover (with its known size), else the first body image. */
function postImage(post: PublicPost): { url: string; alt: string | null; width: number | null; height: number | null } | null {
  if (post.cover?.url) return { url: resolveMediaUrl(post.cover.url), alt: post.cover.alt, width: post.cover.width ?? null, height: post.cover.height ?? null };
  if (post.first_image_url) return { url: resolveMediaUrl(post.first_image_url), alt: null, width: null, height: null };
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
  const [post, sidebarData, labels, template] = await Promise.all([
    loadPost(req, routeSlug(rawSlug)),
    loadBlogSidebar(req),
    blogLabels(req.locale),
    // Published template; null when none is published or the read failed.
    storefront.getPublishedBlogTemplate(storeSlug, 'post').catch(() => null) as Promise<PublishedBlogTemplate>,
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
  const ld = blogLdContext(req);
  const abs = ld.abs;
  const crumbs = [
    { name: commonT('home'), path: '' },
    { name: blogTitle, path: BLOG_PATH },
    ...post.category_ancestors.map((c) => ({ name: c.name, path: blogCategoryPath(c.slug) })),
    ...(post.category ? [{ name: post.category.name, path: blogCategoryPath(post.category.slug) }] : []),
  ];
  const image = postImage(post);
  const storeName = storeBrandName(req.store) || req.storeName;
  // M186 D7: JSON-LD on public content of a LIVE store, also on noindex
  // hosts; never on previews or a fallback-locale render.
  const withLd = blogLdAllowed({ storeLive: req.storeLive, previewing, fallbackRender });
  const entity = post.author?.slug && post.author.name ? post.author : null;
  const byline = entity?.name || post.author_name?.trim() || storeName;

  const ctx = blogPostContext({
    post,
    lp: req.lp,
    byline,
    requestLocale: req.locale,
    segments,
    products,
    currency: req.currency,
    share: noindex ? null : { url: canonical, title: post.title, image: image?.url ?? null },
    sidebar: sidebarData,
    // The store's creative reading bar already tracks the page: no second bar.
    storeProgressBar: readCreative(req.store.theme_customizations as ThemeCustomizations | null | undefined)?.progress === true,
    labels: { home: commonT('home'), blogTitle },
  });
  const fallbackImage = ogFallbackImage(req.store, resolveMediaUrl);
  const ldImageOf: LdImageInput | null = image ? image : fallbackImage ? { url: fallbackImage } : null;
  const typed = post.author_name?.trim();
  const sections = blogTemplateSections(template?.snapshot?.sections, BLOG_ARTICLE_SECTION_KEY);
  // JSON-LD describes what the page shows: with the byline hidden (blog or
  // section toggle) the author is only a name; the Person url is set only
  // when the byline would link (the author page exists in this locale).
  const articleSettings = readBlogArticleSettings(sections?.find((s) => s.section_key === BLOG_ARTICLE_SECTION_KEY)?.settings);
  const authorShown = effectiveBlogToggles(blog, articleSettings).author;
  const entityLd = ldAuthorOf(entity, resolveMediaUrl);
  const ldAuthor: LdAuthor = !authorShown
    ? entity?.name || typed
      ? { kind: 'typed', name: (entity?.name || typed) as string }
      : null
    : entityLd
      ? { ...entityLd, linked: ctx.author?.href != null }
      : typed
        ? { kind: 'typed', name: typed }
        : null;
  const body = await blogTemplateNode({
    req,
    ctx,
    locale: post.locale,
    sections,
    Magic: BlogArticleSection,
    defaults: BLOG_ARTICLE_DEFAULT_SETTINGS,
    rewriter,
  });

  return (
    <>
      {post.preview && <BlogPreviewBanner storeSlug={storeSlug} />}
      {/* Markets app: the switcher lands on the translated slug, or on the blog index. */}
      {req.store.market && (
        <MarketPathsRegistrar pathByLocale={switcherPathByLocale(blogPathByLocale(post.translations, blogPostPath), servedLocales(req.store))} />
      )}
      <div data-blog-page="post" dir={blogDir(post.locale)} lang={post.locale}>
        {withLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: ldJsonSafe(
                buildBlogPostGraph({
                  ids: ld.ids,
                  org: ld.org,
                  inLanguage: post.locale,
                  blogName: blogTitle,
                  blogUrl: abs(BLOG_PATH),
                  postSlug: post.slug,
                  canonical,
                  headline: post.title,
                  description: collapseWhitespace(post.meta_desc) || collapseWhitespace(post.excerpt) || null,
                  image: ldImageOf,
                  datePublished: post.published_at,
                  dateModified: post.modified_at,
                  author: ldAuthor,
                  section: post.category?.name ?? null,
                  keywords: post.tags.map((tag) => tag.name),
                  bodyHtml: post.body_html,
                  crumbs: [...crumbs.map((c) => ({ name: c.name, url: abs(c.path) })), { name: post.title, url: canonical }],
                }),
              ),
            }}
          />
        )}
        {body}
      </div>
    </>
  );
}
