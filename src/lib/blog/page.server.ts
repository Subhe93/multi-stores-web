import 'server-only';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl } from '../api';
import { isDefinitiveNotFound, StoreUnavailableError } from '../apiAvailability';
import { isAppEnabled, type StorefrontApps } from '../storeApps';
import { redirectFocusedBrowsing, requestFocusedStorefront } from '../focusedStorefront.server';
import { getRequestMarket, getRequestNoindex, getRequestPathCountry, getRequestPathPrefix } from '../market.server';
import { pageLinkPrefix } from '../localePaths';
import type { MarketRoute } from '../market';
import type { BlogCardLabels } from '@/components/blog/BlogPostCard';
import type { BlogSidebarLabels } from '@/components/blog/BlogSidebar';
import type { BlogSidebarData } from './types';
import { buildStoreOrigin, storeLocalePath } from '../storeUrl';
import { organizationId, storeBrandName } from '../storeBrand';
import { blogLocalePrefix } from './paths';
import { blogLdIds, type BlogLdIds, type LdOrg } from './jsonLd';

// Shared request steps of the blog routes (M184, plans/blog/BLOG-DESIGN.md
// 6.1): the store payload (cached), the app switch (off = 404 for every
// blog path), the focused-storefront redirect (D12), the locale and the link
// prefix of the request.

/** The slice of the storefront store payload the blog routes read. */
export interface BlogStore {
  name?: string;
  currency?: string;
  custom_domain?: string | null;
  logo_url?: string | null;
  language_config?: { primary_locale?: string; secondary_locales?: string[] } | null;
  market?: MarketRoute | null;
  markets?: MarketRoute[];
  checkout?: unknown;
  theme?: { seo?: { brandName?: unknown } | null; translations?: Record<string, { name?: string }> } | null;
  apps?: StorefrontApps | null;
  /** M185: theme of the store (blog templates render through it). */
  theme_key?: string | null;
  theme_customizations?: unknown;
  /** M186: store lifecycle status ('LIVE' | 'DRAFT' | ...); missing on an older API. */
  status?: string;
}

export interface BlogRequest {
  storeSlug: string;
  store: BlogStore;
  /** Content locale of the page (URL locale, else the market default / store primary). */
  locale: string;
  primaryLocale: string;
  /** Link prefix of the request ('' / '/ar' / '/de-at'). */
  lp: string;
  pathPrefix: string | undefined;
  pathCountry: string | null;
  marketKey: Awaited<ReturnType<typeof getRequestMarket>>;
  noindex: boolean;
  /** M186 D7: the store is LIVE (a missing status from an older API counts as live). */
  storeLive: boolean;
  /** Focused storefront still rendering (owner preview / not LIVE): no locale redirects. */
  focus: boolean;
  currency: string;
  storeName: string;
}

/**
 * Resolves the request of a blog route or ends it: 404 when the app is off,
 * a 307 to the external site on a focused storefront (LIVE, not the owner's
 * preview). `storePath` is the locale-free path (`/blog`, `/blog/x`).
 */
export async function loadBlogRequest(storeSlug: string, lang: string | undefined, storePath: string): Promise<BlogRequest> {
  const marketKey = await getRequestMarket();
  let store: BlogStore | null;
  try {
    store = (await storefront.getStore(storeSlug, marketKey)) as BlogStore | null;
  } catch (err) {
    if (isDefinitiveNotFound(err)) notFound();
    throw new StoreUnavailableError();
  }
  if (!store || !isAppEnabled(store, 'blog')) notFound();
  await redirectFocusedBrowsing(storeSlug, storePath);
  const [pathPrefix, noindex, focused, pathCountry] = await Promise.all([
    getRequestPathPrefix(),
    getRequestNoindex(),
    requestFocusedStorefront(store.checkout),
    getRequestPathCountry(),
  ]);
  const primaryLocale = store.language_config?.primary_locale || store.market?.default_locale || 'en';
  const locale = lang || primaryLocale;
  return {
    storeSlug,
    store,
    locale,
    primaryLocale,
    lp: pageLinkPrefix(pathPrefix, lang),
    pathPrefix,
    pathCountry,
    marketKey,
    noindex,
    storeLive: !store.status || store.status === 'LIVE',
    focus: Boolean(focused),
    currency: store.currency || 'EUR',
    storeName: store.theme?.translations?.[locale]?.name || store.name || '',
  };
}

/**
 * M186 6.5: the absolute URL builders and the structured-data ids of a blog
 * request. `abs` = the served locale's URL of a store path; `absPrimary` =
 * the primary locale's (no locale prefix, same origin and market prefix),
 * the base of the one Person `@id` per author.
 */
export function blogLdContext(req: BlogRequest): {
  origin: string;
  abs: (path: string) => string;
  absPrimary: (path: string) => string;
  ids: BlogLdIds;
  org: LdOrg;
} {
  const origin = buildStoreOrigin(req.storeSlug, req.store.custom_domain || null, req.store.market);
  const abs = (path: string) => storeLocalePath(origin, req.locale, req.primaryLocale, path, req.pathPrefix);
  const primaryPrefix = req.pathPrefix !== undefined ? blogLocalePrefix(req.store, req.primaryLocale, req.pathCountry) : undefined;
  const absPrimary = (path: string) => storeLocalePath(origin, req.primaryLocale, req.primaryLocale, path, primaryPrefix);
  const logo = req.store.logo_url;
  return {
    origin,
    abs,
    absPrimary,
    ids: blogLdIds({ abs, absPrimary }),
    org: {
      id: organizationId(origin),
      name: storeBrandName(req.store) || req.storeName,
      origin,
      logoUrl: logo ? resolveMediaUrl(logo) : null,
    },
  };
}

/** Sidebar data, or null on any failure (the page renders without it). */
export async function loadBlogSidebar(req: BlogRequest): Promise<BlogSidebarData | null> {
  try {
    return await storefront.getBlogSidebar(req.storeSlug, req.locale, req.marketKey);
  } catch {
    return null;
  }
}

/** True for an API answer that means "this blog page does not exist". */
export function isBlogNotFound(err: unknown): boolean {
  return isDefinitiveNotFound(err);
}

/** Every label of the blog components in the page locale. */
export async function blogLabels(locale: string) {
  const t = await getTranslations({ locale, namespace: 'blog' });
  const card: BlogCardLabels = {
    readMore: t('readMore'),
    readMoreAbout: (title: string) => t('readMoreAbout', { title }),
    readingTime: (count: number) => t('readingTime', { count }),
  };
  const sidebar: BlogSidebarLabels = {
    sidebar: t('sidebar'),
    search: t('search'),
    searchLabel: t('searchLabel'),
    searchPlaceholder: t('searchPlaceholder'),
    searchSubmit: t('searchSubmit'),
    recentPosts: t('recentPosts'),
    categories: t('categories'),
    tagCloud: t('tagCloud'),
    tagCount: (name: string, count: number) => t('tagCount', { name, count }),
  };
  const pagination = {
    pagination: t('pagination'),
    previous: t('previous'),
    next: t('next'),
    page: (n: number) => t('page', { n }),
  };
  const nav = {
    postNavigation: t('postNavigation'),
    previous: t('previous'),
    next: t('next'),
    previousPost: (title: string) => t('previousPost', { title }),
    nextPost: (title: string) => t('nextPost', { title }),
  };
  return { t, card, sidebar, pagination, nav };
}
