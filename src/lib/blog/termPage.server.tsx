import 'server-only';
import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, getSingleReadPreviewToken, resolveMediaUrl } from '../api';
import { StoreUnavailableError } from '../apiAvailability';
import { buildStoreOrigin, storeLocalePath } from '../storeUrl';
import { canonicalRedirectHref, routeSlug } from '../slugRoute';
import { buildListingPager, listingPageCanonical, parseListingPage } from '../listingPageParam';
import { ldJsonSafe } from '../jsonld';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '../storeOpenGraph';
import { isReviewLocale } from '../storeLocales';
import { MarketPathsRegistrar } from '@/hooks/useMarket';
import { blogDir } from '@/components/blog/format';
import { BlogListingSection } from '@/components/blog/sections/BlogListingSection';
import { BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';
import {
  blogAlternates,
  blogAuthorPath,
  blogCategoryPath,
  blogHref,
  blogPathByLocale,
  blogSlugRedirect,
  blogTagPath,
  BLOG_FEED_PATH,
  BLOG_PATH,
  servedLocales,
  switcherPathByLocale,
} from './paths';
import { blogLabels, blogLdContext, isBlogNotFound, loadBlogRequest, loadBlogSidebar, type BlogRequest } from './page.server';
import { withoutPage } from './query';
import { blogLdAllowed, buildBlogArchiveGraph, buildBlogAuthorGraph, ldAuthorOf, ldCardOf } from './jsonLd';
import type { PublicAuthor, PublicCategory, PublicPostList, PublicTerm } from './types';
import { blogListingContext, blogTemplateSections, BLOG_LISTING_SECTION_KEY } from './templateContext';
import { blogTemplateNode, type PublishedBlogTemplate } from './templateRender.server';

// Category and tag archives (M184, plans/blog/BLOG-DESIGN.md D18, D19, 6.1):
// posts of the term in the request locale (a category with its
// sub-categories), newest first, paginated; the description and meta on page
// 1; indexable while the term has public posts (else the API answers 404).
// A slug of another locale (or another letter case) gets one 308 to the
// term's slug in the served locale, never for previews, review locales or
// focused stores (case rule only there).
//
// M185: a published BLOG_CATEGORY_TEMPLATE / BLOG_TAG_TEMPLATE renders its
// sections around the `blog-listing` magic section; without one the route
// renders that same section with its defaults (the built-in page).
//
// M186 (plans/blog/M186-BLOG-AUTHORS-SCHEMA-DESIGN.md 6.1): the author
// archive `/blog/author/<slug>` is the third kind (BLOG_AUTHOR_TEMPLATE, one
// slug per author in every locale, 404 while the author has no public post
// in the locale); JSON-LD = one graph per page, also on noindex hosts (D7).

export type TermKind = 'category' | 'tag' | 'author';

export interface TermProps {
  params: Promise<{ storeSlug: string; slug: string }>;
  searchParams: Promise<{ lang?: string; page?: string | string[]; [key: string]: string | string[] | undefined }>;
}

const termPath = (kind: TermKind, slug: string) =>
  kind === 'category' ? blogCategoryPath(slug) : kind === 'tag' ? blogTagPath(slug) : blogAuthorPath(slug);

const termFilter = (kind: TermKind, termSlug: string) =>
  kind === 'category' ? { category: termSlug } : kind === 'tag' ? { tag: termSlug } : { author: termSlug };

const loadTermCached = cache(
  async (kind: TermKind, storeSlug: string, termSlug: string, locale: string, page: number, marketKey: string, marketPreview: boolean): Promise<PublicPostList> => {
    const market = marketKey ? (marketPreview ? { key: marketKey, preview: true as const } : { key: marketKey }) : undefined;
    try {
      return await storefront.getBlogPosts(storeSlug, { locale, page, ...termFilter(kind, termSlug) }, market);
    } catch (err) {
      if (isBlogNotFound(err)) notFound();
      throw new StoreUnavailableError();
    }
  },
);

function loadTerm(kind: TermKind, req: BlogRequest, termSlug: string, page: number): Promise<PublicPostList> {
  return loadTermCached(kind, req.storeSlug, termSlug, req.locale, page, req.marketKey?.key ?? '', req.marketKey?.preview === true);
}

/** The author of an author archive; 404 when the API sent none. */
function authorOf(list: PublicPostList): PublicAuthor {
  if (!list.author?.slug) notFound();
  return list.author;
}

function termOf(kind: TermKind, list: PublicPostList): PublicTerm {
  if (kind === 'author') {
    const a = authorOf(list);
    // One slug in every locale with posts (D2).
    return { id: a.id, slug: a.slug, name: a.name, description: a.bio, meta_title: null, meta_desc: null, translations: a.translations ?? [], ancestors: [] };
  }
  const term = kind === 'category' ? list.category : list.tag;
  if (!term) notFound();
  return term;
}

/** Document title head of an archive (also the ProfilePage `name`). */
function termHead(kind: TermKind, term: PublicTerm, t: (key: string, values?: Record<string, string | number>) => string): string {
  if (term.meta_title) return term.meta_title;
  return t(kind === 'category' ? 'categoryTitle' : kind === 'tag' ? 'tagTitle' : 'authorTitle', { name: term.name });
}

/** Whitespace collapsed; '' for none. */
function collapse(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

async function isPreviewing(req: BlogRequest): Promise<boolean> {
  return req.marketKey?.preview === true || isReviewLocale(req.locale) || Boolean(await getSingleReadPreviewToken(req.storeSlug));
}

function termAlternates(kind: TermKind, req: BlogRequest, term: PublicTerm, noindex: boolean) {
  const pathByLocale = blogPathByLocale(term.translations, (slug) => termPath(kind, slug));
  // The served locale always has its own path (the canonical).
  pathByLocale[req.locale] = termPath(kind, term.slug);
  return blogAlternates({
    storeSlug: req.storeSlug,
    store: req.store,
    locale: req.locale,
    locales: Object.keys(pathByLocale),
    pathByLocale,
    pathPrefix: req.pathPrefix,
    noindex,
  });
}

export async function termMetadata(kind: TermKind, { params, searchParams }: TermProps): Promise<Metadata> {
  const { storeSlug, slug: rawSlug } = await params;
  const query = await searchParams;
  try {
    const req = await loadBlogRequest(storeSlug, query.lang, termPath(kind, rawSlug));
    const p = parseListingPage(query.page as string | undefined);
    const page = 'page' in p ? p.page : 1;
    const list = await loadTerm(kind, req, routeSlug(rawSlug), page);
    const term = termOf(kind, list);
    const { t } = await blogLabels(req.locale);
    const noindex = req.noindex || (await isPreviewing(req));
    const alternates = termAlternates(kind, req, term, noindex);
    const suffix = page > 1 ? ` - ${t('pageN', { n: page })}` : '';
    if (page > 1) {
      alternates.canonical = listingPageCanonical(alternates.canonical, page);
      alternates.languages = {};
    }
    const head = termHead(kind, term, t);
    const title = `${head}${suffix} — ${req.storeName}`.trim();
    const fallbackDescription = t(kind === 'author' ? 'authorDescriptionFallback' : 'termDescriptionFallback', { name: term.name });
    const description = `${term.meta_desc || collapse(term.description) || fallbackDescription}${suffix}`;
    const origin = buildStoreOrigin(storeSlug, req.store.custom_domain || null, req.store.market);
    const author = kind === 'author' ? list.author : null;
    const og = buildStoreOpenGraph({
      title,
      description,
      url: alternates.canonical,
      image: author?.avatar?.url ? resolveMediaUrl(author.avatar.url) : undefined,
      fallbackImage: ogFallbackImage(req.store, resolveMediaUrl),
      locale: req.locale,
      country: requestCountry(req.store.market, req.pathPrefix),
    });
    return {
      title,
      description,
      alternates: {
        ...alternates,
        types: {
          'application/rss+xml': [
            { url: storeLocalePath(origin, req.locale, req.primaryLocale, BLOG_FEED_PATH, req.pathPrefix), title: list.blog.title || t('title') },
          ],
        },
      },
      // M186: the author page is a profile.
      openGraph: author ? { ...og, type: 'profile' } : og,
    };
  } catch {
    return {};
  }
}

export async function TermArchivePage({ kind, props }: { kind: TermKind; props: TermProps }) {
  const { storeSlug, slug: rawSlug } = await props.params;
  const query = await props.searchParams;
  const req = await loadBlogRequest(storeSlug, query.lang, termPath(kind, rawSlug));
  const pageParam = parseListingPage(query.page as string | undefined);
  if ('redirect' in pageParam) permanentRedirect(canonicalRedirectHref(termPath(kind, rawSlug), withoutPage(query), req.pathPrefix));
  const page = pageParam.page;

  const [list, sidebarData, labels, previewing, template, categories] = await Promise.all([
    loadTerm(kind, req, routeSlug(rawSlug), page),
    loadBlogSidebar(req),
    blogLabels(req.locale),
    isPreviewing(req),
    // Published template; null when none is published or the read failed.
    storefront.getPublishedBlogTemplate(storeSlug, kind).catch(() => null) as Promise<PublishedBlogTemplate>,
    // Category page 1: the children chips (cached, store tag).
    kind === 'category' && page === 1
      ? (storefront.getBlogCategories(storeSlug, req.locale, req.marketKey).catch(() => []) as Promise<PublicCategory[]>)
      : Promise.resolve([] as PublicCategory[]),
  ]);
  const term = termOf(kind, list);
  // Authors carry one slug: only the letter-case rule can fire.
  const target = blogSlugRedirect({
    rawSlug,
    servedSlug: term.slug,
    slugs: term.translations.map((tr) => tr.slug),
    allowLocaleRedirect: !previewing && !req.focus,
  });
  if (target) permanentRedirect(canonicalRedirectHref(termPath(kind, target), query, req.pathPrefix));
  if (page > 1 && page > list.total_pages) notFound();

  const { t } = labels;
  const blog = list.blog;
  const blogTitle = blog.title || t('title');
  const noindex = req.noindex || previewing;
  const canonical = termAlternates(kind, req, term, noindex).canonical;
  const ownPath = termPath(kind, term.slug);
  const pager = buildListingPager({ path: blogHref(req.lp, ownPath), query: '' }, page, page, Math.max(1, list.total_pages));
  const commonT = await getTranslations({ locale: req.locale, namespace: 'common' });
  const ld = blogLdContext(req);
  const abs = ld.abs;
  const crumbs = [
    { name: commonT('home'), path: '' },
    { name: blogTitle, path: BLOG_PATH },
    ...term.ancestors.map((a) => ({ name: a.name, path: blogCategoryPath(a.slug) })),
  ];
  const termPaths = blogPathByLocale(term.translations, (slug) => termPath(kind, slug));

  const ctx = blogListingContext({
    mode: kind,
    locale: req.locale,
    lp: req.lp,
    list,
    categories: Array.isArray(categories) ? categories : [],
    page,
    pager,
    search: '',
    sidebar: sidebarData,
    labels: { home: commonT('home'), blogTitle, allPosts: t('allPosts') },
  });
  const sections = blogTemplateSections(template?.snapshot?.sections, BLOG_LISTING_SECTION_KEY, { firstPageOnly: page > 1 });
  const body = await blogTemplateNode({
    req,
    ctx,
    locale: req.locale,
    sections,
    Magic: BlogListingSection,
    defaults: BLOG_LISTING_DEFAULT_SETTINGS,
  });

  // M186 D7: one graph, on public content of a LIVE store (also on noindex hosts).
  const withLd = blogLdAllowed({ storeLive: req.storeLive, previewing });
  const pageUrl = page > 1 ? listingPageCanonical(canonical, page) : canonical;
  const ldCrumbs = [...crumbs.map((c) => ({ name: c.name, url: abs(c.path) })), { name: term.name, url: pageUrl }];
  const ldBase = { ids: ld.ids, org: ld.org, inLanguage: req.locale, blogName: blogTitle, blogUrl: abs(BLOG_PATH) };
  const ldAuthor = kind === 'author' ? ldAuthorOf(list.author, resolveMediaUrl) : null;
  const graph = !withLd
    ? null
    : ldAuthor
      ? buildBlogAuthorGraph({
          ...ldBase,
          page,
          url: pageUrl,
          name: termHead(kind, term, t),
          author: ldAuthor,
          dateCreated: list.author?.created_at ?? null,
          dateModified: list.author?.updated_at ?? null,
          posts: list.items.map((p) => ldCardOf(p, resolveMediaUrl)),
          crumbs: ldCrumbs,
        })
      : buildBlogArchiveGraph({
          ...ldBase,
          path: ownPath,
          page,
          url: pageUrl,
          name: term.name,
          description: page === 1 ? collapse(term.description) || null : null,
          posts: list.items,
          limit: list.limit,
          crumbs: ldCrumbs,
        });

  return (
    <>
      {req.store.market && <MarketPathsRegistrar pathByLocale={switcherPathByLocale(termPaths, servedLocales(req.store))} />}
      <div data-blog-page={kind} dir={blogDir(req.locale)} lang={req.locale}>
        {withLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJsonSafe(graph) }} />
        )}
        {body}
      </div>
    </>
  );
}
