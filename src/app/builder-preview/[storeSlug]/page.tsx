import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { storefront } from '@/lib/api';
import { collectionHref, collectionPathFromTree } from '@/lib/collectionPath';
import { listingProjector, type StorefrontProductRow } from '@/lib/listing';
import { BuilderPreviewClient } from '@/themes/BuilderPreviewClient';
import { StoreProviders } from '@/components/providers/StoreProviders';
import { normalizeStoreTax, type StoreTaxConfig } from '@/lib/tax';
import { normalizeStoreApps } from '@/lib/storeApps';
import { hasSupplierSync } from '@/lib/productCard/settings';
import { adoptPreviewBrand } from '@/themes/builderPreviewHelpers';
import { PRODUCT_CONTENT_PAGE_TYPE } from '@multi-stores/core/product-content';
import { isBlogTemplateType } from '@/lib/blog/templateContext';
import { storeBrandName, type StoreBrandInput } from '@/lib/storeBrand';
import { storeLocales, defaultLocale } from '@/i18n/config';
import { loadMessages } from '@/i18n/loadMessages';
import type { StoreHero } from '@/lib/hero';
import type {
  ListingCollection,
  ListingContext,
  ProductContext,
  StoreContext,
  ThemeCustomizations,
} from '@/themes/types';

interface StoreLite {
  name?: string;
  description?: string;
  logo_url?: string;
  theme_key?: string;
  theme_customizations?: ThemeCustomizations;
  theme?: { hero?: StoreHero; primaryColor?: string; secondaryColor?: string };
  currency?: string;
  /** Tax settings — drives the price suffix in previewed product sections. */
  tax?: StoreTaxConfig | null;
  pages?: Array<{ slug: string; translations: { locale: string; title: string }[] }>;
  language_config?: {
    primary_locale?: string;
    secondary_locales?: string[];
  } | null;
  /** Enabled store apps (raw `apps` block, normalized below). */
  apps?: unknown;
}

interface BuilderPreviewProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ locale?: string; type?: string }>;
}

// Builder preview route. Lives outside /store/[storeSlug] so it does not
// inherit the production header/footer chrome — the iframe is a clean canvas
// the dashboard drives via postMessage. When previewing a PRODUCT_TEMPLATE,
// the route grabs a real published product so magic sections render with live
// data; CATALOG_TEMPLATE / COLLECTION_TEMPLATE get a sample listing built from
// the store's live products and collections. A PRODUCT_CONTENT page (M180,
// the content of one product) gets no server-side sample: the dashboard posts
// the real product it belongs to, and the client wraps the sections in the
// same product state as a PRODUCT_TEMPLATE preview from then on. The four
// blog templates (M185) get no server sample either: the dashboard posts an
// owner-read blog sample.
// StoreProviders wraps the tree so client sections (AddToCart) can use
// the cart hook even though no item is actually addable here.
export default async function BuilderPreviewPage({
  params,
  searchParams,
}: BuilderPreviewProps) {
  const { storeSlug } = await params;
  const { locale, type } = await searchParams;

  let store: StoreLite;
  try {
    store = (await storefront.getStore(storeSlug)) as StoreLite;
  } catch {
    notFound();
  }

  const primaryLocale = store.language_config?.primary_locale || 'en';
  const secondaryLocales = store.language_config?.secondary_locales || [];
  const themeKey = store.theme_key || 'minimal';
  const customizations = store.theme_customizations || {};
  const currency = store.currency || 'EUR';

  let sampleProduct: ProductContext | undefined;
  if (type === 'PRODUCT_TEMPLATE') {
    try {
      const p = (await storefront.getSampleProduct(storeSlug)) as ProductContext | null;
      if (p) sampleProduct = p;
    } catch {
      // Soft-fail — the magic section placeholders show a helpful empty state.
    }
  }

  // Sample listing for the listing templates. Mirrors what the /products and
  // /collections/[handle] routes inject, minus filters: the first 12 products
  // (the API answers at most `limit`; the slice keeps an older API that
  // ignored it safe) and the creator
  // category tree. COLLECTION_TEMPLATE stands in the first active collection
  // for the real handle. Soft-fails to undefined so the section shows its
  // placeholder instead of the preview crashing.
  let listing: ListingContext | undefined;
  if (type === 'CATALOG_TEMPLATE' || type === 'COLLECTION_TEMPLATE') {
    try {
      const isCollection = type === 'COLLECTION_TEMPLATE';
      const previewLocale = locale || primaryLocale;
      const tree = ((await storefront.getCreatorCategories(storeSlug)) as ListingCollection[] | null) || [];
      const flatten = (nodes: ListingCollection[]): ListingCollection[] =>
        nodes.flatMap((n) => [n, ...flatten(n.children || [])]);
      const collection = isCollection ? flatten(tree).find((c) => c.is_active !== false) : undefined;
      if (!isCollection || collection) {
        const params: Record<string, string> = { locale: previewLocale, limit: '12' };
        if (collection) params.creator_category = collection.slug;
        // Always with the card fields and the card model: the owner toggles
        // the product card in the customizer and the preview follows without
        // a new request (the classic card ignores both).
        // A supplier_sync store asks for the trimmed card, as its live routes do.
        params.card = hasSupplierSync(store.apps) ? '2' : '1';
        const products = (((await storefront.getProducts(storeSlug, params)) as StorefrontProductRow[] | null) || [])
          .slice(0, 12)
          .map(listingProjector(true, undefined, previewLocale));
        listing = {
          kind: isCollection ? 'collection' : 'catalog',
          products,
          collections: tree,
          collection,
          query: {},
          hero: isCollection ? store.theme?.hero?.collections : store.theme?.hero?.products,
          basePath: collection
            ? collectionHref({ path: collection.path ?? collectionPathFromTree(tree, collection.id), slug: collection.slug })
            : '/products',
          isFiltered: false,
        };
      }
    } catch {
      listing = undefined;
    }
  }

  // Navigation menus so chrome sections (Header/Footer) resolve a selected
  // menu key in the preview exactly as they do on the live storefront.
  let menus: StoreContext['menus'] = [];
  try {
    menus = (await storefront.getMenus(storeSlug)) as StoreContext['menus'];
  } catch {
    menus = [];
  }

  const storeContext: StoreContext = {
    storeName: store.name || '',
    storeDescription: store.description,
    logoUrl: store.logo_url,
    primaryLocale,
    secondaryLocales,
    pages: (store.pages || []) as StoreContext['pages'],
    menus,
  };

  // This route lives outside the locale middleware, so load messages directly
  // for the preview locale and provide them. Needed by sections that reuse
  // storefront components built on next-intl (e.g. the product-page section,
  // which renders ProductDetailClient → useTranslations).
  // Every storefront locale ('ku' included) previews in its own strings;
  // loadMessages fills untranslated 'ku' strings from English.
  const activeLocale = locale && (storeLocales as readonly string[]).includes(locale) ? locale : (
    (storeLocales as readonly string[]).includes(primaryLocale) ? primaryLocale : defaultLocale
  );
  const messages = await loadMessages(activeLocale);

  // Enabled store apps and tax settings, as the live store layout provides
  // them. The product sections gate on the apps: without the personalization
  // app the product form fell back to the legacy custom fields, so fields
  // placed before the variants (namez A) rendered after the picker and the
  // Classic 'before_variants' personalization block showed its empty
  // placeholder. A store that is not LIVE answers this anonymous read with
  // its "coming soon" shell (no apps, no tax, no currency): the dashboard
  // posts the owner's read of all three, adopted by BuilderPreviewClient.
  const storeApps = normalizeStoreApps(store.apps);
  const storeTax = normalizeStoreTax(store.tax);

  return (
    <StoreProviders locale={activeLocale} storeSlug={storeSlug} storeCurrency={currency} storeTax={storeTax} storeApps={storeApps}>
      <NextIntlClientProvider locale={activeLocale} messages={messages}>
        <BuilderPreviewClient
          storeSlug={storeSlug}
          initial={{
            themeKey,
            customizations,
            sections: [],
            locale: locale || primaryLocale,
            primaryLocale,
            product: sampleProduct,
            listing,
            currency,
            storeContext,
            apps: storeApps,
            tax: storeTax,
            // Legacy brand colours of a LIVE store (the dashboard posts the
            // owner's read for a store that is not LIVE).
            brand: adoptPreviewBrand(store.theme, undefined),
            // Spread only for a content page, so every other preview keeps
            // exactly the initial state it had.
            ...(type === PRODUCT_CONTENT_PAGE_TYPE ? { productContent: true as const } : null),
            // M185: a blog template. No server sample: the dashboard posts the
            // owner-read blog sample (UPDATE_SECTIONS.blog).
            // Byline of a sample post without an author. The store read carries the
            // whole `theme` block (seo.brandName); StoreLite types only part of it.
            ...(isBlogTemplateType(type) ? { blogTemplate: type, blogStoreName: storeBrandName(store as unknown as StoreBrandInput) || store.name || '' } : null),
          }}
        />
      </NextIntlClientProvider>
    </StoreProviders>
  );
}

export const dynamic = 'force-dynamic';

// An editing surface that renders a store's unpublished draft — it must never
// be indexed, and it duplicates real storefront content if it were.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};
