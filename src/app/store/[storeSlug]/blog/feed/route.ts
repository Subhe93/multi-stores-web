import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { loadGatedStore, type GatedStore } from '@/lib/storeGate.server';
import type { StoreGateFields } from '@/lib/storeGate';
import { isAppEnabled } from '@/lib/storeApps';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import { focusedStorefront } from '@/lib/focusedStorefront';
import { requestMarketRef, requestNoindex, requestPathPrefix } from '@/lib/market';
import { buildStoreOrigin, storeLocalePath } from '@/lib/storeUrl';
import { storeBrandName } from '@/lib/storeBrand';
import { storeLocales } from '@/i18n/config';
import { isLocaleNotServed } from '@/lib/storeLocales';
import { blogLocalePrefix, blogPostPath, BLOG_FEED_PATH, BLOG_PATH } from '@/lib/blog/paths';
import { buildBlogRss, type RssItem } from '@/lib/blog/rss';
import type { BlogStore } from '@/lib/blog/page.server';
import type { PublicPostList } from '@/lib/blog/types';

// RSS 2.0 of the store blog (M184, plans/blog/BLOG-DESIGN.md 6.6): the 20
// newest public posts of the request locale (`/blog/feed`, `/ar/blog/feed`;
// no dot in the path, the proxy rewrites it like any page).
//
//  - app off, focused storefront, unknown store: 404;
//  - a store that is not LIVE: 404 for the public; the owner's preview gets
//    the feed with `Cache-Control: private, no-store`;
//  - a request the proxy flags noindex: an empty channel (200);
//  - otherwise `public, s-maxage=900, stale-while-revalidate=3600`.
// Absolute links use the request's store origin (custom domain / market
// host); images keep the media origin like every other absolute image URL.

interface RouteCtx {
  params: Promise<{ storeSlug: string }>;
}

const FEED_SIZE = 20;

type FeedStore = BlogStore & StoreGateFields;

function notFoundResponse(): Response {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(req: Request, ctx: RouteCtx): Promise<Response> {
  const { storeSlug } = await ctx.params;
  const url = new URL(req.url);
  const langParam = url.searchParams.get('lang');
  const market = requestMarketRef(req.headers);
  const pathPrefix = requestPathPrefix(req.headers);

  let gated: GatedStore<FeedStore>;
  try {
    gated = await loadGatedStore<FeedStore>(storeSlug, market);
  } catch {
    return notFoundResponse();
  }
  const { store } = gated;
  if (gated.gate !== 'live' && !gated.preview) return notFoundResponse();
  if (!isAppEnabled(store, 'blog')) return notFoundResponse();
  if (focusedStorefront(normalizeCheckoutSettings(store.checkout), req.headers.get('host'))) return notFoundResponse();

  // A store-only locale (`ku`) the store has not enabled: 404 like its pages.
  if (isLocaleNotServed(langParam, store)) return notFoundResponse();

  const primaryLocale = store.language_config?.primary_locale || store.market?.default_locale || 'en';
  const requested = langParam && (storeLocales as readonly string[]).includes(langParam) ? langParam : primaryLocale;
  const cacheControl = gated.preview ? 'private, no-store' : 'public, s-maxage=900, stale-while-revalidate=3600';

  let list: PublicPostList | null = null;
  if (!requestNoindex(req.headers)) {
    try {
      list = await storefront.getBlogPosts(storeSlug, { locale: requested, limit: FEED_SIZE }, market);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (typeof status === 'number' && status >= 400 && status < 500) return notFoundResponse();
      return new Response('Unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' } });
    }
  }

  // The API answers a locale it does not serve with its fallback locale: the
  // channel language, labels and links follow the posts it returned, so no
  // item links a URL prefix whose page would not show that post.
  const locale = list?.locale || requested;
  const prefix = locale === requested ? pathPrefix : blogLocalePrefix(store, locale);
  const t = await getTranslations({ locale, namespace: 'blog' });
  const origin = buildStoreOrigin(storeSlug, store.custom_domain || null, store.market);
  const abs = (path: string) => storeLocalePath(origin, locale, primaryLocale, path, prefix);
  const storeName = store.theme?.translations?.[locale]?.name || store.name || '';
  const title = list?.blog.title || t('rssTitle', { name: storeName });

  const items: RssItem[] = (list?.items ?? []).map((p) => ({
    title: p.title,
    link: abs(blogPostPath(p.slug)),
    published_at: p.published_at,
    description: p.excerpt,
    categories: p.category ? [p.category.name] : [],
    image: p.cover?.url ? resolveMediaUrl(p.cover.url) : null,
    // M186: the author (entity or typed name), else the store.
    creator: p.author?.name?.trim() || storeBrandName(store) || storeName,
  }));

  const xml = buildBlogRss({
    title,
    link: abs(BLOG_PATH),
    self: abs(BLOG_FEED_PATH),
    description: list?.blog.description || title,
    language: locale,
    items,
  });
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': cacheControl,
    },
  });
}
