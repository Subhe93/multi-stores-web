import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl, getSingleReadPreviewToken } from '@/lib/api';
import { StoreUnavailableError } from '@/lib/apiAvailability';
import { buildStoreOrigin, storeLocalePath } from '@/lib/storeUrl';
import { isReviewLocale } from '@/lib/storeLocales';
import { canonicalRedirectHref } from '@/lib/slugRoute';
import { buildListingPager, listingPageCanonical, parseListingPage } from '@/lib/listingPageParam';
import { ldJsonSafe } from '@/lib/jsonld';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import { blogAlternates, BLOG_FEED_PATH, BLOG_PATH } from '@/lib/blog/paths';
import { blogLabels, blogLdContext, isBlogNotFound, loadBlogRequest, loadBlogSidebar, type BlogRequest } from '@/lib/blog/page.server';
import { BLOG_SEARCH_MAX_PAGE, normalizeBlogSearch, withoutPage } from '@/lib/blog/query';
import { blogLdAllowed, buildBlogIndexGraph, ldCardOf } from '@/lib/blog/jsonLd';
import type { PublicCategory, PublicPostList } from '@/lib/blog/types';
import { blogListingContext, blogTemplateSections, BLOG_LISTING_SECTION_KEY } from '@/lib/blog/templateContext';
import { blogTemplateNode, type PublishedBlogTemplate } from '@/lib/blog/templateRender.server';
import { blogDir } from '@/components/blog/format';
import { BlogListingSection } from '@/components/blog/sections/BlogListingSection';
import { BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

// Blog index and search results (store app `blog`, M184; plans/blog/
// BLOG-DESIGN.md 6.1). `/blog` lists the posts of the request locale, the
// sticky posts first on page 1 (D15); `/blog?s=<q>` lists search results
// (noindex, no canonical, never cached by Next, D21).
//
// M185: a published BLOG_INDEX_TEMPLATE renders its sections around the
// `blog-listing` magic section (also on search results); without one the
// route renders that same section with its defaults (the built-in page).

interface BlogIndexProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ lang?: string; page?: string | string[]; s?: string | string[]; [key: string]: string | string[] | undefined }>;
}

type IndexData = { list: PublicPostList; categories: PublicCategory[]; search: string; page: number };

// Deduped per request (metadata + page) on primitive keys.
const loadIndexCached = cache(
  async (storeSlug: string, locale: string, marketKey: string, marketPreview: boolean, search: string, page: number): Promise<IndexData> => {
    const market = marketKey ? (marketPreview ? { key: marketKey, preview: true as const } : { key: marketKey }) : undefined;
    let list: PublicPostList;
    let categories: PublicCategory[] = [];
    try {
      if (search) {
        list = await storefront.searchBlogPosts(storeSlug, { locale, s: search, page }, market);
      } else {
        // `sticky=1` on every page: featured posts come first on page 1 and
        // are left out of the normal list on every page (D15).
        [list, categories] = await Promise.all([
          storefront.getBlogPosts(storeSlug, { locale, page, sticky: true }, market),
          page === 1 ? storefront.getBlogCategories(storeSlug, locale, market).catch(() => []) : Promise.resolve([]),
        ]);
      }
    } catch (err) {
      if (isBlogNotFound(err)) notFound();
      throw new StoreUnavailableError();
    }
    return { list, categories, search, page };
  },
);

/** The list of the request: search results or the index. */
function loadIndex(req: BlogRequest, search: string, page: number): Promise<IndexData> {
  return loadIndexCached(req.storeSlug, req.locale, req.marketKey?.key ?? '', req.marketKey?.preview === true, search, page);
}

/** A list the public would not get: a market preview, a review locale or a preview token (M186 D7). */
async function isPreviewing(req: BlogRequest): Promise<boolean> {
  return req.marketKey?.preview === true || isReviewLocale(req.locale) || Boolean(await getSingleReadPreviewToken(req.storeSlug));
}

function pageOf(query: Awaited<BlogIndexProps['searchParams']>): number {
  const p = parseListingPage(query.page as string | undefined);
  return 'page' in p ? p.page : 1;
}

export async function generateMetadata({ params, searchParams }: BlogIndexProps): Promise<Metadata> {
  const { storeSlug } = await params;
  const query = await searchParams;
  try {
    const req = await loadBlogRequest(storeSlug, query.lang, BLOG_PATH);
    const search = normalizeBlogSearch(query.s);
    const page = pageOf(query);
    const { list } = await loadIndex(req, search, page);
    const { t } = await blogLabels(req.locale);
    const blogTitle = list.blog.title || t('title');
    const suffix = page > 1 ? ` - ${t('pageN', { n: page })}` : '';
    if (search) {
      // Search results: noindex, no canonical, no hreflang.
      return { title: `${t('searchTitle', { q: search })}${suffix} — ${req.storeName}`, robots: { index: false, follow: true } };
    }
    const empty = list.total === 0 && list.sticky.length === 0;
    const alternates = blogAlternates({
      storeSlug,
      store: req.store,
      locale: req.locale,
      locales: list.index_locales,
      path: BLOG_PATH,
      pathPrefix: req.pathPrefix,
      noindex: req.noindex,
    });
    if (page > 1) {
      alternates.canonical = listingPageCanonical(alternates.canonical, page);
      alternates.languages = {};
    }
    const title = `${blogTitle}${suffix} — ${req.storeName}`.trim();
    const description = list.blog.description ? `${list.blog.description}${suffix}` : undefined;
    const origin = buildStoreOrigin(storeSlug, req.store.custom_domain || null, req.store.market);
    return {
      title,
      description,
      alternates: {
        ...alternates,
        types: { 'application/rss+xml': [{ url: storeLocalePath(origin, req.locale, req.primaryLocale, BLOG_FEED_PATH, req.pathPrefix), title: blogTitle }] },
      },
      ...(empty ? { robots: { index: false, follow: true } } : {}),
      openGraph: buildStoreOpenGraph({
        title,
        description,
        url: alternates.canonical,
        fallbackImage: ogFallbackImage(req.store, resolveMediaUrl),
        locale: req.locale,
        country: requestCountry(req.store.market, req.pathPrefix),
      }),
    };
  } catch {
    return {};
  }
}

export default async function BlogIndexPage({ params, searchParams }: BlogIndexProps) {
  const { storeSlug } = await params;
  const query = await searchParams;
  const req = await loadBlogRequest(storeSlug, query.lang, BLOG_PATH);

  // `?s=` with nothing to search: the plain index.
  const search = normalizeBlogSearch(query.s);
  if (query.s !== undefined && !search) {
    permanentRedirect(canonicalRedirectHref(BLOG_PATH, { lang: query.lang }, req.pathPrefix));
  }
  // Non-canonical `page` values: one 308 to the URL without it (`s` kept).
  const pageParam = parseListingPage(query.page as string | undefined);
  if ('redirect' in pageParam) permanentRedirect(canonicalRedirectHref(BLOG_PATH, withoutPage(query), req.pathPrefix));
  const page = pageParam.page;
  if (search && page > BLOG_SEARCH_MAX_PAGE) notFound();

  const [{ list, categories }, sidebarData, labels, template, previewing] = await Promise.all([
    loadIndex(req, search, page),
    loadBlogSidebar(req),
    blogLabels(req.locale),
    // Published template; null when none is published or the read failed.
    storefront.getPublishedBlogTemplate(storeSlug, 'index').catch(() => null) as Promise<PublishedBlogTemplate>,
    isPreviewing(req),
  ]);
  const { t } = labels;
  // A page past the end is a 404 (the last page moves as posts come and go).
  if (page > 1 && page > list.total_pages) notFound();

  const blog = list.blog;
  const blogTitle = blog.title || t('title');
  const base = { path: `${req.lp}${BLOG_PATH}`, query: search ? new URLSearchParams({ s: search }).toString() : '' };
  const pager = buildListingPager(base, page, page, Math.max(1, list.total_pages));

  // M186 D7: JSON-LD on the public index of a LIVE store, also on noindex
  // hosts and on an empty blog (its Blog node without posts); never on
  // search results or previews.
  const withLd = blogLdAllowed({ storeLive: req.storeLive, previewing, search: Boolean(search) });
  const ld = blogLdContext(req);
  const abs = ld.abs;
  const indexUrl = blogAlternates({
    storeSlug,
    store: req.store,
    locale: req.locale,
    locales: list.index_locales,
    path: BLOG_PATH,
    pathPrefix: req.pathPrefix,
    noindex: req.noindex,
  }).canonical;
  const commonT = await getTranslations({ locale: req.locale, namespace: 'common' });

  const ctx = blogListingContext({
    mode: search ? 'search' : 'index',
    locale: req.locale,
    lp: req.lp,
    list,
    categories,
    page,
    pager,
    search,
    sidebar: sidebarData,
    labels: { home: commonT('home'), blogTitle, allPosts: t('allPosts') },
  });
  const sections = blogTemplateSections(template?.snapshot?.sections, BLOG_LISTING_SECTION_KEY, { firstPageOnly: page > 1 || Boolean(search) });
  const body = await blogTemplateNode({
    req,
    ctx,
    locale: req.locale,
    sections,
    Magic: BlogListingSection,
    defaults: BLOG_LISTING_DEFAULT_SETTINGS,
  });

  return (
    <div data-blog-page="index" dir={blogDir(req.locale)} lang={req.locale}>
      {withLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: ldJsonSafe(
              buildBlogIndexGraph({
                ids: ld.ids,
                org: ld.org,
                inLanguage: req.locale,
                blogName: blogTitle,
                blogUrl: indexUrl,
                page,
                description: blog.description,
                posts: [...list.sticky, ...list.items].map((p) => ldCardOf(p, resolveMediaUrl)),
                crumbs: [
                  { name: commonT('home'), url: abs('') },
                  { name: blogTitle, url: page > 1 ? listingPageCanonical(indexUrl, page) : indexUrl },
                ],
              }),
            ),
          }}
        />
      )}
      {body}
    </div>
  );
}
