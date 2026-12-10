'use client';

// `catalog-facts`: the facts of a product as one definition list (store app
// `catalog_quote`, PHASE7-DESIGN.md section 5.5). Two sources, in this
// order: plain product data of the payload (brand and the typed attributes
// with a known name), rendered on the server; then, only for a store with
// the supplier app, the public supplier facts read after mount, which fills
// what the product data does not hold. No fact at all: nothing is rendered.

import { useOptionalProductPageState, type ProductPageState } from '@/components/product/state/ProductPageState';
import { useStoreApp } from '@/hooks/useStoreApps';
import { resolveMediaUrl } from '@/lib/api';
import { formatLocale } from '@/lib/storeLocales';
import { formatAttrValue, yesNoWords, type ProductAttributeLike } from '@/lib/productSpecs';
import type { SupplierFacts, SupplierFactsRange } from '@/lib/supplierGo/api';
import { useSupplierFacts } from '@/lib/supplierGo/useSupplierFacts';
import { fill } from '@/lib/quoteRequest/text';
import type { CatalogFactsProps } from './catalogProps';
import { CatalogPlaceholder, contentText } from './catalogShared';
import './catalog.css';

export type FactKey = 'article' | 'brand' | 'composition' | 'weight' | 'packSize' | 'standards' | 'care';

/** Order of the list. */
export const FACT_ORDER: readonly FactKey[] = ['article', 'brand', 'composition', 'weight', 'packSize', 'standards', 'care'];

/** Template names of typed product attributes that are facts. */
const ATTRIBUTE_FACTS: Record<string, FactKey> = {
  article_number: 'article',
  brand: 'brand',
  composition: 'composition',
  weight: 'weight',
  pack_size: 'packSize',
  standards: 'standards',
  care: 'care',
};

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * A range in the page language: locale decimals, at most two of them
 * ("0,06–0,12" in Swedish), and the unit after it when one is known.
 */
export function rangeText(range: SupplierFactsRange, locale: string, unit?: string | null): string {
  let nf: Intl.NumberFormat;
  try {
    nf = new Intl.NumberFormat(formatLocale(locale) || 'en', { maximumFractionDigits: 2 });
  } catch {
    nf = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
  }
  const min = nf.format(range.min);
  const max = nf.format(range.max);
  const text = min === max ? min : `${min}–${max}`;
  const word = clean(unit);
  return word ? `${text} ${word}` : text;
}

/**
 * The facts to show. Product data wins; the supplier answer only fills a
 * fact that is still missing.
 */
export function collectFacts(
  product: { brand?: unknown; attributes?: readonly ProductAttributeLike[] | null },
  supplier: SupplierFacts | null,
  locale: string,
  packUnitsLabel?: string,
): Partial<Record<FactKey, string>> {
  const out: Partial<Record<FactKey, string>> = {};
  const brand = product.brand;
  const brandName = clean(brand) || clean((brand as { name?: unknown } | null | undefined)?.name);
  if (brandName) out.brand = brandName;
  const words = yesNoWords(locale);
  for (const attr of product.attributes ?? []) {
    const key = attr?.template?.name ? ATTRIBUTE_FACTS[attr.template.name] : undefined;
    if (!key || out[key] || attr.value === null || attr.value === undefined || attr.value === '') continue;
    const text = clean(formatAttrValue(attr, words));
    if (text) out[key] = text;
  }
  if (supplier) {
    if (!out.article) out.article = supplier.model_code;
    if (!out.brand && supplier.brand) out.brand = supplier.brand;
    if (!out.composition && supplier.composition) out.composition = supplier.composition;
    if (!out.weight && supplier.weight) out.weight = rangeText(supplier.weight, locale, supplier.weight_unit);
    if (!out.packSize && supplier.pack_size) {
      const count = rangeText(supplier.pack_size, locale);
      out.packSize = packUnitsLabel ? fill(packUnitsLabel, { count }) : count;
    }
    if (!out.standards && supplier.standards?.length) out.standards = supplier.standards.join(', ');
    if (!out.care && supplier.care) out.care = supplier.care;
  }
  return out;
}

export function CatalogFacts(props: CatalogFactsProps) {
  const app = useStoreApp('catalog_quote');
  const state = useOptionalProductPageState();
  if (!app) return null;
  if (!state || !props.hasProduct) {
    return <CatalogPlaceholder preview={props.builderPreview ?? !props.hasProduct} label={props.labels.placeholder} />;
  }
  return <FactsBody {...props} state={state} />;
}

function FactsBody({ state, settings, content, locale, storeSlug, labels, builderPreview }: CatalogFactsProps & { state: ProductPageState }) {
  const supplierOn = Boolean(useStoreApp('supplier_sync'));
  const supplier = useSupplierFacts(storeSlug, state.product.id, locale, supplierOn);
  const facts = collectFacts(state.product as { brand?: unknown; attributes?: readonly ProductAttributeLike[] }, supplier, locale, labels.packUnits);
  const keys = FACT_ORDER.filter((key) => facts[key]);
  const charts = supplier?.size_chart ?? [];
  if (keys.length === 0 && charts.length === 0) {
    return <CatalogPlaceholder preview={builderPreview === true} label={labels.placeholder} />;
  }
  const names: Record<FactKey, string> = labels;
  const heading = contentText(content, 'heading', labels.title);

  return (
    <section className="cq-facts" data-catalog-facts="" aria-label={heading}>
      {settings.show_heading !== false && <h2 className="cq-heading">{heading}</h2>}
      {keys.length > 0 && (
        <dl className="cq-facts-list">
          {keys.map((key) => (
            <div key={key} className="cq-fact" data-cq-fact={key}>
              <dt>{names[key]}</dt>
              <dd dir="auto">{facts[key]}</dd>
            </div>
          ))}
        </dl>
      )}
      {charts.length > 0 && (
        <div className="cq-chart" data-cq-fact="sizeChart">
          <h3 className="cq-chart-title">{labels.sizeChart}</h3>
          {charts.map((path) => (
            // eslint-disable-next-line @next/next/no-img-element -- size chart from the store's own storage
            <img key={path} src={resolveMediaUrl(path)} alt={labels.sizeChart} loading="lazy" decoding="async" />
          ))}
        </div>
      )}
    </section>
  );
}
