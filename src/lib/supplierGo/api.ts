// Read of the public supplier facts of one product (store app
// `supplier_sync`), from the browser. Read-only, no credentials. The API
// answers one neutral 404 for everything that is not there (app off, unknown
// product, a product without a supplier reference); that is "no facts",
// never an error to show. The code lookup of the `/go/<code>` page is in
// `./go.ts` (server side).

import { API_URL } from '@/lib/api';

export interface SupplierFactsRange {
  min: number;
  max: number;
}

export interface SupplierFactsVersion {
  slug: string;
  title: string;
  gender: string | null;
  image_url: string | null;
}

/** Known / unknown and incoming stock of one shop variant (never a quantity on hand). */
export interface SupplierFactsStockVariant {
  known: boolean;
  incoming?: { date: string; qty: number };
}

/** The `stock` block of the facts (plans/namez-business/PHASE4-DESIGN.md, 3.7). */
export interface SupplierFactsStock {
  checked_at: string;
  stale: boolean;
  variants: Record<string, SupplierFactsStockVariant>;
}

export interface SupplierFacts {
  model_code: string;
  brand?: string;
  composition?: string;
  care?: string;
  weight?: SupplierFactsRange;
  /** Unit word of the weight ("kg", "g"), when the answer carries one. */
  weight_unit?: string;
  pack_size?: SupplierFactsRange;
  standards?: string[];
  /** Addresses inside our own storage only (`/uploads/...`). */
  size_chart?: string[];
  variants: { variant_id: string; article: string }[];
  versions: SupplierFactsVersion[];
  /** Absent when the store publishes no stock facts or no stock run ever succeeded. */
  stock?: SupplierFactsStock;
}

export const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

function range(v: unknown): SupplierFactsRange | undefined {
  if (!isRecord(v)) return undefined;
  const min = Number(v.min);
  const max = Number(v.max);
  return Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max >= min ? { min, max } : undefined;
}

function texts(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const list = v.map(text).filter((t): t is string => t !== undefined);
  return list.length ? list : undefined;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Defensive read of the `stock` block: a malformed block is dropped as a whole. */
export function parseSupplierFactsStock(raw: unknown): SupplierFactsStock | undefined {
  if (!isRecord(raw) || typeof raw.stale !== 'boolean' || typeof raw.checked_at !== 'string') return undefined;
  if (!Number.isFinite(Date.parse(raw.checked_at)) || !isRecord(raw.variants)) return undefined;
  const variants: Record<string, SupplierFactsStockVariant> = {};
  for (const [id, entry] of Object.entries(raw.variants)) {
    if (id === '__proto__' || !isRecord(entry) || typeof entry.known !== 'boolean') continue;
    const item: SupplierFactsStockVariant = { known: entry.known };
    const incoming = entry.incoming;
    if (entry.known && isRecord(incoming) && typeof incoming.date === 'string' && ISO_DAY.test(incoming.date)) {
      const qty = Number(incoming.qty);
      if (Number.isFinite(qty) && qty > 0) item.incoming = { date: incoming.date, qty: Math.floor(qty) };
    }
    variants[id] = item;
  }
  return { checked_at: raw.checked_at, stale: raw.stale, variants };
}

/** A product slug as it may stand in a link: no slash, no scheme, no whitespace. */
export const isSlug = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300 && !/[\s/\\?#]/.test(v);

/** Defensive read of the answer: anything malformed is dropped, never shown. */
export function parseSupplierFacts(raw: unknown): SupplierFacts | null {
  if (!isRecord(raw)) return null;
  const modelCode = text(raw.model_code);
  if (!modelCode) return null;
  const facts: SupplierFacts = { model_code: modelCode, variants: [], versions: [] };
  const brand = text(raw.brand);
  if (brand) facts.brand = brand;
  const composition = text(raw.composition);
  if (composition) facts.composition = composition;
  const care = text(raw.care);
  if (care) facts.care = care;
  const weight = range(raw.weight);
  if (weight) {
    facts.weight = weight;
    const unit = text(raw.weight_unit);
    if (unit && unit.length <= 8) facts.weight_unit = unit;
  }
  const pack = range(raw.pack_size);
  if (pack) facts.pack_size = pack;
  const standards = texts(raw.standards);
  if (standards) facts.standards = standards;
  // Only paths of our own storage are ever drawn; a foreign address is dropped.
  const chart = texts(raw.size_chart)?.filter((path) => /^\/uploads\/[^\s\\]*$/.test(path) && !path.includes('..'));
  if (chart?.length) facts.size_chart = chart;
  if (Array.isArray(raw.variants)) {
    for (const entry of raw.variants) {
      if (!isRecord(entry)) continue;
      const variantId = text(entry.variant_id);
      const article = text(entry.article);
      if (variantId && article) facts.variants.push({ variant_id: variantId, article });
    }
  }
  if (Array.isArray(raw.versions)) {
    for (const entry of raw.versions) {
      if (!isRecord(entry) || !isSlug(entry.slug)) continue;
      const title = text(entry.title);
      if (!title) continue;
      facts.versions.push({ slug: entry.slug, title, gender: text(entry.gender) ?? null, image_url: text(entry.image_url) ?? null });
    }
  }
  const stock = parseSupplierFactsStock(raw.stock);
  if (stock) facts.stock = stock;
  return facts;
}

/** The facts of a product, or null when there are none (any 4xx / 5xx, any failure). */
export async function fetchSupplierFacts(storeSlug: string, productId: string, locale?: string, signal?: AbortSignal): Promise<SupplierFacts | null> {
  const query = locale ? `?locale=${encodeURIComponent(locale)}` : '';
  const url = `${API_URL}/storefront/${encodeURIComponent(storeSlug)}/supplier/products/${encodeURIComponent(productId)}/facts${query}`;
  try {
    const res = await fetch(url, { method: 'GET', signal });
    if (!res.ok) return null;
    const json = (await res.json()) as unknown;
    // The API wraps answers as `{ data }`; a bare object is read as well.
    return parseSupplierFacts(isRecord(json) && isRecord(json.data) ? json.data : json);
  } catch {
    return null;
  }
}
