// JSON-LD structured-data builders for the storefront. Each function returns a
// schema.org object that can be serialised into a <script type="application/ld+json">
// tag. Keep them pure — no fetching, no React — so they're cheap to call from
// any server component.

import { stripHtmlToText } from './collectionSeo';

interface OrganizationInput {
  name: string;
  url: string;
  /** Stable node id (`<origin>/#organization`, M161 B3); offers link to it. */
  id?: string;
  /** Another name of the store (the localized store name), when different. */
  alternateName?: string;
  logo?: string;
  description?: string;
  sameAs?: string[];
  email?: string;
  phone?: string;
}

export function buildOrganization(input: OrganizationInput) {
  // The store description is saved by a rich-text editor; schema.org wants
  // plain text, not `<p>…</p>` (Namez 2026-11-20).
  const description = stripHtmlToText(input.description);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    ...(input.id ? { '@id': input.id } : {}),
    name: input.name,
    ...(input.alternateName && input.alternateName !== input.name ? { alternateName: input.alternateName } : {}),
    url: input.url,
    ...(input.logo ? { logo: input.logo } : {}),
    ...(description ? { description } : {}),
    ...(input.sameAs?.length ? { sameAs: input.sameAs } : {}),
    ...(input.email || input.phone
      ? {
          contactPoint: {
            '@type': 'ContactPoint',
            ...(input.email ? { email: input.email } : {}),
            ...(input.phone ? { telephone: input.phone } : {}),
            contactType: 'customer service',
          },
        }
      : {}),
  };
}

interface WebSiteInput {
  name: string;
  url: string;
  /** Optional search URL template (e.g. https://shop.example/?q={search_term_string}). */
  searchUrlTemplate?: string;
  /** `@id` of the store's Organization node (M161 B3). */
  publisherId?: string;
}

export function buildWebSite(input: WebSiteInput) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: input.name,
    url: input.url,
    ...(input.publisherId ? { publisher: { '@id': input.publisherId } } : {}),
    ...(input.searchUrlTemplate
      ? {
          potentialAction: {
            '@type': 'SearchAction',
            target: input.searchUrlTemplate,
            'query-input': 'required name=search_term_string',
          },
        }
      : {}),
  };
}

interface ProductInput {
  name: string;
  description?: string;
  url: string;
  images: string[];
  sku?: string;
  /** Manufacturer part number; the key is emitted only when set. */
  mpn?: string;
  brand?: string;
  price: number;
  priceCurrency: string;
  availability?: 'InStock' | 'OutOfStock' | 'PreOrder';
  /**
   * M171: `aggregateRating` + `review` of the product's approved reviews
   * (`reviewsLd` in lib/reviews). Both keys are added only when given, so a
   * product without reviews keeps exactly the same JSON-LD.
   */
  reviewMarkup?: { aggregateRating: object; review: object[] };
  /**
   * Product video: VideoObject entries (see buildVideoObjectsJsonLd in
   * lib/productVideo). `subjectOf` is added only for a non-empty list, so a
   * product without video keeps exactly the same JSON-LD.
   */
  videos?: object[];
  /** `@id` of the selling Organization (M161 B3): `offers.seller`. */
  sellerId?: string;
  /** OfferShippingDetails list (M161 B6): `offers.shippingDetails`. */
  shippingDetails?: object[];
  /** MerchantReturnPolicy (one or several, M170 C): `offers.hasMerchantReturnPolicy`. */
  returnPolicy?: object | object[];
  /**
   * Replaces the single Offer (M161 B4: an AggregateOffer for a product with
   * more variants than the ProductGroup cap). `price` is then ignored.
   */
  offers?: object;
}

/** schema.org reference to a node by `@id`. */
export function ldRef(id: string): { '@id': string } {
  return { '@id': id };
}

export function buildProduct(input: ProductInput) {
  const availability = input.availability || 'InStock';
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.images.length ? { image: input.images } : {}),
    // The page URL (the canonical), next to offers.url (M161 B1).
    url: input.url,
    ...(input.sku ? { sku: input.sku } : {}),
    ...(input.mpn ? { mpn: input.mpn } : {}),
    ...(input.brand ? { brand: { '@type': 'Brand', name: input.brand } } : {}),
    offers: input.offers ?? {
      '@type': 'Offer',
      url: input.url,
      price: input.price.toFixed(2),
      priceCurrency: input.priceCurrency,
      availability: `https://schema.org/${availability}`,
      ...(input.sellerId ? { seller: ldRef(input.sellerId) } : {}),
      ...(input.shippingDetails?.length ? { shippingDetails: input.shippingDetails } : {}),
      ...(input.returnPolicy && (!Array.isArray(input.returnPolicy) || input.returnPolicy.length)
        ? { hasMerchantReturnPolicy: input.returnPolicy }
        : {}),
    },
    ...(input.reviewMarkup
      ? { aggregateRating: input.reviewMarkup.aggregateRating, review: input.reviewMarkup.review }
      : {}),
    ...(input.videos?.length ? { subjectOf: input.videos } : {}),
  };
}

/**
 * A listing page (a collection, or the catalogue) described as a CollectionPage
 * whose mainEntity is the ordered list of products on it. This tells search
 * engines the page IS a product listing rather than leaving them to infer it
 * from markup, and is what makes listing pages eligible for list-style results.
 *
 * Only the items actually rendered on the page belong here — a list that
 * disagrees with the visible content is a structured-data violation.
 */
export function buildCollectionPage(input: {
  name: string;
  description?: string;
  url: string;
  items: { name: string; url: string; image?: string }[];
}) {
  if (!input.items.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    url: input.url,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: input.items.length,
      itemListElement: input.items.map((item, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: item.name,
        url: item.url,
        ...(item.image ? { image: item.image } : {}),
      })),
    },
  };
}

interface BreadcrumbItem {
  name: string;
  url: string;
}

export function buildBreadcrumb(items: BreadcrumbItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

interface FaqItem {
  question: string;
  answer: string;
}

export function buildFaqPage(items: FaqItem[]) {
  if (!items.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((q) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: q.answer,
      },
    })),
  };
}

/**
 * Twitter card metadata for a page.
 *
 * The builder's SEO dialog has always collected and saved a `twitter_card`
 * choice, but no Twitter tag was ever emitted anywhere in the storefront — the
 * setting looked applied and did nothing. Falls back to the page's OG title,
 * description and image, which is what a card should mirror anyway.
 */
export function buildTwitterMeta(opts: {
  card?: string;
  title?: string;
  description?: string;
  image?: string;
}): {
  card: 'summary' | 'summary_large_image';
  title?: string;
  description?: string;
  images?: string[];
} | undefined {
  const { card, title, description, image } = opts;
  if (!title && !description && !image) return undefined;
  return {
    // Only the two types the editor offers; anything else (or nothing) gets
    // the large-image card, which is the better default for a shop.
    card: card === 'summary' ? 'summary' : 'summary_large_image',
    title: title || undefined,
    description: description || undefined,
    images: image ? [image] : undefined,
  };
}

/**
 * Safely embed a JSON-LD object inside a <script> tag. Escaping `</` prevents a
 * stray `</script>` inside user-supplied content from breaking out of the tag.
 */
export function ldJsonSafe(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
