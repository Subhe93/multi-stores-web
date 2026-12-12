import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { StoreUnavailableError } from '@/lib/apiAvailability';
import { buildStoreOrigin, storeLocalePath } from '@/lib/storeUrl';
import { canonicalRedirectHref } from '@/lib/slugRoute';
import { buildListingPager, listingPageCanonical, parseListingPage } from '@/lib/listingPageParam';
import { ldJsonSafe } from '@/lib/jsonld';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import { blogAlternates, blogPostPath, BLOG_FEED_PATH, BLOG_PATH } from '@/lib/blog/paths';
import { blogLabels, isBlogNotFound, loadBlogRequest, loadBlogSidebar, type BlogRequest } from '@/lib/blog/page.server';
import { BLOG_SEARCH_MAX_PAGE, normalizeBlogSearch, withoutPage } from '@/lib/blog/query';
import { buildBlogBreadcrumbLd, buildBlogLd } from '@/lib/blog/jsonLd';
import type { PublicCategory, PublicPostList } from '@/lib/blog/types';
import { BlogShell } from '@/components/blog/BlogShell';
import { BlogListView } from '@/components/blog/BlogListView';
import { BlogSidebar } from '@/components/blog/BlogSidebar';
import { BlogSearchForm } from '@/components/blog/BlogSearchForm';

// Blog index and search results (store app `blog`, M184; plans/blog/
// BLOG-DESIGN.md 6.1). `/blog` lists the posts of the request locale, the
// sticky posts first on page 1 (D15); `/blog?s=<q>` lists search results
// (noindex, no canonical, never cached by Next, D21).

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

  const [{ list, categories }, sidebarData, labels] = await Promise.all([
    loadIndex(req, search, page),
    loadBlogSidebar(req),
    blogLabels(req.locale),
  ]);
  const { t } = labels;
  // A page past the end is a 404 (the last page moves as posts come and go).
  if (page > 1 && page > list.total_pages) notFound();

  const blog = list.blog;
  const blogTitle = blog.title || t('title');
  const base = { path: `${req.lp}${BLOG_PATH}`, query: search ? new URLSearchParams({ s: search }).toString() : '' };
  const pager = buildListingPager(base, page, page, Math.max(1, list.total_pages));
  const empty = list.total === 0 && list.sticky.length === 0;

  // JSON-LD: the index only (never search, preview or a noindex request).
  const withLd = !search && !empty && !req.noindex;
  const origin = buildStoreOrigin(storeSlug, req.store.custom_domain || null, req.store.market);
  const abs = (path: string) => storeLocalePath(origin, req.locale, req.primaryLocale, path, req.pathPrefix);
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

  const sidebar =
    blog.sidebar_widgets.length > 0 ? (
      <BlogSidebar widgets={blog.sidebar_widgets} data={sidebarData} lp={req.lp} locale={req.locale} labels={labels.sidebar} searchValue={search} />
    ) : undefined;

  return (
    <BlogShell locale={req.locale} sidebar={sidebar}>
      {withLd && (
        <>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: ldJsonSafe(
                buildBlogLd({
                  name: blogTitle,
                  url: indexUrl,
                  description: blog.description,
                  inLanguage: req.locale,
                  posts: [...list.sticky, ...list.items].map((p) => ({
                    headline: p.title,
                    url: abs(blogPostPath(p.slug)),
                    datePublished: p.published_at,
                  })),
                }),
              ),
            }}
          />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: ldJsonSafe(
                buildBlogBreadcrumbLd([
                  { name: commonT('home'), url: abs('') },
                  { name: blogTitle, url: indexUrl },
                ]),
              ),
            }}
          />
        </>
      )}
      {search ? (
        <BlogListView
          heading={t('searchTitle', { q: search })}
          before={
            <div className="mb-8 space-y-4">
              <p role="status" className="text-sm text-gray-600">
                {t('searchCount', { count: list.total })}
              </p>
            </div>
          }
          items={list.items}
          pager={pager}
          lp={req.lp}
          locale={req.locale}
          cardLabels={labels.card}
          paginationLabels={labels.pagination}
          showReadingTime={blog.show_reading_time}
          empty={
            <div className="max-w-xl space-y-4">
              <p>{t('noResults')}</p>
              <BlogSearchForm lp={req.lp} id="results" defaultValue={search} labels={labels.sidebar} />
            </div>
          }
        />
      ) : (
        <BlogListView
          heading={blogTitle}
          description={page === 1 ? blog.description : null}
          sticky={page === 1 ? list.sticky : []}
          items={list.items}
          pager={pager}
          lp={req.lp}
          locale={req.locale}
          cardLabels={labels.card}
          paginationLabels={labels.pagination}
          showReadingTime={blog.show_reading_time}
          categories={page === 1 ? categories : undefined}
          categoriesLabel={t('categories')}
          empty={<p className="text-gray-600">{t('empty')}</p>}
        />
      )}
    </BlogShell>
  );
}
