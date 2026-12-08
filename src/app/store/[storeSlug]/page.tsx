import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { storefront, resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { collectionHref } from '@/lib/collectionPath';
import { buildTwitterMeta, ldJsonSafe } from '@/lib/jsonld';
import { buildHomeJsonLd } from '@/lib/pageJsonLd';
import { Truck, RefreshCw, ShieldCheck, Star, ArrowRight, ChevronRight, FolderTree } from 'lucide-react';
import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { toCardExtras, type CardSourceRow } from '@/lib/productCard/model';
import { cardQuery, readProductCard, unpagedLimitQuery } from '@/lib/productCard/settings';
import { resolveTheme } from '@/themes/registry';
import { SectionRenderer } from '@/themes/SectionRenderer';
import { storeMotionOf } from '@/themes/creative/creativeAttrs';
import { MotionText } from '@/themes/creative/primitives/Motion';
import { hover, item, stagger, surface, type MotionProp } from '@/themes/creative/recipes';
import { productLinkRewriter } from '@/lib/productLinkCanonical.server';
import { preloadSectionData } from '@/lib/preloadSections';
import type { SectionInstance, ThemeCustomizations } from '@/themes/types';
import { buildStoreOrigin, buildStoreAlternates } from '@/lib/storeUrl';
import { productLinkFallbackLocale, productLinkSlug } from '@/lib/productPaths';
import { buildStoreOpenGraph, ogFallbackImage, requestCountry } from '@/lib/storeOpenGraph';
import type { MarketRoute } from '@/lib/market';
import { getRequestMarket, getRequestNoindex, getRequestPathPrefix } from '@/lib/market.server';
import { pageLinkPrefix } from '@/lib/localePaths';
import { redirectFocusedBrowsing } from '@/lib/focusedStorefront.server';

interface Product {
  id: string;
  base_price: number;
  /** b2b app only: estimated tax rate for the company net view. */
  tax_rate_bp?: number | null;
  compare_at_price?: number;
  translations: { locale: string; title: string; slug: string }[];
  images: { url: string }[];
  vendor?: { company_name: string } | null;
}

interface StoreTranslation {
  name?: string;
  description?: string;
}

interface Store {
  name: string;
  description?: string;
  currency?: string;
  custom_domain?: string | null;
  market?: MarketRoute | null;
  theme_key?: string;
  theme_customizations?: ThemeCustomizations;
  /** Enabled store apps (raw block). */
  apps?: unknown;
  language_config?: {
    primary_locale?: string;
    secondary_locales?: string[];
  } | null;
  theme?: {
    translations?: Record<string, StoreTranslation>;
  };
}

interface PublishedHomeSnapshot {
  page: {
    type: string;
    seo?: Record<string, unknown>;
    translations: Array<{
      locale: string;
      title?: string;
      meta_title?: string;
      meta_description?: string;
    }>;
  };
  sections: SectionInstance[];
}

interface PublishedHome {
  id: string;
  type: string;
  seo: { og_image?: string; canonical?: string; robots?: string; twitter_card?: string };
  snapshot: PublishedHomeSnapshot;
}

interface HomeProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ lang?: string }>;
}

// Home page metadata. Takes precedence over the layout's defaults when the
// creator has published a v2 home with their own meta_title/description/SEO.
// Falls through to whatever layout sets when there is no v2 page yet.
export async function generateMetadata({
  params,
  searchParams,
}: HomeProps): Promise<Metadata> {
  const { storeSlug } = await params;
  const { lang } = await searchParams;
  try {
    const marketKey = await getRequestMarket();
    const [store, published] = await Promise.all([
      storefront.getStore(storeSlug, marketKey) as Promise<{
        language_config?: { primary_locale?: string; secondary_locales?: string[] } | null;
        custom_domain?: string | null;
        market?: MarketRoute | null;
        markets?: MarketRoute[];
        logo_url?: string | null;
      }>,
      storefront.getPublishedHome(storeSlug).catch(() => null) as Promise<PublishedHome | null>,
    ]);
    const primaryLocale = store.language_config?.primary_locale || 'en';
    const secondary = store.language_config?.secondary_locales || [];
    const locale = lang || primaryLocale;

    if (!published) return {};

    const tr =
      published.snapshot.page.translations.find((t) => t.locale === locale) ||
      published.snapshot.page.translations.find((t) => t.locale === primaryLocale) ||
      published.snapshot.page.translations[0];

    // Canonical = subdomain root with primary locale (no prefix). Alternates
    // use path-prefix form `/{locale}` (no query strings).
    const origin = buildStoreOrigin(storeSlug, store.custom_domain || null, store.market);
    const noindex = await getRequestNoindex();
    const pathPrefix = await getRequestPathPrefix();
    const alternates = buildStoreAlternates({
      origin: origin,
      locale,
      primaryLocale,
      secondaryLocales: secondary,
      path: '',
      markets: store.markets,
      market: store.market,
      noindex,
      storeCustomDomain: store.custom_domain ?? null,
      storeSlug,
      pathPrefix,
    });

    // Absolutize: API stores og_image as a relative `/uploads/...` path. Without
    // this, external crawlers resolve the URL against the storefront origin
    // (where the file doesn't exist) and the OG image breaks.
    const ogImage = published.seo?.og_image
      ? resolveMediaUrl(published.seo.og_image)
      : undefined;
    const ogTitle = tr?.meta_title || tr?.title || undefined;
    // A creator-supplied canonical overrides ours; otherwise the page's
    // own locale URL.
    const canonical = published.seo?.canonical || alternates.canonical;
    // M161 C: og:url = canonical, og:locale, the store logo as image fallback.
    const openGraph = buildStoreOpenGraph({
      title: ogTitle,
      description: tr?.meta_description,
      url: canonical,
      image: ogImage,
      fallbackImage: ogFallbackImage(store, resolveMediaUrl),
      locale,
      country: requestCountry(store.market, pathPrefix),
    });

    return {
      title: tr?.meta_title || tr?.title,
      description: tr?.meta_description,
      alternates: { ...alternates, canonical },
      openGraph,
      twitter: buildTwitterMeta({
        card: published.seo?.twitter_card,
        title: ogTitle,
        description: tr?.meta_description,
        image: openGraph.images?.[0],
      }),
      // A noindex request already gets the layout's noindex meta; the page's
      // own robots (often "index, follow") would add a second, conflicting one.
      robots: noindex ? undefined : published.seo?.robots,
    };
  } catch {
    return {};
  }
}

interface CreatorCategoryTranslation {
  locale: string;
  name: string;
  description?: string | null;
}

interface CreatorCategory {
  id: string;
  slug: string;
  /** M6.7: slugs root → self. */
  path?: string[];
  is_active?: boolean;
  thumbnail_url?: string | null;
  translations: CreatorCategoryTranslation[];
  children?: CreatorCategory[];
}

export default async function StoreHomePage({ params, searchParams }: HomeProps) {
  const { storeSlug } = await params;
  // Focused storefront: browsing pages lead to the external site (307).
  await redirectFocusedBrowsing(storeSlug, '/');
  const { lang } = await searchParams;
  const t = await getTranslations();

  // Pull collections in parallel. Soft-fail to keep the home page rendering if the
  // endpoint hiccups — collections are decorative on this page, not load-bearing.
  // publishedHome may be null when the creator hasn't built a v2 home yet — in
  // that case we fall through to the hardcoded default below.
  const marketKey = await getRequestMarket();
  const [store, creatorCategoriesResult, publishedHome] = await Promise.all([
    storefront.getStore(storeSlug, marketKey) as Promise<Store>,
    storefront.getCreatorCategories(storeSlug).catch(() => [] as CreatorCategory[]) as Promise<CreatorCategory[]>,
    storefront.getPublishedHome(storeSlug).catch(() => null) as Promise<PublishedHome | null>,
  ]);

  // The canonical (unprefixed) URL is the store's PRIMARY locale — falling
  // back to 'en' here made every German store render its home in English.
  const locale = lang || store.language_config?.primary_locale || 'en';
  // Link prefix: the proxy's path prefix on a locale-path market (M156),
  // else the URL's own locale folder.
  const pathPrefix = await getRequestPathPrefix();
  const lp = pageLinkPrefix(pathPrefix, lang);
  // Product links take the canonical slug of this locale (M163).
  const linkFallbackLocale = productLinkFallbackLocale(store.language_config?.primary_locale, store.market);

  // Currency from the store, used by sections that render prices (FeaturedProducts).
  const storeCurrency = (store as unknown as { currency?: string }).currency || 'EUR';

  const trans = store.theme?.translations?.[locale];
  const storeName = trans?.name || store.name;
  const storeDescription = trans?.description || store.description;

  // JSON-LD: the home as a WebPage of the layout's WebSite. Organization and
  // WebSite themselves come from the layout, so only the page node is added;
  // url is the store origin (same resolution as the canonical above).
  const homeTr = publishedHome?.snapshot?.page?.translations?.find((x) => x.locale === locale);
  const homeLd = buildHomeJsonLd({
    origin: buildStoreOrigin(storeSlug, store.custom_domain || null, store.market),
    locale,
    primaryLocale: store.language_config?.primary_locale || 'en',
    name: storeName,
    description: homeTr?.meta_description || storeDescription,
    canonical: publishedHome?.seo?.canonical,
    robots: publishedHome?.seo?.robots,
    pathPrefix,
  });
  const homeLdScript = homeLd ? (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJsonSafe(homeLd) }} />
  ) : null;

  // Product card settings of the store (null = the classic card, classic requests).
  const cardSettings = readProductCard(store.theme_customizations, store.apps);

  // If the creator has published a v2 home, render it through the active theme.
  // CSS variables for the theme are already injected by the parent layout.
  if (publishedHome?.snapshot?.sections?.length) {
    const theme = resolveTheme(store.theme_key);
    const primaryLocale = store.language_config?.primary_locale || 'en';
    // M165 product references (every store) + M164 owner-typed product links
    // (market stores only) -> canonical URL of this locale.
    const productLinks = await productLinkRewriter(storeSlug, store, locale);
    const homeSections = await productLinks.sections(publishedHome.snapshot.sections);
    // M6.4: collection-products sections render their list from the server.
    const preloaded = await preloadSectionData(storeSlug, homeSections, {
      locale,
      refSlug: productLinks.refSlug,
      fallbackLocale: linkFallbackLocale,
      marketRef: marketKey,
      card: cardSettings,
      apps: store.apps,
    });
    return (
      <>
        {homeLdScript}
        <SectionRenderer
          theme={theme}
          sections={homeSections}
          locale={locale}
          primaryLocale={primaryLocale}
          pathPrefix={pathPrefix}
          storeSlug={storeSlug}
          motion={storeMotionOf(store)}
          currency={storeCurrency}
          preloaded={preloaded}
        />
      </>
    );
  }

  // Built-in home only: a published builder home never shows this list, so
  // it is not fetched there. Same request as before; still the whole
  // catalogue (`featured` is not a filter of the API).
  const products = (await storefront
    .getProducts(storeSlug, { featured: 'true', locale, ...cardQuery(cardSettings, store.apps), ...unpagedLimitQuery(store.apps) }, marketKey)
    .catch(() => [])) as Product[];

  // Pick the resolved translation for a collection in the active locale.
  const pickCollectionName = (c: CreatorCategory): string => {
    const trs = c.translations;
    if (!trs?.length) return c.slug;
    return (
      trs.find((t) => t.locale === locale)?.name ||
      trs.find((t) => t.locale === 'en')?.name ||
      trs[0]?.name ||
      c.slug
    );
  };

  // Only active root collections, capped at 6 so the homepage row stays tidy.
  const featuredCollections = (creatorCategoriesResult || [])
    .filter((c) => c.is_active !== false)
    .slice(0, 6);

  const trustItems = [
    { Icon: Truck, label: t('store.freeShipping') },
    { Icon: RefreshCw, label: t('store.freeReturns') },
    { Icon: ShieldCheck, label: t('store.securePayment') },
    { Icon: Star, label: t('store.topQuality') },
  ];

  // Store motion style on the built-in home: commerce timing, cards rise row
  // by row as they enter. Unset = today's markup.
  const m: MotionProp = storeMotionOf(store) ? 'scroll' : undefined;
  const viewAllMotion = m ? { ...hover(m, 'underline'), 'data-cx-arrow': '' } : null;
  const viewAllClass = `inline-flex items-center gap-1 text-sm font-semibold shrink-0${m ? '' : ' transition-opacity hover:opacity-70'}`;

  return (
    <div>
      {homeLdScript}
      {/* Hero section */}
      <section
        className="relative overflow-hidden text-white"
        style={{
          background:
            'linear-gradient(135deg, var(--store-primary, #2563eb) 0%, var(--store-secondary, #1e40af) 100%)',
        }}
      >
        {/* Subtle dark overlay for depth */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/5 to-black/25 pointer-events-none" />

        {/* Decorative circles */}
        <div className="absolute -top-20 -right-20 w-80 h-80 rounded-full bg-white/5 pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-60 h-60 rounded-full bg-white/5 pointer-events-none" />

        <div className="relative container mx-auto max-w-4xl px-4 py-28 text-center">
          <h1 className="text-5xl md:text-6xl font-extrabold mb-5 tracking-tight drop-shadow-sm leading-tight">
            {storeName}
          </h1>

          {storeDescription && (
            <div className="max-w-2xl mx-auto mb-10">
              <div
                className="text-lg md:text-xl text-white/80 leading-relaxed prose prose-invert max-w-none [&_p]:my-2"
                dangerouslySetInnerHTML={{ __html: storeDescription }}
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <Link
              href={`${lp}/products`}
              className="inline-flex items-center gap-2 px-8 py-3.5 bg-white rounded-full text-sm font-bold shadow-xl transition-all duration-200 hover:shadow-2xl hover:-translate-y-0.5 active:scale-95"
              style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
            >
              {t('store.browseProducts')}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Wave divider */}
        <div className="relative h-14 overflow-hidden -mb-px">
          <svg
            viewBox="0 0 1440 56"
            preserveAspectRatio="none"
            className="absolute bottom-0 w-full h-14 block"
          >
            <path
              d="M0,28 C360,56 1080,0 1440,28 L1440,56 L0,56 Z"
              fill="white"
            />
          </svg>
        </div>
      </section>

      {/* Trust strip */}
      <section className="container mx-auto px-4 py-10">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          {trustItems.map(({ Icon, label }) => (
            <div
              key={label}
              className="flex items-center gap-3 p-4 rounded-2xl border border-gray-100 bg-white shadow-sm hover:shadow-md transition-shadow"
            >
              <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">
                <Icon
                  className="w-5 h-5"
                  style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
                />
              </div>
              <span className="text-xs font-semibold text-gray-700 leading-tight">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Featured collections — only renders when the creator has any active collections */}
      {featuredCollections.length > 0 && (
        <section className="container mx-auto px-4 pb-4" {...surface(m, 'collections', true)}>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">
                <MotionText motion={m} text={t('store.store_collections')} />
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                {t('store.explore_collections')}
              </p>
            </div>
            <Link
              href={`${lp}/products`}
              className={m ? viewAllClass : 'inline-flex items-center gap-1 text-sm font-semibold transition-opacity hover:opacity-70 shrink-0'}
              {...viewAllMotion}
              style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
            >
              {t('common.viewAll')}
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4" {...stagger(m)}>
            {featuredCollections.map((c) => {
              const title = pickCollectionName(c);
              const thumb = c.thumbnail_url ? resolveMediaUrl(c.thumbnail_url) : undefined;
              return (
                <Link
                  key={c.id}
                  href={`${lp}${collectionHref(c)}`}
                  className="group relative aspect-square overflow-hidden rounded-2xl bg-gray-100 shadow-sm hover:shadow-md transition-shadow"
                  {...item(m, 0)}
                  {...hover(m, 'media')}
                >
                  {thumb ? (
                    <StoreImage
                      src={thumb}
                      alt={title}
                      fill
                      sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 17vw"
                      className={m ? 'object-cover' : 'object-cover transition-transform duration-500 group-hover:scale-110'}
                    />
                  ) : (
                    <div
                      className="absolute inset-0 flex items-center justify-center"
                      style={{
                        background:
                          'linear-gradient(135deg, var(--store-primary, #2563eb) 0%, var(--store-secondary, #1e40af) 100%)',
                      }}
                    >
                      <FolderTree className="w-10 h-10 text-white/70" />
                    </div>
                  )}
                  {/* Gradient + title overlay */}
                  <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/70 via-black/40 to-transparent">
                    <span className="block text-white font-semibold text-sm leading-tight line-clamp-2">
                      {title}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Featured products */}
      <section className="container mx-auto px-4 pb-24" {...surface(m, 'listing', true)}>
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">
              <MotionText motion={m} text={t('store.featuredProducts')} />
            </h2>
            <p className="text-sm text-gray-500 mt-1">{t('store.featuredSubtitle')}</p>
          </div>
          <Link
            href={`${lp}/products`}
            className={m ? viewAllClass : 'inline-flex items-center gap-1 text-sm font-semibold transition-opacity hover:opacity-70 shrink-0'}
            {...viewAllMotion}
            style={{ color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' }}
          >
            {t('common.viewAll')}
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        {products.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
              <Star className="w-7 h-7 text-gray-300" />
            </div>
            <p className="text-sm">{t('common.noProducts')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6" {...stagger(m)}>
            {products.map((product) => {
              const translation =
                product.translations.find((tr) => tr.locale === locale) ||
                product.translations.find((tr) => tr.locale === 'en') ||
                product.translations[0];
              // The canonical slug of this locale (M163): only a *usable* slug
              // (a degenerate "-" would resolve to a 404), else the market
              // default / primary locale's slug, else any usable one.
              const linkSlug = productLinkSlug(product.translations, locale, linkFallbackLocale) || product.id;

              return (
                <StoreProductCard
                  key={product.id}
                  // Enhanced card only (the store has card settings): its model
                  // and the ids quick add reads. Without settings: today's props.
                  {...(cardSettings
                    ? {
                        card: toCardExtras(product as unknown as CardSourceRow, locale),
                        productId: product.id,
                        productSlug: linkSlug,
                      }
                    : {})}
                  href={`${lp}/products/${linkSlug}`}
                  title={translation?.title || 'Untitled'}
                  price={Number(product.base_price)}
                  taxRateBp={product.tax_rate_bp}
                  comparePrice={
                    product.compare_at_price ? Number(product.compare_at_price) : undefined
                  }
                  imageUrl={
                    product.images[0]?.url
                      ? resolveMediaUrl(product.images[0].url)
                      : undefined
                  }
                  currency={store.currency}
                  vendorName={product.vendor?.company_name}
                  motion={m}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

// Storefront reads are tagged with the store (see lib/api.ts) and refreshed
// on-demand via /api/revalidate when the creator publishes, so the cached home
// reflects a new publish within seconds without rebuilding on every request.
