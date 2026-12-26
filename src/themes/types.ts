import type { TraderDetails } from '@/lib/traderDetails';
// Theme registry types. Themes are defined in code and referenced by `theme_key`
// in the Store table. Creators override individual tokens via `theme_customizations`.

import type { ComponentType, ReactNode } from 'react';
import type { HeroPageConfig } from '@/lib/hero';
import type { ListingPagination } from '@/lib/listingPaging';
import type { ExplorerInit } from '@/lib/listingFilters/explorer';
import type { SearchMeta } from '@/lib/searchMeta';
import type { StoreAppKey, StorefrontApps } from '@/lib/storeApps';
import type { MarketRoute } from '@/lib/market';
import type { CardExtras } from '@/lib/productCard/model';
import type { ProductCardStored } from '@/lib/productCard/settings';
import type { ChildLayout } from './sectionTree';
import type { BlogTemplateContext, BlogTemplateType } from '@/lib/blog/templateTypes';

// M185: the blog template contexts (lib/blog/templateTypes.ts).
export type {
  BlogCardProduct,
  BlogListingContext,
  BlogPostContext,
  BlogPreviewSample,
  BlogTemplateContext,
  BlogTemplateType,
} from '@/lib/blog/templateTypes';

export type LocalizedString = Record<string, string>;

// ── Design tokens ──────────────────────────────────────────────

export interface ColorTokens {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  // Text colours on primary/secondary/accent backgrounds. Unset (or blank)
  // = computed from the background for readable contrast (see mergeTokens).
  primaryContrast?: string;
  secondaryContrast?: string;
  accentContrast?: string;
  // Price text colour; unset = primary.
  price?: string;
  link?: string;
  /** Colour of a thin shadow around prices (0 0 1px); unset = no shadow. */
  priceShadow?: string;
  /** Highlight behind prices (marker); unset = none. */
  priceBg?: string;
  /** Sale / discount badge background and its label (label auto when unset). */
  sale?: string;
  saleContrast?: string;
}

export interface FontFamilies {
  heading: string;
  body: string;
}

export interface TypographyTokens {
  fontFamily: FontFamilies;
  /**
   * Optional font for Arabic-script text, per slot. It follows the Latin
   * family in the font stack, so it only draws characters that family lacks.
   * Values come from the curated list in lib/arabicFonts.ts.
   */
  fontFamilyArabic?: Partial<FontFamilies>;
  // Multipliers applied to a 16px base (e.g. 2.5 → 40px).
  scale: {
    h1: number;
    h2: number;
    h3: number;
    h4: number;
    h5: number;
    h6: number;
    body: number;
    small: number;
  };
  lineHeight: {
    heading: number;
    body: number;
  };
  fontWeight: {
    heading: number;
    body: number;
    bold: number;
  };
}

export interface SpacingTokens {
  radius: {
    sm: string;
    md: string;
    lg: string;
    full: string;
    /** Optional button radius (a px string); unset = each button's own default. */
    button?: string;
  };
  shadow: {
    sm: string;
    md: string;
    lg: string;
  };
  containerMaxWidth: string;
}

/** Product-page controls a store can restyle without touching the theme. */
export interface ProductTokens {
  /** Colour swatches of variant options and personalization palettes. */
  swatchShape: 'circle' | 'square';
}

export interface ThemeTokens {
  colors: ColorTokens;
  typography: TypographyTokens;
  spacing: SpacingTokens;
  /** Optional: themes without it render round swatches. */
  product?: ProductTokens;
}

// Deep-partial of tokens; what creators store as `theme_customizations`.
export type ThemeCustomizations = {
  colors?: Partial<ColorTokens>;
  typography?: {
    fontFamily?: Partial<FontFamilies>;
    fontFamilyArabic?: Partial<FontFamilies>;
    scale?: Partial<TypographyTokens['scale']>;
    lineHeight?: Partial<TypographyTokens['lineHeight']>;
    fontWeight?: Partial<TypographyTokens['fontWeight']>;
  };
  spacing?: {
    radius?: Partial<SpacingTokens['radius']>;
    shadow?: Partial<SpacingTokens['shadow']>;
    containerMaxWidth?: string;
  };
  product?: Partial<ProductTokens> & {
    /**
     * Enhanced product card (opt-in). Absent = the classic card everywhere
     * and no `card=1` on product requests. Not a design token: mergeTokens
     * ignores it; read through readProductCard (lib/productCard/settings.ts).
     */
    card?: ProductCardStored;
  };
  /**
   * Store-wide motion profile. Absent or 'default' = today's motion. Read
   * through motionAttrs (tokens.ts), which turns the other values into
   * data attributes on .store-root; the behaviour is CSS in globals.css.
   */
  motion?: {
    reveal?: 'default' | 'calm' | 'off';
    zoom?: 'default' | 'subtle' | 'off';
    /**
     * Creative engine switch (themes/creative/creativeAttrs.ts). Absent =
     * off; only `enabled: true` is ever stored. Unset options: smooth
     * scrolling and magnetic buttons on, page transition off.
     */
    creative?: { enabled: true; smooth?: 'off'; magnetic?: 'off'; transition?: 'curtain' };
  };
  /**
   * Store-wide custom CSS written by the owner (theme customizer). Owner
   * content, not a design token: mergeTokens ignores it and the store layout
   * renders it through sanitizeCustomCss (lib/customCss.ts).
   */
  customCss?: string;
};

// ── Section schema ─────────────────────────────────────────────

export type FieldType =
  | 'text'
  | 'textarea'
  | 'richtext'
  | 'number'
  | 'boolean'
  | 'color'
  | 'image'
  | 'url'
  | 'select'
  | 'menuPicker'
  | 'productPicker'
  | 'collectionPicker'
  | 'repeater'
  // Per-breakpoint image width/height object (`image_size`, see imageSizing.ts).
  | 'imageSize';

export interface FieldDefinition {
  key: string;
  type: FieldType;
  label: LocalizedString;
  description?: LocalizedString;
  required?: boolean;
  defaultValue?: unknown;
  // type-specific options
  maxLength?: number;
  min?: number;
  max?: number;
  options?: { value: string; label: LocalizedString }[]; // for `select`
  fields?: FieldDefinition[]; // for `repeater`
  // Most rows a repeater accepts (unset = unlimited). Mirrors the dashboard
  // FieldDefinition; the section renders at most this many items.
  maxItems?: number;
  // Conditional visibility inside a repeater — show only when sibling `key`'s
  // value is in `in`. Mirrors the dashboard FieldDefinition.
  showIf?: { key: string; in: string[] };
  // Page types where the inspector offers this field (e.g. the dynamic
  // source fields only on PRODUCT_TEMPLATE). Omitted = every page type.
  // Mirrors the dashboard FieldDefinition.
  pageTypes?: SectionPageType[];
}

export type SectionPageType =
  | 'HOME'
  | 'STATIC'
  | 'LANDING'
  | 'PRODUCT_TEMPLATE'
  // Per-product page content (M180): sections rendered at the slot of the
  // product template. Mirrors the dashboard page-type union.
  | 'PRODUCT_CONTENT'
  | 'HEADER'
  | 'FOOTER'
  | 'CATALOG_TEMPLATE'
  | 'COLLECTION_TEMPLATE'
  // M185: blog builder templates (store app `blog`).
  | BlogTemplateType;

export interface SectionSchema {
  id: string;
  label: LocalizedString;
  icon?: string;
  // 'product': the separate product blocks of a PRODUCT_TEMPLATE.
  category: 'showcase' | 'content' | 'commerce' | 'social' | 'layout' | 'header' | 'footer' | 'product';
  description?: LocalizedString;
  // Keys from `schema` that hold translatable content (per-locale).
  // Everything else lives in `settings` (single value across locales).
  translatable: string[];
  schema: FieldDefinition[];
  // Page types where this section can be added. Defaults to "everywhere
  // except HEADER/FOOTER" so chrome-specific sections (header-bar, footer-
  // columns) don't pollute regular HOME/STATIC/LANDING palettes, and
  // page-content sections (hero, products, etc.) don't pollute the chrome
  // palettes. Omit on chrome-only sections and pass ['HEADER'] or ['FOOTER'].
  pageTypes?: Array<
    | 'HOME'
    | 'STATIC'
    | 'LANDING'
    | 'PRODUCT_TEMPLATE'
    | 'PRODUCT_CONTENT'
    | 'HEADER'
    | 'FOOTER'
    | 'CATALOG_TEMPLATE'
    | 'COLLECTION_TEMPLATE'
    | BlogTemplateType
  >;
  // Also allowed in the HEADER and FOOTER builders, on top of the page types
  // above (or of the default when `pageTypes` is omitted). For sections that
  // make sense both in page content and in the store chrome (embed-code).
  chrome?: boolean;
  // Store app the section belongs to. Data for the builder palette and for
  // tests only: the storefront renderer does not read it (such a section
  // gates itself). Absent on every section that needs no app.
  requiresApp?: StoreAppKey;
}

export interface SectionInstance {
  id: string;
  section_key: string;
  settings: Record<string, unknown>;
  // Ordered among siblings (sections that share the same `parent_id`).
  sort_order: number;
  is_hidden?: boolean;
  // Parent layout container (layout-row / layout-column / layout-grid).
  // Absent or null = root section. See themes/sectionTree.ts.
  parent_id?: string | null;
  // Per-locale content rows. Array form matches what the API serialises and
  // what's stored in version snapshots, so we don't have to convert at every
  // boundary. The renderer picks one row per request.
  translations: Array<{ locale: string; content: Record<string, unknown> }>;
}

// Lightweight shape of a product for magic sections to consume. Mirrors the
// shape returned by `GET /storefront/:slug/products/:productSlug`. Kept loose
// (Record<string, unknown> values) so storefront API tweaks don't break themes.
export interface ProductContext {
  id: string;
  /** Publication state; 'DRAFT' only in the owner's product preview (add to cart disabled). */
  status?: string;
  base_price: number;
  compare_at_price?: number;
  /** b2b app only: estimated tax rate (2500 = 25 %) for the company net view. */
  tax_rate_bp?: number | null;
  translations: Array<{
    locale: string;
    title?: string;
    description?: string;
    /** M4.4: short summary HTML (sanitized by the API), shown above the description. */
    short_description?: string | null;
    slug?: string;
  }>;
  images: Array<{
    url: string;
    alt_text?: string | null;
    /** M170 A: alt text per locale; the API omits the key when the image has none. */
    alt_translations?: Record<string, string> | null;
    sort_order?: number;
  }>;
  variants?: Array<{
    id: string;
    price: number;
    compare_at_price?: number;
    stock?: number;
    sku?: string;
    variant_values?: Array<{ option_name: string; option_value: string }>;
  }>;
  faqs?: Array<{ translations: Array<{ locale: string; question?: string; answer?: string }> }>;
  // Marketplace vendor - only present when the store enabled "show vendor
  // name"; null/absent everywhere else, so sections must treat it as optional.
  vendor?: { id?: string; company_name: string; logo_url?: string | null } | null;
  /** M171: approved reviews of the product; only with the store app `reviews` on. */
  reviews?: import('@/lib/reviews').ProductReviewsData;
  // Catch-all so themes can read fields we haven't typed yet without ts-errors.
  [extra: string]: unknown;
}

// ── Listing context (CATALOG_TEMPLATE / COLLECTION_TEMPLATE) ───────
// Mirrors what the /products and /collections/[handle] routes already load.
// The route computes everything (filtering, sorting, hero config) and the
// `product-listing` magic section only renders it — exactly like `product`
// for PRODUCT_TEMPLATE. Kept loose (index signature) so storefront API tweaks
// don't break themes.

export interface ListingProduct {
  id: string;
  /** b2b app only: estimated tax rate for the company net view. */
  tax_rate_bp?: number | null;
  base_price: number;
  compare_at_price?: number;
  created_at?: string;
  translations: Array<{ locale: string; title?: string; slug?: string }>;
  images: Array<{ url: string }>;
  promotions?: unknown[];
  // Marketplace vendor (optional; see ProductContext.vendor).
  vendor?: { company_name: string } | null;
  /** Card model (lib/productCard/model.ts); attached only for stores with card settings. */
  card?: CardExtras;
  [extra: string]: unknown;
}

export interface ListingCollection {
  id: string;
  slug: string;
  is_active?: boolean;
  thumbnail_url?: string | null;
  translations: Array<{
    locale: string;
    name: string;
    /** Short description HTML — shown in the hero under the title. */
    description?: string | null;
    /** M6.2: long SEO description HTML (sanitised by the API) — shown below the products. */
    long_description?: string | null;
  }>;
  /** M6.7: slugs root → self; the API sends it on every public node. */
  path?: string[];
  children?: ListingCollection[];
}

export interface ListingContext {
  kind: 'catalog' | 'collection';
  /** Already filtered + sorted by the route. */
  products: ListingProduct[];
  /** Creator category TREE for the catalog pills; empty on collection pages (children come from `collection`). */
  collections: ListingCollection[];
  /** The current collection (kind === 'collection'). */
  collection?: ListingCollection;
  /** Ancestors of `collection`, root first (M6 §3); the collection itself is not included. */
  collectionPath?: ListingCollection[];
  query: { search?: string; sort?: string; category?: string; creator_category?: string };
  /** store.theme.hero.products | .collections (raw, unresolved). */
  hero?: HeroPageConfig;
  /** '/products' or `/collections/<root>/<child>/<self>` (M6.7 hierarchical path, no locale prefix). */
  basePath: string;
  isFiltered: boolean;
  /**
   * Server mode only (catalogue above LISTING_SERVER_THRESHOLD): `products`
   * is the first page and the section appends the next ones. Absent on a
   * legacy listing, which then renders exactly as before.
   */
  pagination?: ListingPagination;
  /**
   * Filtered listing (store setting `theme_customizations.listing`): the
   * section renders the explorer in place of its search, pills, sort and
   * grid. Absent = the section renders as before.
   */
  explorer?: ExplorerInit;
  /**
   * Smart search (store app): `search_meta` of the listing's request. The
   * section shows the "showing results for / did you mean" line from it.
   * Absent = no line.
   */
  searchMeta?: SearchMeta;
}

// A single navigation menu item. `parent_id` enables nesting (dropdowns /
// mega-menu groups); flat menus leave it null. `label_i18n` holds per-locale
// label overrides; `label` is the primary-locale value + fallback.
export interface NavMenuItem {
  id: string;
  parent_id?: string | null;
  label: string;
  label_i18n?: Record<string, string>;
  url: string;
  open_in_new_tab?: boolean;
  /** M6 §4: what the item points at; `url` is always the rendered link. */
  kind?: 'CUSTOM' | 'PAGE' | 'COLLECTION' | 'PRODUCT';
  /** M6 §4: id of the picked page / collection / product (null for CUSTOM). */
  resource_id?: string | null;
}

// A named navigation menu the creator built once and references by `key`
// from chrome sections.
export interface NavMenu {
  id: string;
  key: string;
  name: string;
  items: NavMenuItem[];
}

// Global store context — populated only when StoreLayout renders chrome
// (HEADER / FOOTER) sections. Regular page sections leave it undefined since
// they don't need to know about store-wide nav or logos.
export interface StoreContext {
  storeName: string;
  storeDescription?: string;
  logoUrl?: string;
  primaryLocale: string;
  secondaryLocales: string[];
  /** Published static pages — used by header nav / footer link fallback. */
  pages: Array<{ slug: string; translations: { locale: string; title: string }[] }>;
  /** Navigation menus keyed by their `key`. Chrome sections look up a menu
   *  by the key the creator selected, then render its items. */
  menus?: NavMenu[];
  /** Enabled store apps (normalized `apps` block of `storefront.getStore`).
   *  Lets sections gate UI on an app without a client hook. */
  apps?: StorefrontApps;
  /** Market the request is served in (markets app); absent otherwise. */
  market?: MarketRoute | null;
  /** Every LIVE market of the store (markets app); absent otherwise. */
  markets?: MarketRoute[];
  /** Store-level social profile URLs (`theme.socials`, keyed by platform).
   *  Fallback for a SocialIcons item left at its platform-root default. */
  socials?: Partial<Record<string, string>>;
  /**
   * Seller of record for the footer's company details block:
   * `store.seller_details` (platform operator on MARKETPLACE stores), else
   * `store.trader_details`.
   */
  traderDetails?: TraderDetails | null;
}

/** Resolve a menu's items by key from a StoreContext. When `locale` is
 *  passed, each item's `label` is resolved to the locale-specific value
 *  (`label_i18n[locale]`) falling back to the base `label`. Returns [] when
 *  the key is missing so callers can fall back to their inline items. */
export function resolveMenuItems(
  ctx: StoreContext | undefined,
  key: string | undefined,
  locale?: string,
): NavMenuItem[] {
  if (!ctx?.menus || !key) return [];
  const items = ctx.menus.find((m) => m.key === key)?.items ?? [];
  if (!locale) return items;
  return items.map((it) => ({
    ...it,
    label: it.label_i18n?.[locale] || it.label,
  }));
}

// Props passed by the storefront renderer to every section component.
// `product` is populated for sections rendered inside a PRODUCT_TEMPLATE page
// or any context where the current product is known. Magic sections read from
// it; regular sections ignore it.
export interface SectionRenderProps {
  settings: Record<string, unknown>;
  content: Record<string, unknown>;
  locale: string;
  // Store's primary locale. Sections that build URLs use it to keep the
  // canonical form (no `?lang=`) for the primary locale and add it only for
  // secondary locales — matching the product page's own canonical convention.
  primaryLocale: string;
  // M156: the request's URL prefix on a locale-path market ('' root,
  // '/de-at', '/ar'). Passed ONLY there, so every other render keeps its
  // props; link builders hand it to `sectionHref` / `storeLocalePrefix`,
  // which fall back to the `/<locale>` formula when it is undefined.
  pathPrefix?: string;
  storeSlug: string;
  product?: ProductContext;
  // Populated for sections rendered inside a CATALOG_TEMPLATE /
  // COLLECTION_TEMPLATE page. Only the `product-listing` magic section reads it.
  listing?: ListingContext;
  // Populated on the four blog template pages (M185). Only `blog-listing` /
  // `blog-article` read it; absent on every other render.
  blog?: BlogTemplateContext;
  currency?: string;
  // Populated by StoreLayout when rendering HEADER / FOOTER chrome. Undefined
  // for page sections — they shouldn't depend on global store data.
  storeContext?: StoreContext;
  // True when the section is rendered inside the published HEADER / FOOTER
  // of the storefront (SectionRenderer chrome mode). Sections that add their
  // own spacing can drop it there (embed-code). Undefined on content pages
  // and in the builder preview.
  chrome?: boolean;
  // Data a route fetched server-side for this section instance (M6.4, see
  // lib/preloadSections.ts). Shape is section-specific; a section that gets
  // it renders from it on the server and skips its mount fetch. Undefined in
  // the builder preview and whenever the preload failed — the section then
  // fetches client-side as before.
  preloaded?: unknown;
  // ── Layout containers only (layout-row / layout-column / layout-grid) ──
  // The renderer passes these three props to container sections only, so the
  // props of every other section stay exactly as before.
  /** Id of the container section itself (scopes its CSS). */
  sectionId?: string;
  /** Already rendered child sections, in sibling order. */
  layoutChildren?: LayoutChildNode[];
  /**
   * True inside the dashboard builder preview (empty-container placeholder).
   * Also passed (true/false) to product blocks (schema category 'product'),
   * which show a "no data" placeholder only in the builder preview.
   */
  builderPreview?: boolean;
  /**
   * Store motion style (themes/creative). Passed ONLY when the store switched
   * it on and the section did not opt out ("_style.motion": "none"); every
   * other render keeps exactly the props it had. 'intro' = the first section
   * of the page (its motion plays on load, CSS only), 'scroll' = it plays
   * when the section enters the viewport. Sections spread the recipe helpers
   * of themes/creative/recipes.ts with it; undefined makes them return nothing.
   */
  motion?: 'intro' | 'scroll';
}

/** One rendered child handed to a layout container. */
export interface LayoutChildNode {
  id: string;
  sectionKey: string;
  /** Sanitised `settings._layout` of the child. */
  layout: ChildLayout;
  /** The child draws a divider line (spacer with show_divider). */
  divider?: boolean;
  /** The child's full wrapper (scope class `s-<id>`), ready to place. */
  node: ReactNode;
}

export interface SectionDefinition {
  schema: SectionSchema;
  Component: ComponentType<SectionRenderProps>;
  // Gets `storeContext` (menus, socials, store name…). Off by default: a
  // client section would serialise the whole context into the RSC payload.
  needsStoreContext?: boolean;
  // Gets an explicit `builderPreview` boolean (placeholders shown only in
  // the builder). Off by default so existing sections keep their props.
  needsBuilderPreview?: boolean;
  // Defaults used when the section is added from the palette.
  defaultSettings?: Record<string, unknown>;
  defaultContent?: Record<string, unknown>;
}

// ── Theme definition ───────────────────────────────────────────

export interface ThemeLayoutProps {
  storeSlug: string;
  locale: string;
  storeName: string;
  storeDescription?: string;
  logoUrl?: string;
  children: ReactNode;
  // Hooks for storefront-supplied chrome (header dropdowns, footer pages, etc.)
  headerSlot?: ReactNode;
  footerSlot?: ReactNode;
}

export interface Theme {
  key: string;
  label: LocalizedString;
  description: LocalizedString;
  previewImage?: string;
  tokens: ThemeTokens;
  // Sections available to this theme (keys map to `sections[key]`).
  sections: Record<string, SectionDefinition>;
  // Default sections inserted when a creator first picks this theme on a Home page.
  defaultHomeSections: Array<{ section_key: string; settings?: Record<string, unknown>; content?: Record<string, unknown> }>;
  // The theme's outer layout (header + footer + page chrome).
  Layout: ComponentType<ThemeLayoutProps>;
}

export type ThemeRegistry = Record<string, Theme>;
