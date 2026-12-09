// "Add to request" entry of a product page (store app `catalog_quote`,
// plans/namez-business/PHASE6-DESIGN.md, section 6.3). Server component,
// rendered by the product route only for a store with the app: no other
// store ever outputs this markup. The client bar sits behind a lazy boundary
// (AddToRequestLazy), so its code is not in the JavaScript of the product
// page either: only the few lines of the boundary itself are.
//
// Phase 6 form: a slim list of the product's active variants handed to one
// small client bar. Phase 7 replaces it with the size / colour grid block.

import { formatPrice } from '@/lib/format';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { labelsForLocale, optionValueLabel, type LabelRow } from '@/lib/variantOptionLabels';
import type { RequestBarVariant } from './AddToRequestBar';
import { AddToRequestLazy } from './AddToRequestLazy';

interface SlotProduct {
  id: string;
  status?: string;
  translations?: readonly LabelRow[] | null;
  variants?:
    | {
        id: string;
        sku?: string | null;
        price: number;
        options?: Record<string, string> | null;
        is_active?: boolean;
      }[]
    | null;
}

/** The active variants as the bar lists them: id and one readable line. */
export function requestBarVariants(product: SlotProduct, locale: string, currency: string): RequestBarVariant[] {
  const labels = labelsForLocale(product.translations ?? null, locale);
  const out: RequestBarVariant[] = [];
  for (const variant of product.variants ?? []) {
    if (!variant || typeof variant.id !== 'string' || variant.is_active === false) continue;
    const options = variant.options && typeof variant.options === 'object' ? variant.options : {};
    const values = Object.entries(options)
      .filter(([, value]) => typeof value === 'string' && value !== '')
      .map(([name, value]) => optionValueLabel(labels, name, value));
    const name = values.length ? values.join(' / ') : variant.sku?.trim() || variant.id.slice(0, 8);
    const price = Number(variant.price);
    out.push({ id: variant.id, label: Number.isFinite(price) ? `${name} · ${formatPrice(price, currency, locale)}` : name });
  }
  return out;
}

function storeIdOf(store: object | null | undefined): string | null {
  const id = (store as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' && id ? id : null;
}

export function AddToRequestSlot({
  store,
  storeSlug,
  product,
  locale,
  currency,
  linkPrefix,
}: {
  /** The store payload already loaded by the page (its id keys the basket). */
  store: object | null | undefined;
  storeSlug: string;
  product: SlotProduct;
  locale: string;
  currency: string;
  /** Locale / path prefix of the page's own links (`lp`). */
  linkPrefix: string;
}) {
  // The owner's DRAFT preview is not a page to request from.
  if (product.status === 'DRAFT') return null;
  // A request names variants only: a product without one cannot be requested yet.
  const variants = requestBarVariants(product, locale, currency);
  if (variants.length === 0) return null;
  const labels = loadQuoteLabels(locale);
  return (
    <AddToRequestLazy
      storeId={storeIdOf(store) || storeSlug}
      storeSlug={storeSlug}
      productId={product.id}
      variants={variants}
      locale={locale}
      basketHref={`${linkPrefix}/request/basket`}
      labels={{ bar: labels.bar, drawer: labels.drawer }}
    />
  );
}
