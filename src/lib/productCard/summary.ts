// Second reader of the card model: the trimmed card (`card=2`) of a store
// with the supplier_sync app. Such a row has no variant list; the API sends
// `card_summary` instead, already computed with the rules of options.ts and
// stock.ts (multi-stores-api .../listing-index/listing-card-summary.ts).
//
// Pure module, safe on server and client. A row without a valid summary
// yields null and the caller reads the row as before, so rows of every
// other store take the existing path untouched.

import type { CardExtras, CardSizes, CardSourceRow, CardStock, CardSwatch, CardSwatches } from './model';
import { LOW_STOCK_CAP } from './settings';

/** Contract version this reader understands. */
export const CARD_SUMMARY_VERSION = 2;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const finite = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function readSwatches(raw: unknown): CardSwatches | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const items: CardSwatch[] = [];
  for (const it of raw.items) {
    if (!isRecord(it)) continue;
    const value = text(it.value);
    if (!value) continue;
    const label = text(it.label);
    const image = text(it.image);
    const css = text(it.css);
    const css2 = text(it.css2);
    // Key order of options.ts (`toSwatch`, then the label).
    items.push({
      value,
      ...(image ? { image } : {}),
      ...(css ? { css } : {}),
      ...(css2 ? { css2 } : {}),
      ...(label ? { label } : {}),
    });
  }
  const total = finite(raw.total) ?? items.length;
  if (total <= 0) return null;
  // No dots = a value cannot be drawn: the card prints "N colours" (more 0).
  return { items, more: items.length ? Math.max(0, total - items.length) : 0, total };
}

function readSizes(raw: unknown): CardSizes | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const items: CardSizes['items'] = [];
  for (const it of raw.items) {
    if (!isRecord(it)) continue;
    const value = text(it.value);
    if (!value) continue;
    const label = text(it.label);
    items.push({ value, available: it.available === true, ...(label ? { label } : {}) });
  }
  const total = finite(raw.total) ?? items.length;
  if (total <= 0) return null;
  return { items, more: Math.max(0, total - items.length) };
}

/** A low-stock count as stock.ts accepts it: a whole number from 1 to LOW_STOCK_CAP. */
function countOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= LOW_STOCK_CAP ? v : null;
}

function readStock(raw: unknown): CardStock | null {
  if (!isRecord(raw)) return null;
  return { soldOut: raw.sold_out === true, count: raw.sold_out === true ? null : countOf(raw.count) };
}

/**
 * The card model of a trimmed row, or null when the row carries no
 * `card_summary` of the known version (every row of a store without the
 * app, and every `card=1` row).
 */
export function cardExtrasFromSummary(row: CardSourceRow): CardExtras | null {
  const summary = row.card_summary;
  if (!isRecord(summary) || summary.v !== CARD_SUMMARY_VERSION) return null;
  const second = row.images?.[1]?.url;
  const from = finite(summary.price_from);
  const to = finite(summary.price_to);
  return {
    second_image: typeof second === 'string' && second ? second : null,
    swatches: readSwatches(summary.colors),
    sizes: readSizes(summary.sizes),
    stock: readStock(summary.stock),
    has_variants: summary.has_variants === true,
    ...(from !== undefined ? { price_from: from } : {}),
    ...(to !== undefined ? { price_to: to } : {}),
  };
}
