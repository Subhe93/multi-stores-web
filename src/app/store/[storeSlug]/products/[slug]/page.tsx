import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { storefront, resolveMediaUrl, getProductPreviewToken } from '@/lib/api';
import { isDefinitiveNotFound, StoreUnavailableError } from '@/lib/apiAvailability';
import { buildStoreOrigin, storeLocalePath } from '@/lib/storeUrl';
import { productAlternates, productLinkFallbackLocale, productPathByLocale } from '@/lib/productPaths';
import { buildProductJsonLd, shippingRateCountries, type ProductShippingRates } from '@/lib/productJsonLd';
import { organizationId, storeBrandName } from '@/lib/storeBrand';
import { buildStoreOpenGraph, ogFallbackImage, ogImageUrl, requestCountry } from '@/lib/storeOpenGraph';
import { storedImageAlt } from '@/lib/imageAlt';
import { metaDescriptionFallback } from '@/lib/pageExcerpt';
import type { MarketRoute } from '@/lib/market';
import { getRequestMarket, getRequestNoindex, getRequestPathPrefix } from '@/lib/market.server';
import { focusedGoodsLook, focusedProductLayoutSupports, focusedProductSections } from '@/lib/focusedStorefront';
import { requestFocusedStorefront } from '@/lib/focusedStorefront.server';
import { MarketPathsRegistrar } from '@/hooks/useMarket';
import { ProductDetailClient, type ProductData } from '@/components/product/ProductDetailClient';
import { ProductPreviewBanner } from '@/components/layout/ProductPreview';
import { FocusedBackCapture } from '@/components/layout/FocusedBackCapture';
import { FocusedGoodsLayout } from '@/components/product/focused/FocusedGoodsLayout';
import { FocusedProductLayout } from '@/components/product/focused/FocusedProductLayout';
import { sellerDetailsOf, type TraderDetails } from '@/lib/traderDetails';
import { DesignerSessionProvider } from '@/components/designer/DesignerSession';
import { ProductPageStateProvider } from '@/components/product/state/ProductPageState';
import { resolveTheme } from '@/themes/registry';
import { SectionRenderer } from '@/themes/SectionRenderer';
import { storeMotionOf } from '@/themes/creative/creativeAttrs';
import { surface, type MotionProp } from '@/themes/creative/recipes';
import { ProductBlocksWarmup } from '@/themes/minimal/sections/product/blocks/ProductBlocksWarmup';
import { ProductPageMagicWarmup } from '@/themes/minimal/sections/product/ProductPageMagicWarmup';
import { rendersProductPageSection, usesProductBlocks, usesProductPageMagic } from '@/themes/minimal/sections/product/blocks/productBlockKeys';
import { productLinkRewriter } from '@/lib/productLinkCanonical.server';
import { preloadSectionData } from '@/lib/preloadSections';
import { readProductCard } from '@/lib/productCard/settings';
import type { ProductContext, SectionInstance } from '@/themes/types';
import { projectProductForClient } from '@/lib/productPayload';
import { buildBreadcrumb, buildFaqPage, buildTwitterMeta, ldJsonSafe } from '@/lib/jsonld';
import { buildVideoObjectsJsonLd, type StorefrontProductVideo } from '@/lib/productVideo';
import { collectionDisplayName, collectionHref, collectionPathInChain, resolvePrimaryCollectionPath } from '@/lib/collectionPath';
import { canonicalRedirectHref, routeSlug } from '@/lib/slugRoute';
import { isAppEnabled, type StorefrontApps } from '@/lib/storeApps';
import { composeProductSections, productContentSections, withinTimeLimit, type ProductPageContent } from '@/lib/productContent';
import { normalizeCheckoutSettings } from '@/lib/checkoutSettings';
import {
  loadProductReviews,
  reviewsBaseQuery,
  reviewsPageFromQuery,
  toReviewsData,
  withReviews,
  type ProductReviewsPage,
  type ReviewsSlot,
} from '@/lib/reviews';
import { ProductReviews } from '@/components/product/reviews/ProductReviews';
import { variantFromQuery } from '@/lib/variantParam';
import { matchedProductSlug, productRedirectSlug } from '@/lib/productRedirect';
import { isReviewLocale } from '@/lib/storeLocales';
import { pageLinkPrefix } from '@/lib/localePaths';
import { collapseWhitespace, stripHtmlToText } from '@/lib/htmlText';
import { AB_PREVIEW_PARAM, abPreviewToken, normalizeAbPayload, type AbStorefrontPayload } from '@/lib/abTesting/payload';
import { AbExperiment } from '@/components/abTesting/AbExperiment';
import { AddToRequestSlot } from '@/components/quoteRequest/AddToRequestSlot';

interface ProductDetailProps {
  params: Promise<{ storeSlug: string; slug: string }>;
  searchParams: Promise<{ lang?: string; [key: string]: string | string[] | undefined }>;
}

// The storefront product payload: everything ProductDetailClient renders plus
// the SEO-only fields (meta title/description, sku, mpn) this route reads itself.
type ProductRecord = Omit<ProductData, 'translations'> & {
  sku?: string | null;
  mpn?: string | null;
  translations: Array<ProductData['translations'][number] & { meta_title?: string; meta_desc?: string }>;
};

// The slice of the storefront store payload this route reads.
interface StoreRecord {
  name?: string;
  currency?: string;
  custom_domain?: string | null;
  theme_key?: string;
  language_config?: { primary_locale?: string; secondary_locales?: string[] } | null;
  /** Markets app only (M1-DESIGN §3.3): absent for other stores. */
  market?: MarketRoute | null;
  markets?: MarketRoute[];
  /** Checkout behaviour overrides: absent for stores on the defaults. */
  checkout?: unknown;
  /** Seller identity (focused product page: the phone under the price). */
  seller_details?: TraderDetails | null;
  trader_details?: TraderDetails | null;
  /** Relative upload path; the Open Graph image fallback (M161 C). */
  logo_url?: string | null;
  /** `theme.seo.brandName`: optional brand override (M161 B3). */
  theme?: { seo?: { brandName?: unknown } | null } | null;
  /** Enabled store apps; a key is present only while its app is on. */
  apps?: StorefrontApps | null;
}

/**
 * FAQPage markup for a product, picking each entry's translation for the
 * rendered locale. Answers are rich text, so tags are stripped — schema.org
 * expects plain text and Google rejects markup here.
 */
function buildFaqPageFromProduct(product: Pick<ProductRecord, 'faqs'> | null | undefined, locale: string, primaryLocale: string) {
  const faqs = product?.faqs;
  if (!Array.isArray(faqs) || faqs.length === 0) return null;

  const items = faqs
    .map((faq) => {
      const t =
        faq.translations?.find((x) => x.locale === locale) ||
        faq.translations?.find((x) => x.locale === primaryLocale) ||
        faq.translations?.[0];
      const question = t?.question?.trim();
      const answer = stripHtmlToText(t?.answer);
      return question && answer ? { question, answer } : null;
    })
    .filter((x: unknown): x is { question: string; answer: string } => x !== null);

  return buildFaqPage(items);
}

/**
 * Product video: VideoObject entries for the Product JSON-LD `subjectOf`
 * (only videos with a poster; contract 6.5). Undefined for a product without
 * video, so its JSON-LD stays exactly as before. Media URLs are absolute like
 * the product's `image` list (resolveMediaUrl).
 */
function productVideosLd(
  product: { videos?: StorefrontProductVideo[] },
  name: string,
  shortDescriptionHtml: string | null | undefined,
) {
  if (!product.videos?.length) return undefined;
  const description = stripHtmlToText(shortDescriptionHtml) || null;
  const list = buildVideoObjectsJsonLd({
    videos: product.videos,
    productName: name,
    description,
    toAbsoluteUrl: (url) => resolveMediaUrl(url),
  });
  return list.length ? list : undefined;
}

// Per-product metadata: title/description from translations, canonical, hreflang
// for every store locale, and Open Graph with the first product image.
export async function generateMetadata({
  params,
  searchParams,
}: ProductDetailProps): Promise<Metadata> {
  const { storeSlug, slug: rawSlug } = await params;
  // Next hands the param percent-encoded; the API gets the decoded lookup form.
  const productSlug = routeSlug(rawSlug);
  const metaQuery = await searchParams;
  const { lang } = metaQuery;
  try {
    const marketKey = await getRequestMarket();
    const [product, storeData] = await Promise.all([
      storefront.getProduct(storeSlug, productSlug, undefined, marketKey) as Promise<ProductRecord>,
      storefront.getStore(storeSlug, marketKey) as Promise<StoreRecord | null>,
    ]);
    const primaryLocale = storeData?.language_config?.primary_locale || 'en';
    const locale = lang || primaryLocale;
    const tr =
      product.translations?.find((t) => t.locale === locale) ||
      product.translations?.find((t) => t.locale === primaryLocale) ||
      product.translations?.[0];

    const pathPrefix = await getRequestPathPrefix();
    // Same helper as the page body's JSON-LD and the sitemap (M161 A/B1).
    const alternates = productAlternates({
      storeSlug,
      store: storeData,
      translations: product.translations,
      slug: matchedProductSlug(product, productSlug),
      locale,
      pathPrefix,
      noindex: await getRequestNoindex(),
    });

    const firstImage = product.images?.[0]?.url
      ? resolveMediaUrl(product.images[0].url)
      : undefined;
    // An author-written meta_desc is used as written (whitespace and line
    // breaks collapsed, never clipped, M166 B); the fallback is clipped at a
    // word boundary (M161 D).
    const description = collapseWhitespace(tr?.meta_desc) || metaDescriptionFallback(tr?.description);
    const openGraph = buildStoreOpenGraph({
      title: tr?.meta_title || tr?.title || undefined,
      description,
      url: alternates.canonical,
      image: firstImage,
      fallbackImage: ogFallbackImage(storeData, resolveMediaUrl),
      // M170 A: `og:image:alt` only from a stored alt (locale or default); a
      // product without alt text keeps the tags it had.
      imageAlt: storedImageAlt(product.images?.[0], locale),
      locale,
      country: requestCountry(storeData?.market, pathPrefix),
    });

    return {
      title: tr?.meta_title || tr?.title || 'Product',
      description,
      alternates,
      // Owner preview of a DRAFT product: served to the owner only, never
      // indexable (the public answer is a 404).
      // A/B preview link (M181): a private URL, never indexable either.
      ...(product.status === 'DRAFT' || abPreviewToken(metaQuery[AB_PREVIEW_PARAM]) !== null
        ? { robots: { index: false, follow: false } }
        : {}),
      openGraph,
      twitter: buildTwitterMeta({
        title: tr?.meta_title || tr?.title || undefined,
        description,
        image: ogImageUrl(openGraph.images?.[0]),
      }),
    };
  } catch {
    return {};
  }
}

export default async function StoreProductDetailPage({ params, searchParams }: ProductDetailProps) {
  const { storeSlug, slug: rawSlug } = await params;
  // Next hands the param percent-encoded; the API gets the decoded lookup form.
  const productSlug = routeSlug(rawSlug);
  const query = await searchParams;
  const { lang } = query;
  const t = await getTranslations();
  // Link prefix: the proxy's path prefix on a locale-path market (M156),
  // else the URL's own locale folder.
  const pathPrefix = await getRequestPathPrefix();
  const lp = pageLinkPrefix(pathPrefix, lang);

  let product: ProductRecord;
  let storeData: StoreRecord | null;
  let storeCurrency = 'EUR';
  let template: { snapshot?: { sections?: SectionInstance[] } } | null = null;
  // M161 B6: JSON-LD shippingDetails; null (no rates) on any failure.
  let shippingRates: ProductShippingRates | null = null;
  // M171 (store app `reviews`): approved reviews of the rendered page; null
  // with the app off (no read at all) and on any failure (the block hides).
  let reviews: ProductReviewsPage | null = null;
  // M180 (store app `product_content`): the product's own published page
  // content; null with the app off or on a focused storefront (no read at
  // all), for a product without content and on any failure.
  let pageContent: ProductPageContent | null = null;
  // M181 (store app `ab_testing`): the RUNNING experiment of this product,
  // as answered by the API; null with the app off or on a focused storefront
  // (no read at all), without an experiment and on any failure.
  let abRaw: unknown = null;
  // Focused storefront (src/lib/focusedStorefront.ts): null for every other
  // store. Resolved from the store payload, before the product reads.
  let focus: Awaited<ReturnType<typeof requestFocusedStorefront>> = null;
  // Without a locale prefix in the URL the content is rendered in the store's
  // primary locale, not in English — so the store is read first (it is cached).
  let locale = lang || 'en';
  const marketKey = await getRequestMarket();
  try {
    storeData = (await storefront.getStore(storeSlug, marketKey)) as StoreRecord | null;
    locale = lang || storeData?.language_config?.primary_locale || 'en';
    const shipCountries = shippingRateCountries(storeData?.market, pathPrefix, storeData?.trader_details?.country);
    // App off: no read, no prop, no markup (HTML and JSON-LD stay identical).
    const reviewsOn = isAppEnabled(storeData, 'reviews');
    focus = await requestFocusedStorefront(storeData?.checkout);
    // App off or focused storefront: no request, and the page below renders
    // exactly as it does without the feature.
    const contentOn = isAppEnabled(storeData, 'product_content') && !focus;
    // App off or focused storefront: no request and no markup. The answer
    // is the same for every visitor (the variant is picked in the browser).
    // A well-formed preview token is read with the app off too: the API
    // answers a preview while the app is only AVAILABLE (contract 4.1), and
    // null for every token it does not know.
    const abPreview = abPreviewToken(query[AB_PREVIEW_PARAM]);
    const abOn = (isAppEnabled(storeData, 'ab_testing') || abPreview !== null) && !focus;
    [product, template, shippingRates, reviews, pageContent, abRaw] = await Promise.all([
      storefront.getProduct(storeSlug, productSlug, locale, marketKey) as Promise<ProductRecord>,
      storefront.getPublishedProductTemplate(storeSlug).catch(() => null) as Promise<{
        snapshot?: { sections?: SectionInstance[] };
      } | null>,
      shipCountries.length > 0
        ? storefront.getProductShippingRates(storeSlug, productSlug, shipCountries, marketKey).catch(() => null)
        : Promise.resolve(null),
      // One store-tagged read per product and page number; reviews are
      // shared by every market and locale of the product (no market key).
      reviewsOn
        ? loadProductReviews(
            (page) => storefront.getProductReviews(storeSlug, productSlug, page),
            reviewsPageFromQuery(query.reviews_page),
          )
        : Promise.resolve(null),
      // One read per product, with the options of the product read (public
      // answers cached on the store tag, the owner's DRAFT preview uncached).
      // A failed or slow read gives the page without content, never a
      // failed or late page.
      contentOn
        ? withinTimeLimit(storefront.getProductPageContent(storeSlug, productSlug, locale, marketKey).catch(() => null))
        : Promise.resolve(null),
      // One store-tagged read per product (a preview link: uncached). A
      // failed or slow read gives the page without an experiment.
      abOn
        ? withinTimeLimit(
            storefront
              .getProductExperiment(storeSlug, productSlug, abPreview)
              .catch(() => null),
          )
        : Promise.resolve(null),
    ]);
    storeCurrency = storeData?.currency || 'EUR';
  } catch (err) {
    // A deleted or unpublished product is a real 404; an API failure is not.
    if (isDefinitiveNotFound(err)) notFound();
    throw new StoreUnavailableError();
  }

  // Owner preview of a DRAFT product (served with the owner token of the
  // preview cookie only; everyone else got the 404 above): a sticky banner
  // on top, add-to-cart disabled by the client components via `status`.
  const draftPreview = product.status === 'DRAFT';

  // M181: never on the owner's DRAFT preview. Null = the page renders
  // exactly as it does without the feature.
  const abPayload: AbStorefrontPayload | null =
    abRaw && !draftPreview && !focus ? normalizeAbPayload(abRaw, storeSlug) : null;

  // Store app `catalog_quote` (catalog mode): a property read on the store
  // payload loaded above. Off = no prop, no element, the same JSON-LD.
  const catalogOn = isAppEnabled(storeData, 'catalog_quote');

  const requestNoindex = await getRequestNoindex();

  // Permanent hop to the canonical slug (M164): the same product requested
  // in another letter case / Unicode form (WordPress canonical redirect), or
  // on a market store with another locale's slug, goes to exactly the slug
  // of the canonical (productAlternates), query string and path prefix kept.
  // The target is a fixed point, so this cannot loop. Owner previews, market
  // previews, review locales and focused stores keep the case rule only.
  // Only when a stored translation slug matched (never towards a guess).
  const canonicalSlug = matchedProductSlug(product, productSlug);
  const previewing =
    draftPreview ||
    marketKey?.preview === true ||
    isReviewLocale(locale) ||
    Boolean(await getProductPreviewToken(storeSlug));
  const redirectSlug = productRedirectSlug({
    rawSlug,
    translations: product.translations,
    store: storeData,
    locale,
    allowLocaleRedirect: !previewing && !focus,
    noindex: requestNoindex,
  });
  if (redirectSlug) {
    permanentRedirect(canonicalRedirectHref(`/products/${redirectSlug}`, query, pathPrefix));
  }

  // Variant URLs (M170 B): `?variant=<id>` preselects that variant in the
  // server HTML (price, image, availability). Read after the M164 hop, which
  // keeps the parameter. An unknown or invalid value is ignored: the base
  // page renders with status 200 and the canonical below never carries the
  // query, so a variant URL is not a separate indexable page.
  const initialVariantId = variantFromQuery(query.variant, product.variants);
  // Spread only when set, so a page opened without the parameter serializes
  // no extra prop.
  const variantProps = initialVariantId ? { initialVariantId } : null;

  // One canonical for metadata, JSON-LD url / offers.url and the breadcrumb's
  // last item on every render path (M161 B1).
  const productCanonical = productAlternates({
    storeSlug,
    store: storeData,
    translations: product.translations,
    slug: canonicalSlug,
    locale,
    pathPrefix,
    noindex: requestNoindex,
  }).canonical;
  const ldOrigin = buildStoreOrigin(storeSlug, storeData?.custom_domain || null, storeData?.market);
  const ldImages = (product.images || [])
    .map((img) => (img.url ? resolveMediaUrl(img.url) : ''))
    .filter((u: string) => !!u);
  // Product / ProductGroup markup of the rendered translation (M161 B3-B6).
  const productJsonLd = (tr: ProductRecord['translations'][number] | undefined) =>
    buildProductJsonLd({
      product,
      name: tr?.title || 'Product',
      descriptionHtml: tr?.description,
      locale,
      canonical: productCanonical,
      images: ldImages,
      brand: storeBrandName(storeData) || undefined,
      sellerId: organizationId(ldOrigin),
      currency: storeCurrency,
      shipping: shippingRates,
      videos: productVideosLd(product, tr?.title || 'Product', tr?.short_description),
      resolveMedia: resolveMediaUrl,
      // M171: the same value the reviews block renders (no block, no markup).
      ...(reviews ? { reviews } : null),
      // Catalog mode: a Product without offers (the store takes no orders).
      ...(catalogOn ? { catalogMode: true } : null),
    });

  // M171: the client product with its reviews. `reviews` is the one value
  // behind the block, the stars line and the JSON-LD above. Without it the
  // product object is returned untouched (no extra key in the payload).
  // Page links are built from the public path of this request (the locale
  // prefix is in `lp`; `lang` is the proxy's internal form of it).
  const withProductReviews = <T extends object>(clientProduct: T, slot: ReviewsSlot): T =>
    reviews
      ? withReviews(
          clientProduct,
          toReviewsData(reviews, {
            slot,
            basePath: `${lp}/products/${rawSlug}`,
            baseQuery: reviewsBaseQuery(query),
            // Stores without customer accounts have no sign-in: their buyers
            // use the review link the owner sends.
            writeHref: normalizeCheckoutSettings(storeData?.checkout).no_customer_accounts
              ? null
              : `${lp}/reviews/write?product=${encodeURIComponent(product.id)}`,
            storeName: storeBrandName(storeData) || null,
          }),
        )
      : clientProduct;

  // If the creator has published a PRODUCT_TEMPLATE, render the page through
  // the active theme using its sections + this product as the magic context.
  // The default layout below stays as the fallback for stores without one.
  // Focused storefront (`focus` above): the page keeps its content but loses
  // every path into a listing: no breadcrumb (visible or JSON-LD) and no
  // product listing sections of the template.

  // Focused storefront: the product page is step 1 of a purchase that began
  // on the external site. It is presented by FocusedProductLayout (same
  // product state, fields and add-to-cart as below, another presentation)
  // whatever the store uses otherwise (the built-in page or a published
  // PRODUCT_TEMPLATE). Products that layout does not cover (designer
  // products, custom products) fall through to the regular rendering.
  if (focus && focusedProductLayoutSupports(product)) {
    const primaryLocale = storeData?.language_config?.primary_locale || 'en';
    const tr =
      product.translations?.find((x) => x.locale === locale) ||
      product.translations?.find((x) => x.locale === primaryLocale) ||
      product.translations?.[0];
    // Same Product / FAQPage markup as the regular page; no breadcrumb (its
    // crumbs lead to pages that redirect to the external site).
    const focusedProductLd = productJsonLd(tr);
    const focusedFaqLd = buildFaqPageFromProduct(product, locale, primaryLocale);
    // `focus` is already judged for the request host. Absent setting = booking look.
    const FocusedLayout = focusedGoodsLook(normalizeCheckoutSettings(storeData?.checkout)) ? FocusedGoodsLayout : FocusedProductLayout;
    return (
      <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        {draftPreview && <ProductPreviewBanner storeSlug={storeSlug} />}
        {/* Markets app: translated slugs for the country switcher / banner. */}
        {storeData?.market && <MarketPathsRegistrar pathByLocale={productPathByLocale(product.translations)} />}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJsonSafe(focusedProductLd) }} />
        {focusedFaqLd && (
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJsonSafe(focusedFaqLd) }} />
        )}
        {/* `?back=<path>`: the site page the buyer came from (tab memory). */}
        <FocusedBackCapture />
        <DesignerSessionProvider designer={product.designer} productId={product.id} locale={locale}>
          <ProductPageStateProvider
            product={withProductReviews(projectProductForClient(product, locale, primaryLocale), 'inline') as unknown as ProductData}
            locale={locale}
            primaryLocale={primaryLocale}
            currency={storeCurrency}
            syncVariantUrl
            {...variantProps}
          >
            <FocusedLayout
              storeSlug={storeSlug}
              sellerPhone={sellerDetailsOf(storeData)?.phone ?? null}
              {...(storeMotionOf(storeData) ? { motion: 'scroll' as const } : null)}
            />
          </ProductPageStateProvider>
        </DesignerSessionProvider>
      </div>
    );
  }

  const publishedSections = template?.snapshot?.sections;
  // M180: the product's content sections, placed at the template's slot (or
  // under its last product section). Only inside a published template, never on a
  // focused storefront; without content the template keeps its sections
  // (a slot row is dropped, nothing else changes).
  const contentSections = focus ? [] : productContentSections(pageContent?.sections);
  const pageSections =
    !focus && publishedSections && publishedSections.length > 0
      ? composeProductSections(publishedSections, contentSections)
      : publishedSections;
  // M165 product references (every store, focused ones too) + M164
  // owner-typed product links (market stores only; focused storefronts keep
  // typed links as typed) -> canonical URL of this locale.
  const productLinks = await productLinkRewriter(storeSlug, storeData, locale);
  const templateSections =
    focus && publishedSections
      ? await productLinks.refs(focusedProductSections(publishedSections))
      : await productLinks.sections(pageSections);
  if (templateSections && templateSections.length > 0) {
    const theme = resolveTheme(storeData?.theme_key);
    // M6.4: collection-products sections render their list from the server.
    const preloaded = await preloadSectionData(storeSlug, templateSections, {
      locale,
      refSlug: productLinks.refSlug,
      // Picked products link the canonical slug of this locale (M163).
      fallbackLocale: productLinkFallbackLocale(storeData?.language_config?.primary_locale, storeData?.market),
      marketRef: marketKey,
      // Product rows of the template carry the card fields when the store has card settings.
      card: readProductCard((storeData as { theme_customizations?: unknown } | null | undefined)?.theme_customizations, storeData?.apps),
      apps: storeData?.apps,
    });
    const primaryLocale = storeData?.language_config?.primary_locale || 'en';
    const tr =
      product.translations?.find((t) => t.locale === locale) ||
      product.translations?.find((t) => t.locale === primaryLocale) ||
      product.translations?.[0];
    const tplStoreBase = ldOrigin;
    // The canonical (with the locale / path prefix), not the bare origin
    // path the template branch used to build (M161 B1).
    const tplProductLd = productJsonLd(tr);
    const tplFaqLd = buildFaqPageFromProduct(product, locale, primaryLocale);
    // Client sections get a slim copy (current-locale rows only); JSON-LD
    // above keeps the full product.
    // M171: the monolith `product-page` section shows the reviews block
    // itself; on every other template it is appended after the sections.
    // M180: a product with page content gets the appended block on a
    // monolith template too, so the order is product, content, reviews.
    const templateReviewsSlot: ReviewsSlot = rendersProductPageSection(templateSections) ? 'inline' : 'append';
    const reviewsSlot: ReviewsSlot = contentSections.length > 0 ? 'append' : templateReviewsSlot;
    const clientProduct = withProductReviews(projectProductForClient(product, locale, primaryLocale), reviewsSlot);
    const appendedReviews = reviewsSlot === 'append' ? (clientProduct as { reviews?: ProductData['reviews'] }).reviews : undefined;
    // Same trail as the visible breadcrumb of the product-page section:
    // Home › ancestors… › primary › product (Home › Products › product
    // without a primary collection).
    const tplChain = resolvePrimaryCollectionPath(product);
    const tplBreadcrumbLd = buildBreadcrumb([
      { name: t('common.home'), url: storeLocalePath(tplStoreBase, locale, primaryLocale, '', pathPrefix) },
      ...(tplChain.length > 0
        ? tplChain.map((node, i) => ({
            name: collectionDisplayName(node, locale),
            url: storeLocalePath(
              tplStoreBase,
              locale,
              primaryLocale,
              collectionHref({ path: collectionPathInChain(tplChain, i), slug: node.slug }),
              pathPrefix,
            ),
          }))
        : [{ name: t('common.products'), url: storeLocalePath(tplStoreBase, locale, primaryLocale, '/products', pathPrefix) }]),
      { name: tr?.title || 'Product', url: productCanonical },
    ]);
    return (
      <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        {/* M181: first child, so the variant is picked above the product markup. */}
        {abPayload && <AbExperiment payload={abPayload} />}
        {draftPreview && <ProductPreviewBanner storeSlug={storeSlug} />}
        {focus && <FocusedBackCapture />}
        {/* Markets app: translated slugs for the country switcher / banner. */}
        {storeData?.market && <MarketPathsRegistrar pathByLocale={productPathByLocale(product.translations)} />}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(tplProductLd) }}
        />
        {!focus && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: ldJsonSafe(tplBreadcrumbLd) }}
          />
        )}
        {tplFaqLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: ldJsonSafe(tplFaqLd) }}
          />
        )}
        {/* Start the product sections' code download before hydration
            reaches them, from page-level chunks (render nothing). */}
        {usesProductBlocks(templateSections) && <ProductBlocksWarmup />}
        {usesProductPageMagic(templateSections) && <ProductPageMagicWarmup />}
        {/* Designer app (M5.5): one design session for the whole template, so a
            theme that splits gallery (canvas) and add-to-cart (form) into
            separate sections still edits one draft. */}
        {/* Shared product page state: one selection, price chain and cart
            action for every product block of the template; the product-page
            section's ProductDetailClient reuses it for the same product. */}
        <DesignerSessionProvider designer={product.designer} productId={product.id} locale={locale}>
          <ProductPageStateProvider
            product={clientProduct as unknown as ProductData}
            locale={locale}
            primaryLocale={primaryLocale}
            currency={storeCurrency}
            syncVariantUrl
            {...variantProps}
          >
            <SectionRenderer
              theme={theme}
              sections={templateSections}
              locale={locale}
              primaryLocale={primaryLocale}
              pathPrefix={pathPrefix}
              storeSlug={storeSlug}
              motion={storeMotionOf(storeData)}
              product={clientProduct as ProductContext}
              currency={storeCurrency}
              preloaded={preloaded}
            />
            {appendedReviews && (
              <div className="pb-10">
                <ProductReviews reviews={appendedReviews} locale={locale} />
              </div>
            )}
          </ProductPageStateProvider>
        </DesignerSessionProvider>
        {/* Catalog mode only: the minimal "add to request" bar (last child). */}
        {catalogOn && (
          <AddToRequestSlot store={storeData} storeSlug={storeSlug} product={product} locale={locale} currency={storeCurrency} linkPrefix={lp} />
        )}
      </div>
    );
  }

  const translation =
    product.translations?.find((tr) => tr.locale === locale) ||
    product.translations?.find((tr) => tr.locale === 'en') ||
    product.translations?.[0];

  // JSON-LD: Product + BreadcrumbList. Built from data already in scope so it
  // costs nothing extra to render. URLs use the locale path-prefix form (no
  // prefix for primary locale, `/{locale}/...` for others).
  const storeBase = ldOrigin;
  const ldPrimary = storeData?.language_config?.primary_locale || 'en';
  const productUrl = productCanonical;
  const productLd = productJsonLd(translation);

  // Home › ancestors… › primary › product (M6 §2; no "Collections" index
  // crumb, so the trail stays short on mobile). The path comes from the API
  // (`primary_collection_path`, root → leaf); products without a primary
  // collection fall back to Home › Products › product.
  // Each crumb links to its hierarchical URL (M6.7): the node's `path`, or
  // the chain prefix for payloads without it.
  const primaryChain = resolvePrimaryCollectionPath(product);
  const collectionCrumbs = primaryChain.map((node, i) => ({
    slug: node.slug,
    name: collectionDisplayName(node, locale),
    href: collectionHref({ path: collectionPathInChain(primaryChain, i), slug: node.slug }),
  }));
  // Separator points along the reading direction (RTL for Arabic).
  const Crumb = locale === 'ar' ? ChevronLeft : ChevronRight;

  const breadcrumbLd = buildBreadcrumb([
    { name: t('common.home'), url: storeLocalePath(storeBase, locale, ldPrimary, '', pathPrefix) },
    ...(collectionCrumbs.length > 0
      ? [
          ...collectionCrumbs.map((c) => ({
            name: c.name,
            url: storeLocalePath(storeBase, locale, ldPrimary, c.href, pathPrefix),
          })),
        ]
      : [{ name: t('common.products'), url: storeLocalePath(storeBase, locale, ldPrimary, '/products', pathPrefix) }]),
    { name: translation?.title || 'Product', url: productUrl },
  ]);

  // The product's own FAQ, already rendered as a tab below. Marking it up lets
  // Google show the questions under the search result — the builder existed but
  // had never been called from anywhere.
  const faqLd = buildFaqPageFromProduct(product, locale, ldPrimary);

  // Store motion style on the built-in product page (no PRODUCT_TEMPLATE):
  // one fast surface of the motion engine. Undefined without the switch, so
  // the page keeps exactly its markup.
  const motion: MotionProp = storeMotionOf(storeData) ? 'scroll' : undefined;

  return (
    <div className="container mx-auto px-4 py-6 lg:py-10" dir={locale === 'ar' ? 'rtl' : 'ltr'} {...surface(motion, 'product', true)}>
      {/* M181: first child, so the variant is picked above the product markup. */}
      {abPayload && <AbExperiment payload={abPayload} />}
      {draftPreview && <ProductPreviewBanner storeSlug={storeSlug} />}
      {focus && <FocusedBackCapture />}
      {/* Markets app: translated slugs for the country switcher / banner. */}
      {storeData?.market && <MarketPathsRegistrar pathByLocale={productPathByLocale(product.translations)} />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJsonSafe(productLd) }}
      />
      {!focus && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(breadcrumbLd) }}
        />
      )}
      {faqLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: ldJsonSafe(faqLd) }}
        />
      )}
      {/* Breadcrumb (not in a focused storefront: its crumbs lead to pages
          that redirect to the external site). */}
      {!focus && (
      <nav className="mb-6 lg:mb-8 flex items-center flex-wrap gap-1 text-sm" aria-label="Breadcrumb">
        <Link href={`${lp}/`} className="text-gray-400 hover:text-gray-700 transition-colors">
          {t('common.home')}
        </Link>
        {collectionCrumbs.length > 0 ? (
          <>
            {collectionCrumbs.map((c) => (
              <span key={c.slug} className="contents">
                <Crumb className="w-3.5 h-3.5 text-gray-300 shrink-0" />
                <Link
                  href={`${lp}${c.href}`}
                  className="text-gray-400 hover:text-gray-700 transition-colors"
                >
                  {c.name}
                </Link>
              </span>
            ))}
          </>
        ) : (
          <>
            <Crumb className="w-3.5 h-3.5 text-gray-300 shrink-0" />
            <Link href={`${lp}/products`} className="text-gray-400 hover:text-gray-700 transition-colors">
              {t('common.products')}
            </Link>
          </>
        )}
        <Crumb className="w-3.5 h-3.5 text-gray-300 shrink-0" />
        <span className="text-gray-700 font-medium truncate max-w-50">
          {translation?.title || 'Product'}
        </span>
      </nav>
      )}

      <ProductDetailClient
        product={withProductReviews(projectProductForClient(product, locale, ldPrimary), 'inline')}
        locale={locale}
        primaryLocale={ldPrimary}
        currency={storeCurrency}
        langPrefix={lp}
        syncVariantUrl
        {...variantProps}
        {...(motion ? { motion } : null)}
      />
      {/* Catalog mode only: the minimal "add to request" bar (last child). */}
      {catalogOn && (
        <AddToRequestSlot store={storeData} storeSlug={storeSlug} product={product} locale={locale} currency={storeCurrency} linkPrefix={lp} />
      )}
    </div>
  );
}

// Cached via store-tagged reads (see lib/api.ts); a newly published
// PRODUCT_TEMPLATE or product edit refreshes on-demand through /api/revalidate.
// The owner's DRAFT product preview is read with `cache: 'no-store'` (preview
// cookie token, `singleReadOpts`), so a draft render never enters the data
// cache; the route itself is dynamic (cookies are read), never statically cached.