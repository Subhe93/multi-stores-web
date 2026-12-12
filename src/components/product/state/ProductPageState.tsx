'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { labelsForLocale, optionValueLabel } from '@/lib/variantOptionLabels';
import { resolveImageAlt } from '@/lib/imageAlt';
import { VARIANT_QUERY_PARAM, writeVariantParam } from '@/lib/variantParam';
import { useTranslations } from 'next-intl';
import { usePersonalizationApp } from '@/components/product/personalization/usePersonalizationApp';
import { pieceOneOptionKeys, pieceOneRepeater } from '@/components/product/personalization/model';
import { focusFirstMissing, focusPersonalizationField } from '@/components/product/usePersonalizationFields';
import { useAddToCartLine } from '@/components/product/useAddToCartLine';
import type { POptionConfig } from '@multi-stores/core/personalization/types';
import type { ProductData } from '@/components/product/ProductDetailClient';
import type { DesignedLine } from '@/components/designer/DesignerInline';
import { resolveMediaUrl } from '@/lib/api';
import type { LineSource } from '@/lib/cartLine';
import { productRequiresShipping } from '@/lib/requiresShipping';
import { uploadCustomerFile, UPLOAD_RATE_LIMITED } from '@/lib/customerUpload';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { useApiError } from '@/lib/useApiError';
import { computeBundlePricing } from '@/lib/bundle';
import { clampQty, effectiveMax, productStockBound, readMaxPerOrder, readQtyParam, simpleProductStock } from '@/lib/productQuantity';
import {
  buildGalleryMedia,
  toGalleryVideoItems,
  type GalleryItem,
  type GalleryVideoItem,
} from '@/lib/productVideo';

// ── Shared product page state ─────────────────────────────
//
// One source of truth for everything a product page knows about the
// shopper's choices: selected variant and option picks, quantity, bundle
// offer, personalization (one `usePersonalizationApp` call), customer upload,
// the gallery order, the full price chain, stock, add-to-cart and its
// toasts, and the active tab. `ProductDetailClient` (the monolith
// `product-page` section and the fallback product route) reads it, and so
// will the separate product blocks of a PRODUCT_TEMPLATE, so every block on
// one page shows the same variant, price and gallery.

export type ProductTabId = 'description' | 'specifications' | 'faq';

export interface ProductGalleryImage {
  id: string;
  url: string;
  alt: string;
}

type Variant = NonNullable<ProductData['variants']>[number];
type Bundle = NonNullable<ProductData['bundles']>[number];
type BundleOffer = Bundle['offers'][number];

export interface SelectedBundleOffer {
  bundle: Bundle;
  offer: BundleOffer;
  translation: BundleOffer['translations'][number] | undefined;
}

export interface ProductPageStateProviderProps {
  product: ProductData;
  locale?: string;
  /** Store primary locale; the fallback when `locale` has no translation. */
  primaryLocale?: string;
  currency?: string;
  /**
   * M170 B: the variant `?variant=<id>` names (validated by the route with
   * `variantFromQuery`). It is selected on the first render, so the server
   * HTML shows its price, stock and image. Undefined = today's start.
   */
  initialVariantId?: string;
  /**
   * M170 B: keep `?variant=` of the address bar in step with the selection
   * (`history.replaceState`). Only the product route turns it on; the
   * quick-add dialog and the builder preview never write the URL.
   */
  syncVariantUrl?: boolean;
  children?: ReactNode;
}

function useProductPageStateValue({
  product,
  locale = 'en',
  primaryLocale = 'en',
  currency = 'EUR',
  initialVariantId,
  syncVariantUrl = false,
}: Omit<ProductPageStateProviderProps, 'children'>) {
  const t = useTranslations();
  const apiError = useApiError();
  // Shared add-to-cart (M5 D31): same line metadata as the theme section,
  // "added" confirmation with its timer cleared on unmount (D28).
  const { addLine, addDesignLine, justAdded: addedToCart, markAdded } = useAddToCartLine();
  const variants = useMemo(() => product.variants || [], [product.variants]);
  const variantOptionKeys = useMemo(
    () => Array.from(new Set(variants.flatMap((v) => Object.keys(v.options || {})))),
    [variants],
  );
  // M159: display labels of the option names / values in the page locale
  // (null = canonical text). Keys and selections stay canonical. No
  // `locale === primaryLocale` shortcut: on a market page `primaryLocale` is
  // the market default (e.g. `en` on namez.shop), not the store's canonical
  // language, and the canonical row never carries labels anyway.
  const optionLabels = useMemo(
    () => labelsForLocale(product.translations, locale),
    [product.translations, locale],
  );

  // ── State ─────────────────────────────────────────────
  // M170 B: the variant named by `?variant=`, else the only variant. The
  // server and the first client render start from the same value.
  const initialVariant = useMemo(
    () =>
      (initialVariantId ? variants.find((v) => v.id === initialVariantId) : undefined) ??
      (variants.length === 1 ? variants[0] : undefined),
    [initialVariantId, variants],
  );
  // True when `?variant=` chose the start (it then wins over a URL prefill).
  const startsFromVariantUrl = Boolean(initialVariantId) && initialVariant?.id === initialVariantId;
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(initialVariant?.id);
  const [quantity, setQuantity] = useState(1);
  // Partial option picks (e.g. color chosen, size pending) — drives the
  // gallery via value-level images before a full variant is resolved. The
  // selector is controlled by this state (M5 D11): a URL prefill or the
  // designer's review-step picker updates it without remounting anything.
  // A single variant is auto-selected, so its options start picked; so are
  // the options of the variant `?variant=` names.
  const [optionSelections, setOptionSelections] = useState<Record<string, string>>(() =>
    initialVariant ? { ...(initialVariant.options || {}) } : {},
  );
  // M170 B: the selection the address bar is in step with. The URL is only
  // written when the selection moves away from it (see the effect below).
  const urlVariantRef = useRef<string | undefined>(initialVariant?.id);

  const selectedVariantForApp = variants.find((v) => v.id === selectedVariantId) ?? null;
  const taxRateBp = product.tax_rate_bp ?? null;

  // Personalization app (M4.1): gate, evaluator form, variation cards, URL
  // prefill and price delta (shared with the theme's AddToCartMagic). Off =
  // the M4.0 page, unchanged. Custom fields: values (creator-filled ones
  // pre-set and hidden), the shared validator and the cart payload (M4.0 §2.2).
  const app = usePersonalizationApp({
    product,
    personalization: product.personalization,
    optionConfig: product.variant_option_config as POptionConfig[] | undefined,
    variants,
    variantOptions: selectedVariantForApp?.options,
    optionSelections,
    locale,
    primaryLocale,
    currency,
    taxRateBp,
    optionLabels,
    onPrefillOptions: (picks, variantId) => {
      // `?variant=` wins over the option picks of a URL prefill (`?color=`);
      // the prefilled field values still apply.
      if (startsFromVariantUrl) return;
      // The prefill runs in a mount effect: its selection is part of the
      // page load, so it must not rewrite the landing URL.
      urlVariantRef.current = variantId;
      setOptionSelections(picks);
      setSelectedVariantId(variantId);
    },
  });
  const { appSettings, market, storeSlug, advanced, cardsConfig } = app;

  // M170 B: `?variant=` follows the selection. A complete selection writes
  // the variant id, an incomplete one removes the parameter. The page load
  // (mount and URL prefill) never touches the URL, so an invalid value stays
  // until the shopper picks something. Off for a single-variant product
  // (always selected) and when the store uses `variant` as a URL prefill
  // alias (owner-defined name): that alias keeps the parameter.
  const variantAliasReserved = Object.prototype.hasOwnProperty.call(appSettings?.url_prefill ?? {}, VARIANT_QUERY_PARAM);
  const variantUrlSync = syncVariantUrl && variants.length > 1 && !variantAliasReserved;
  const seenVariantRef = useRef<string | undefined>(selectedVariantId);
  useEffect(() => {
    if (seenVariantRef.current === selectedVariantId) return;
    seenVariantRef.current = selectedVariantId;
    if (urlVariantRef.current === selectedVariantId) return;
    urlVariantRef.current = selectedVariantId;
    if (variantUrlSync) writeVariantParam(selectedVariantId);
  }, [selectedVariantId, variantUrlSync]);
  // Multi-piece products: the product option the repeater's colour palettes
  // read from is piece 1's colour and renders inside the piece-1 box.
  const pieceRepeater = advanced ? pieceOneRepeater(advanced.defs, advanced.result.visibleIds, advanced.ctx, 'after_variants') : null;
  const pieceOptionKeys = useMemo(
    () => (advanced && pieceRepeater ? pieceOneOptionKeys(advanced.defs, pieceRepeater) : []),
    [advanced, pieceRepeater],
  );
  const personalization = app.fields;
  const { validateAll, buildPayload, applyServerError } = personalization;
  // Legacy "customer upload" block (M5 D17): the file goes to
  // `POST /uploads/customer` and the returned preview URL is the line value.
  const [customerFileUrl, setCustomerFileUrl] = useState<string | null>(null);
  const [customerFileUploading, setCustomerFileUploading] = useState(false);
  const [customerFileError, setCustomerFileError] = useState('');
  const [addingToCart, setAddingToCart] = useState(false);
  const [addToCartError, setAddToCartError] = useState('');
  const [activeGalleryIndex, setActiveGalleryIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<ProductTabId>('description');
  const [selectedBundleOfferId, setSelectedBundleOfferId] = useState<string | null>(null);

  // ── Memos ─────────────────────────────────────────────

  const translation = useMemo(() => {
    if (!product.translations?.length) return null;
    return (
      product.translations.find((t) => t.locale === locale) || product.translations[0]
    );
  }, [product.translations, locale]);

  const selectedVariant = useMemo<Variant | null>(() => {
    if (!selectedVariantId) return null;
    return variants.find((v) => v.id === selectedVariantId) ?? null;
  }, [selectedVariantId, variants]);

  const gallery = useMemo<{ images: ProductGalleryImage[]; leadingCount: number; base: ProductGalleryImage[] }>(() => {
    const alt = translation?.title || '';
    // Priority: variant-specific images (per-combination override), then
    // value-level images of the currently picked options (Shopify-style: one
    // image per color, shared by every size), then the product gallery.
    const prioritized: ProductGalleryImage[] = [];

    if (selectedVariant?.images?.length) {
      selectedVariant.images.forEach((img, i) => {
        prioritized.push({
          id: `variant-${selectedVariant.id}-${i}`,
          url: resolveMediaUrl(img.url),
          alt,
        });
      });
    }

    for (const cfg of product.variant_option_config || []) {
      const picked = optionSelections[cfg.name];
      const valueImage = picked ? cfg.imageMap?.[picked] : undefined;
      if (valueImage) {
        prioritized.push({
          id: `option-${cfg.name}-${picked}`,
          url: resolveMediaUrl(valueImage),
          // M170 A: the value part is the M159 label of the page locale (the
          // canonical value when the store has no labels, as before).
          alt: `${alt} — ${optionValueLabel(optionLabels, cfg.name, picked)}`,
        });
      }
    }

    const baseImages = (product.images || []).map((img, i) => ({
      id: img.id || `img-${i}`,
      url: resolveMediaUrl(img.url),
      // M170 A: locale alt -> base-language alt -> default alt -> title.
      alt: resolveImageAlt(img, locale, alt),
    }));

    // Dedupe by URL, first occurrence wins (prioritized images stay on top).
    const seen = new Set<string>();
    const images = [...prioritized, ...baseImages].filter((img) => {
      if (seen.has(img.url)) return false;
      seen.add(img.url);
      return true;
    });
    // Surviving prioritized images come first; the rest are product-level
    // (the slots video positions count, see buildGalleryMedia).
    const leadingCount = images.filter((img) => prioritized.includes(img)).length;
    // `base`: the product-level list before the dedupe, so a video stays
    // after the image the merchant put it after (buildGalleryMedia).
    return { images, leadingCount, base: baseImages };
  }, [product.images, product.variant_option_config, selectedVariant, optionSelections, translation, locale, optionLabels]);
  const galleryImages = gallery.images;

  // Product videos. A featured video (position 0, CONTRACT-AUTOPLAY A1) may
  // be galleryMedia[0]; galleryImages[0] stays the first IMAGE (cart, OG,
  // designer thumbnail). Without videos the media list mirrors galleryImages
  // one to one, so galleries render unchanged.
  const productVideos = useMemo<GalleryVideoItem[]>(
    () => toGalleryVideoItems(product.videos, translation?.title || ''),
    [product.videos, translation],
  );
  const galleryMedia = useMemo<GalleryItem[]>(() => {
    if (!productVideos.length) return gallery.images.map((img) => ({ kind: 'image' as const, ...img }));
    return buildGalleryMedia(
      gallery.images.slice(0, gallery.leadingCount),
      gallery.images.slice(gallery.leadingCount),
      productVideos,
      gallery.base,
    );
  }, [gallery, productVideos]);
  const hasVideos = productVideos.length > 0 && galleryMedia.some((item) => item.kind === 'video');
  // The first gallery slot is a (featured) video: its poster is the LCP image.
  const leadIsVideo = hasVideos && galleryMedia[0]?.kind === 'video';

  // Jump back to the first image whenever the gallery's lead image changes
  // (variant picked or a value-level image surfaced).
  const leadImageUrl = galleryImages[0]?.url;
  useEffect(() => {
    setActiveGalleryIndex(0);
  }, [leadImageUrl]);
  // Product video: a variant change also goes back to the first slide (an
  // image, or the featured video's poster) when the lead image stays the same, so a playing video
  // unmounts. Without videos the key never changes (behaviour as before).
  const variantResetKey = hasVideos ? selectedVariantId ?? '' : '';
  useEffect(() => {
    if (variantResetKey) setActiveGalleryIndex(0);
  }, [variantResetKey]);

  // Personalization app: the per-unit modifier (0 when it is not shown).
  const personalizationDelta = app.priceDelta;
  const baseUnitPrice = useMemo(() => {
    return (selectedVariant ? Number(selectedVariant.price) : Number(product.base_price)) + personalizationDelta;
  }, [selectedVariant, product.base_price, personalizationDelta]);
  // b2b app: company view shows net amounts (variants inherit the product rate).
  const display = useDisplayPrice();

  const selectedBundleOffer = useMemo<SelectedBundleOffer | null>(() => {
    if (!selectedBundleOfferId || !product.bundles?.length) return null;
    for (const bundle of product.bundles) {
      const offer = bundle.offers.find((o) => o.id === selectedBundleOfferId);
      if (offer) {
        const tr =
          offer.translations.find((t) => t.locale === locale) || offer.translations[0];
        return { bundle, offer, translation: tr };
      }
    }
    return null;
  }, [selectedBundleOfferId, product.bundles, locale]);

  const bundlePricing = useMemo(() => {
    if (!selectedBundleOffer) return null;
    return computeBundlePricing(baseUnitPrice, {
      quantity: selectedBundleOffer.offer.quantity,
      discount_type: selectedBundleOffer.offer.discount_type,
      discount_value: selectedBundleOffer.offer.discount_value,
    });
  }, [selectedBundleOffer, baseUnitPrice]);

  const currentPrice = useMemo(() => {
    return bundlePricing ? bundlePricing.effectiveUnitPrice : baseUnitPrice;
  }, [bundlePricing, baseUnitPrice]);

  // When a bundle is selected, force quantity to the bundle's cart quantity
  useEffect(() => {
    if (bundlePricing) {
      setQuantity(bundlePricing.cartQuantity);
    }
  }, [bundlePricing]);

  // If the selected offer disappears (e.g. product change), clear the selection
  useEffect(() => {
    if (selectedBundleOfferId && !selectedBundleOffer) {
      setSelectedBundleOfferId(null);
    }
  }, [selectedBundleOfferId, selectedBundleOffer]);

  const comparePrice = useMemo(() => {
    if (selectedVariant?.compare_at_price) return Number(selectedVariant.compare_at_price);
    if (product.compare_at_price) return Number(product.compare_at_price);
    return undefined;
  }, [selectedVariant, product.compare_at_price]);

  // Per-order limit of the product (null = unlimited, every product before B2).
  const maxPerOrder = readMaxPerOrder(product.max_per_order);
  // Stock of a product without variants that tracks inventory (null when
  // stock does not bound it): the same rule order creation enforces, so a
  // sold-out simple product cannot be added only to fail at checkout. Opt-in:
  // it applies only to products with `max_per_order` set (booking products);
  // every other product page keeps its previous behaviour.
  const simpleStock = useMemo(
    () => (maxPerOrder !== null ? simpleProductStock(product) : null),
    [product, maxPerOrder],
  );
  const simpleSoldOut = simpleStock !== null && simpleStock <= 0;
  const maxStock = useMemo(() => {
    return selectedVariant ? selectedVariant.stock : (simpleStock ?? undefined);
  }, [selectedVariant, simpleStock]);
  const quantityMin = bundlePricing?.cartQuantity ?? 1;
  const quantityStep = bundlePricing?.cartQuantity ?? 1;
  // What the quantity selectors may reach: stock and the per-order limit,
  // on multiples of the bundle size. Equals `maxStock` without a limit.
  const maxQuantity = useMemo(() => {
    if (maxPerOrder === null) return maxStock;
    return effectiveMax(maxStock ?? null, maxPerOrder, quantityStep) ?? undefined;
  }, [maxStock, maxPerOrder, quantityStep]);
  // Bundle offers that fit in one order: an offer putting more units in the
  // cart than `max_per_order` is hidden. Without a limit the product's own
  // list (same reference) is returned.
  const bundles = useMemo(() => {
    const all = product.bundles;
    if (maxPerOrder === null || !all?.length) return all;
    return all
      .map((b) => ({
        ...b,
        offers: b.offers.filter((o) => computeBundlePricing(0, o).cartQuantity <= maxPerOrder),
      }))
      .filter((b) => b.offers.length > 0);
  }, [product.bundles, maxPerOrder]);

  // Booking links (B3): `?qty=N` pre-fills the quantity once on mount,
  // clamped to stock and the per-order limit. Runs in an effect after the
  // bundle effect (the server and the first client render show 1) and never
  // adds to the cart. Until a variant is picked its stock is unknown, so a
  // link quantity is clamped again whenever the bound drops below it. Pages
  // opened without `?qty` never run either clamp.
  const qtyFromLink = useRef<boolean | null>(null);
  useEffect(() => {
    if (qtyFromLink.current === null) {
      const wanted = typeof window === 'undefined' ? null : readQtyParam(window.location.search);
      qtyFromLink.current = wanted !== null;
      if (wanted !== null) setQuantity(clampQty(wanted, { min: quantityMin, step: quantityStep, max: maxQuantity }));
      return;
    }
    if (qtyFromLink.current && typeof maxQuantity === 'number' && maxQuantity >= 1) {
      setQuantity((q) => (q > maxQuantity ? clampQty(q, { min: quantityMin, step: quantityStep, max: maxQuantity }) : q));
    }
  }, [maxQuantity, quantityMin, quantityStep]);

  // Owner preview of a DRAFT product: nothing can be added (the API would
  // refuse the quote / order anyway).
  const isDraftPreview = product.status === 'DRAFT';
  const needsVariantSelection = variants.length > 0 && !selectedVariantId;
  // No variant can be bought at all (all sold out or inactive): the picker
  // disables every value, so nothing would ever be selected; treat the
  // product as sold out instead of asking for an impossible pick.
  const noneBuyable =
    variants.length > 0 &&
    !variants.some(
      (v) => (v as { is_active?: boolean | null }).is_active !== false && (typeof v.stock !== 'number' || v.stock > 0),
    );
  const isOutOfStock = Boolean(selectedVariant && selectedVariant.stock <= 0) || noneBuyable || simpleSoldOut;
  const isAddDisabled = useMemo(() => {
    if (isDraftPreview) return true;
    if (variants.length > 0 && !selectedVariantId) return true;
    if (selectedVariant && selectedVariant.stock <= 0) return true;
    if (simpleSoldOut) return true;
    return false;
  }, [isDraftPreview, variants, selectedVariantId, selectedVariant, simpleSoldOut]);
  // The add button is only truly blocked (greyed, disabled) when nothing can
  // be bought: a DRAFT preview or a sold-out variant. A missing option or
  // required field keeps the button active in the store colour; a click then
  // points at what is missing (variantAttempt + the field errors).
  const isAddBlocked = isDraftPreview || isOutOfStock;
  // Bumped on each add attempt while options are missing; > 0 shows the
  // per-option errors (a new value re-runs their shake). Reset once a
  // variant resolves.
  const [variantAttempt, setVariantAttempt] = useState(0);
  useEffect(() => {
    if (selectedVariantId) setVariantAttempt(0);
  }, [selectedVariantId]);
  // The message under the button after such a click: options still to pick,
  // or (all picked, no buyable variant matches) the combination is sold out.
  // Shown under the quantity picker once it reaches its top value. Only for
  // products with a per-order limit, so other product pages are unchanged.
  const quantityLimitMessage =
    maxPerOrder !== null && typeof maxQuantity === 'number' && maxQuantity >= 1 && quantity + quantityStep > maxQuantity
      ? t('product.maxQuantityReached', { max: maxQuantity })
      : null;
  const variantAttemptMessage =
    variantAttempt > 0 && needsVariantSelection
      ? variantOptionKeys.some((k) => !optionSelections[k])
        ? t('product.selectOptions')
        : t('product.outOfStock')
      : '';

  // ── Handlers ──────────────────────────────────────────

  const handleSelectBundle = useCallback((offerId: string) => {
    setSelectedBundleOfferId((prev) => (prev === offerId ? null : offerId));
  }, []);

  const handleQuantityChange = useCallback((next: number) => {
    setQuantity(next);
    // Keep the bundle active as long as the new quantity is a positive multiple
    // of the bundle's cartQuantity (so "buy 2 get 1" applies twice at qty 6).
    if (selectedBundleOfferId && bundlePricing) {
      const cq = bundlePricing.cartQuantity;
      if (cq <= 0 || next % cq !== 0) {
        setSelectedBundleOfferId(null);
      }
    }
  }, [selectedBundleOfferId, bundlePricing]);

  const handleFileSelect = useCallback(async (file: File) => {
    setCustomerFileUploading(true);
    setCustomerFileError('');
    const res = await uploadCustomerFile(file);
    setCustomerFileUploading(false);
    if ('url' in res) {
      setCustomerFileUrl(res.url);
    } else {
      setCustomerFileUrl(null);
      setCustomerFileError(
        res.error === UPLOAD_RATE_LIMITED ? t('product.uploadTooManyRequests') : apiError({ code: res.error }),
      );
    }
  }, [t, apiError]);

  const handleFileRemove = useCallback(() => {
    setCustomerFileUrl(null);
    setCustomerFileError('');
  }, []);

  const [customFieldError, setCustomFieldError] = useState('');

  const needsShipping = productRequiresShipping(product);
  // Stock of the row this add draws on (selected variant, or a tracked
  // product without variants); null when untracked. It goes on the line so
  // the cart never takes more than there is.
  const lineStock = useMemo(() => productStockBound(product, selectedVariant), [product, selectedVariant]);
  // What both add paths (fields / design) know about the line (M5 D31).
  const lineSource = useMemo<LineSource>(
    () => ({
      title: translation?.title || 'Product',
      unitPrice: currentPrice,
      imageUrl: galleryImages[0]?.url || resolveMediaUrl(product.images?.[0]?.url),
      variantOptions: selectedVariant?.options ?? null,
      ...(optionLabels ? { optionLabels } : {}),
      customProductId: product._type === 'custom_product' ? product.id : undefined,
      // b2b stores: keep the estimated rate on guest lines (L8).
      taxRateBp,
      bundle: selectedBundleOffer
        ? {
            offerId: selectedBundleOffer.offer.id,
            originalUnitPrice: baseUnitPrice,
            title: selectedBundleOffer.translation?.title,
            label: selectedBundleOffer.translation?.label,
            stickerText: selectedBundleOffer.translation?.sticker_text,
            cartQuantity: bundlePricing?.cartQuantity,
          }
        : null,
      customerFile: customerFileUrl ?? undefined,
      // Kept on guest lines so the cart steppers respect it (B2).
      ...(maxPerOrder !== null && product._type !== 'custom_product' ? { maxPerOrder } : {}),
      // Kept on guest lines so the cart caps them at the stock (item 9).
      ...(lineStock !== null ? { stockOnHand: lineStock } : {}),
      // Service / digital product: the guest line needs no shipping. A later
      // per-variant override reads the selected variant here.
      ...(needsShipping ? {} : { requiresShipping: false as const }),
    }),
    [translation, currentPrice, galleryImages, product.images, product._type, product.id, selectedVariant, optionLabels, taxRateBp, selectedBundleOffer, baseUnitPrice, bundlePricing, customerFileUrl, maxPerOrder, needsShipping, lineStock],
  );

  const handleAddToCart = useCallback(async () => {
    if (addingToCart || isAddBlocked || customerFileUploading) return;
    setCustomFieldError('');

    // Same rules as the API (shared validator): show every field error inline.
    const check = validateAll();
    if (needsVariantSelection) {
      // Options missing: flag them (and any field error), then move to the
      // first missing thing on the page, option group or field.
      setVariantAttempt((n) => n + 1);
      const missing = variantOptionKeys.filter((k) => !optionSelections[k]);
      focusFirstMissing(missing, check.ok ? undefined : check.fieldId);
      return;
    }
    if (!check.ok) {
      setCustomFieldError(check.firstError || t('product.requiredFieldsMissing'));
      // Move to the first field with an error (M5 D20).
      if (check.fieldId) focusPersonalizationField(check.fieldId);
      return;
    }

    setAddingToCart(true);
    setAddToCartError('');

    // Keep field IDs as keys so order creation can match them to custom_field_id;
    // display lines are captured in the current locale for guest carts.
    const { fields, display: customFieldDisplay } = buildPayload();

    try {
      await addLine({ productId: product.id, variantId: selectedVariantId || null, quantity, source: lineSource }, fields, {
        customFieldDisplay,
        // Personalization app (D14): guests validate on the server first and
        // keep its values, unit price and display lines.
        ...(advanced && storeSlug
          ? {
              personalizationCheck: {
                storeSlug,
                locale,
                market: market?.key ?? null,
                linePrice: (unit: number) =>
                  selectedBundleOffer
                    ? computeBundlePricing(unit, {
                        quantity: selectedBundleOffer.offer.quantity,
                        discount_type: selectedBundleOffer.offer.discount_type,
                        discount_value: selectedBundleOffer.offer.discount_value,
                      }).effectiveUnitPrice
                    : unit,
              },
            }
          : {}),
      });
    } catch (err) {
      // Field rule errors (K2) also show inline on their field.
      const fieldMessage = applyServerError(err);
      if (fieldMessage) {
        setCustomFieldError(fieldMessage);
        const fieldId = (err as { field_id?: unknown } | null)?.field_id;
        if (typeof fieldId === 'string') focusPersonalizationField(fieldId);
      }
      // Coded API errors (e.g. CART_ITEM_NOT_AVAILABLE_IN_MARKET) are translated.
      setAddToCartError(fieldMessage || ((err as { code?: string })?.code ? apiError(err) : err instanceof Error ? err.message : t('common.error')));
    } finally {
      setAddingToCart(false);
    }
  }, [
    addingToCart, isAddBlocked, needsVariantSelection, variantOptionKeys, optionSelections,
    customerFileUploading, product.id, selectedVariantId, quantity, lineSource,
    validateAll, buildPayload, applyServerError, addLine, selectedBundleOffer,
    apiError, t, advanced, storeSlug, locale, market]);

  // Designer app (M4.2): the approved design is the line (no field values).
  const designerBlockedReason = isAddDisabled
    ? variants.length > 0 && !selectedVariantId
      ? t('product.selectOptions')
      : t('product.outOfStock')
    : null;

  const handleDesignerAdd = useCallback(
    (line: DesignedLine) =>
      addDesignLine({ productId: product.id, variantId: selectedVariantId || null, quantity, source: lineSource }, line),
    [addDesignLine, product.id, selectedVariantId, quantity, lineSource],
  );

  const handleDesignerDone = useCallback((kind: 'added' | 'saved') => {
    if (kind === 'added') markAdded();
  }, [markAdded]);

  // Tab data
  const tabList = useMemo(() => {
    const tabs: { id: ProductTabId; label: string; count?: number }[] = [];
    if (translation?.description) {
      tabs.push({ id: 'description', label: t('product.description') });
    }
    if (product.attributes && product.attributes.length > 0) {
      tabs.push({ id: 'specifications', label: t('product.specifications') });
    }
    if (product.faqs && product.faqs.length > 0) {
      tabs.push({ id: 'faq', label: t('product.faq'), count: product.faqs.length });
    }
    return tabs;
  }, [translation, product.attributes, product.faqs, t]);

  // Auto-select first valid tab
  useEffect(() => {
    if (tabList.length > 0 && !tabList.find((tb) => tb.id === activeTab)) {
      setActiveTab(tabList[0].id);
    }
  }, [tabList, activeTab]);

  // The headline price is always the line total (unit × quantity). With a
  // bundle, the original total comes from the un-discounted base price.
  // Without a bundle, fall back to the variant/product compare_at_price.
  const displayPrice = currentPrice * quantity;
  const displayComparePrice = bundlePricing
    ? baseUnitPrice * quantity
    : comparePrice !== undefined
      ? comparePrice * quantity
      : undefined;
  const savings =
    displayComparePrice !== undefined && displayComparePrice > displayPrice
      ? displayComparePrice - displayPrice
      : 0;

  return {
    // Inputs
    product,
    locale,
    primaryLocale,
    currency,
    taxRateBp,
    translation,
    // Variants and options
    variants,
    variantOptionKeys,
    optionLabels,
    selectedVariantId,
    setSelectedVariantId,
    selectedVariant,
    // True when `?variant=` follows the selection on this page (M170 B);
    // other links of the page (reviews pagination, M183 B3) follow it too.
    syncVariantUrl: variantUrlSync,
    optionSelections,
    setOptionSelections,
    sku: selectedVariant?.sku ?? null,
    // Personalization app and custom fields
    app,
    appSettings,
    market,
    storeSlug,
    advanced,
    cardsConfig,
    pieceRepeater,
    pieceOptionKeys,
    personalization,
    customFieldError,
    setCustomFieldError,
    // Customer upload
    customerFileUrl,
    customerFileUploading,
    customerFileError,
    handleFileSelect,
    handleFileRemove,
    // Gallery
    galleryImages,
    galleryMedia,
    hasVideos,
    leadIsVideo,
    productVideos,
    leadImageUrl,
    activeGalleryIndex,
    setActiveGalleryIndex,
    // Price chain
    personalizationDelta,
    baseUnitPrice,
    display,
    currentPrice,
    comparePrice,
    displayPrice,
    displayComparePrice,
    savings,
    // Bundles
    selectedBundleOfferId,
    setSelectedBundleOfferId,
    selectedBundleOffer,
    bundlePricing,
    handleSelectBundle,
    /** Bundles whose offers fit `max_per_order` (the product's list without a limit). */
    bundles,
    // Quantity and stock
    quantity,
    setQuantity,
    handleQuantityChange,
    maxStock,
    maxQuantity,
    maxPerOrder,
    quantityMin,
    quantityStep,
    isDraftPreview,
    needsVariantSelection,
    isOutOfStock,
    /** A product without variants whose tracked stock is 0: the add button reads "sold out". */
    simpleSoldOut,
    isAddDisabled,
    isAddBlocked,
    variantAttempt,
    variantAttemptMessage,
    quantityLimitMessage,
    // Add to cart and toasts
    lineSource,
    addingToCart,
    addToCartError,
    setAddToCartError,
    addedToCart,
    markAdded,
    handleAddToCart,
    designerBlockedReason,
    handleDesignerAdd,
    handleDesignerDone,
    // Tabs
    tabList,
    activeTab,
    setActiveTab,
  };
}

export type ProductPageState = ReturnType<typeof useProductPageStateValue>;

const ProductPageStateContext = createContext<ProductPageState | null>(null);

function ProductPageStateHost({ children, ...input }: ProductPageStateProviderProps) {
  const value = useProductPageStateValue(input);
  return <ProductPageStateContext.Provider value={value}>{children}</ProductPageStateContext.Provider>;
}

/**
 * Owns the product page state for one product. Nested providers for the same
 * product reuse the outer state (like `DesignerSessionProvider`): the
 * PRODUCT_TEMPLATE route mounts one around the whole template, and the
 * `product-page` section's `ProductDetailClient` inside it then shares that
 * state instead of starting a second one. The state is keyed by product id,
 * so another product starts fresh.
 */
export function ProductPageStateProvider({ children, ...input }: ProductPageStateProviderProps) {
  const outer = useContext(ProductPageStateContext);
  if (outer && outer.product.id === input.product.id) return <>{children}</>;
  return (
    <ProductPageStateHost key={input.product.id} {...input}>
      {children}
    </ProductPageStateHost>
  );
}

/** The product page state; throws outside a `ProductPageStateProvider`. */
export function useProductPageState(): ProductPageState {
  const value = useContext(ProductPageStateContext);
  if (!value) throw new Error('useProductPageState: no ProductPageStateProvider');
  return value;
}

/** The product page state, or null outside a `ProductPageStateProvider`. */
export function useOptionalProductPageState(): ProductPageState | null {
  return useContext(ProductPageStateContext);
}
