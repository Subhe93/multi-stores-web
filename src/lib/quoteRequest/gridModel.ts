// Model of the size x quantity grid of a product page (store app
// `catalog_quote`, plans/namez-business/PHASE7-DESIGN.md, section 5.3): which
// option is the colour, the colour tiles, the rows of a colour in size order,
// and how stock is shown. Built from the product payload only. Pure: no
// React, no `next/*` import.

import { isColorOptionKey, isSizeOptionKey } from '@/lib/optionKeys';
import { dualColorBackground, swatchConfiguredImage, swatchCssColor, swatchDualColor } from '@/lib/swatches';
import { optionValueLabel, type VariantOptionLabels } from '@/lib/variantOptionLabels';
import type { SupplierFactsStock } from '@/lib/supplierGo/api';
import type { QuoteStockDisplay } from './settings';

export interface GridVariantInput {
  id: string;
  sku?: string | null;
  price: number;
  stock?: number | null;
  options?: Record<string, string> | null;
  is_active?: boolean;
}

export interface GridOptionConfig {
  name: string;
  style?: string;
  values?: string[];
  colorMap?: Record<string, string>;
  dualColorMap?: Record<string, [string, string]>;
  imageMap?: Record<string, string>;
  swatchMap?: Record<string, string>;
}

export interface GridRow {
  variantId: string;
  /** The size, or the non-colour values joined; the SKU or a short id when there is no option. */
  label: string;
  /** Listed unit price; 0 = no price ("price on request"). */
  listPrice: number;
  /** Null when the product does not track stock. */
  stock: number | null;
}

export interface GridColour {
  /** Canonical option value ('' for the single group of a product without a colour option). */
  value: string;
  label: string;
  /** Image address of the tile as stored (not resolved), or null. */
  image: string | null;
  /** CSS `background` of the tile, or null (a neutral tile with letters). */
  background: string | null;
  /** First letters of the name, for the neutral tile. */
  initials: string;
  rows: GridRow[];
}

export interface GridModel {
  /** Canonical name of the colour option, or null when the product has none. */
  colourKey: string | null;
  colourKeyLabel: string | null;
  /** One entry per colour; exactly one (value '') without a colour option. */
  colours: GridColour[];
  /** Listed price by variant id, for the pricing call. */
  priceOf: Record<string, number>;
  /** Colour value by variant id. */
  colourOf: Record<string, string>;
  variantCount: number;
}

// Clothing size ladder for products without an ordered option config.
const LADDER = ['XXXS', '3XS', 'XXS', '2XS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', 'XXXXL', '4XL', '5XL', '6XL', '7XL', '8XL'];
// Spellings that are the same size share a rank.
const LADDER_RANK: Record<string, number> = {};
for (const [i, name] of LADDER.entries()) LADDER_RANK[name] = i;
LADDER_RANK['3XS'] = LADDER_RANK.XXXS;
LADDER_RANK['2XS'] = LADDER_RANK.XXS;
LADDER_RANK['2XL'] = LADDER_RANK.XXL;
LADDER_RANK['3XL'] = LADDER_RANK.XXXL;
LADDER_RANK['4XL'] = LADDER_RANK.XXXXL;

/**
 * Sort key of a size value without a configured order: the clothing ladder
 * first, then values that start with a number (ascending: "3/4", "36"), then
 * everything else in the order of the payload.
 */
export function sizeRank(value: string): [number, number] {
  const text = value.trim().toUpperCase().replace(/\s+/g, '');
  if (Object.hasOwn(LADDER_RANK, text)) return [0, LADDER_RANK[text]];
  const lead = /^(\d+(?:[.,]\d+)?)/.exec(text);
  if (lead) return [1, Number(lead[1].replace(',', '.'))];
  return [2, 0];
}

/** Values in display order: the configured order first, then the fallback rule. */
export function orderValues(values: readonly string[], configured: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const unique = values.filter((v) => (seen.has(v) ? false : (seen.add(v), true)));
  const inConfig = (configured ?? []).filter((v) => seen.has(v));
  const placed = new Set(inConfig);
  const rest = unique
    .filter((v) => !placed.has(v))
    .map((value, index) => ({ value, index, rank: sizeRank(value) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.index - b.index)
    .map((entry) => entry.value);
  return [...new Set(inConfig), ...rest];
}

/**
 * The colour option of a product: the option whose display style is
 * `color`, else the first option whose name reads as "colour". Same rule as
 * the server's request line (catalog-quote-pricing.service.ts).
 */
export function colourOptionKey(optionKeys: readonly string[], config: readonly GridOptionConfig[] | null | undefined): string | null {
  const styled = (config ?? []).find((c) => c?.style === 'color' && optionKeys.includes(c.name));
  if (styled) return styled.name;
  return optionKeys.find((key) => isColorOptionKey(key)) ?? null;
}

function initialsOf(label: string): string {
  const letters = [...label.trim()];
  return letters.slice(0, 2).join('').toUpperCase();
}

const validPrice = (raw: unknown): number => {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const validStock = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return raw !== null && raw !== undefined && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
};

export function buildGridModel(input: {
  variants: readonly GridVariantInput[] | null | undefined;
  optionConfig?: readonly GridOptionConfig[] | null;
  labels?: VariantOptionLabels | null;
  /** `product.track_inventory === true`: only then a stock number means something. */
  trackInventory?: boolean;
}): GridModel {
  const labels = input.labels ?? null;
  const config = (input.optionConfig ?? []).filter((c): c is GridOptionConfig => Boolean(c) && typeof c.name === 'string');
  const variants = (input.variants ?? []).filter(
    (v): v is GridVariantInput => Boolean(v) && typeof v.id === 'string' && v.id !== '' && v.is_active !== false,
  );

  // Option names in a stable order: the configured order, then as discovered
  // (the `options` column is jsonb: its key order means nothing).
  const discovered: string[] = [];
  for (const variant of variants) {
    for (const key of Object.keys(variant.options ?? {})) if (!discovered.includes(key)) discovered.push(key);
  }
  const optionKeys = [...config.map((c) => c.name).filter((name) => discovered.includes(name)), ...discovered.filter((k) => !config.some((c) => c.name === k))];
  const colourKey = colourOptionKey(optionKeys, config);
  const colourConfig = colourKey ? (config.find((c) => c.name === colourKey) ?? null) : null;
  // The size option leads the row order; any further option follows it.
  const rest = optionKeys.filter((k) => k !== colourKey);
  const rowKeys = [...rest.filter((k) => isSizeOptionKey(k)), ...rest.filter((k) => !isSizeOptionKey(k))];
  const valueOrder = new Map<string, Map<string, number>>();
  for (const key of rowKeys) {
    const values = variants.map((v) => v.options?.[key]).filter((v): v is string => typeof v === 'string' && v !== '');
    const ordered = orderValues(values, config.find((c) => c.name === key)?.values);
    valueOrder.set(key, new Map(ordered.map((value, index) => [value, index])));
  }

  const priceOf: Record<string, number> = {};
  const colourOf: Record<string, string> = {};
  const groups = new Map<string, { variant: GridVariantInput; index: number }[]>();
  for (const [index, variant] of variants.entries()) {
    const raw = colourKey ? variant.options?.[colourKey] : '';
    const colour = typeof raw === 'string' ? raw : '';
    priceOf[variant.id] = validPrice(variant.price);
    colourOf[variant.id] = colour;
    const list = groups.get(colour);
    if (list) list.push({ variant, index });
    else groups.set(colour, [{ variant, index }]);
  }

  const colourValues = colourKey ? orderValuesAsConfigured([...groups.keys()], colourConfig?.values) : [...groups.keys()];
  const colours: GridColour[] = colourValues.map((value) => {
    const members = (groups.get(value) ?? []).slice().sort((a, b) => {
      for (const key of rowKeys) {
        const order = valueOrder.get(key)!;
        const ia = order.get(a.variant.options?.[key] ?? '') ?? Number.MAX_SAFE_INTEGER;
        const ib = order.get(b.variant.options?.[key] ?? '') ?? Number.MAX_SAFE_INTEGER;
        if (ia !== ib) return ia - ib;
      }
      return a.index - b.index;
    });
    const label = colourKey && value ? optionValueLabel(labels, colourKey, value) : '';
    const dual = colourKey ? swatchDualColor(colourConfig, value) : undefined;
    const css = colourKey && value ? swatchCssColor(colourConfig, value) : null;
    return {
      value,
      label,
      image: colourKey ? (swatchConfiguredImage(colourConfig, value) ?? null) : null,
      background: dual ? dualColorBackground(dual) : css,
      initials: initialsOf(label || value),
      rows: members.map(({ variant }) => {
        const parts = rowKeys
          .map((key) => {
            const v = variant.options?.[key];
            return typeof v === 'string' && v !== '' ? optionValueLabel(labels, key, v) : '';
          })
          .filter((text) => text !== '');
        return {
          variantId: variant.id,
          label: parts.length ? parts.join(' / ') : (typeof variant.sku === 'string' && variant.sku.trim()) || variant.id.slice(0, 8),
          listPrice: priceOf[variant.id],
          stock: input.trackInventory === true ? validStock(variant.stock) : null,
        };
      }),
    };
  });

  return {
    colourKey,
    colourKeyLabel: colourKey ? (labels?.names?.[colourKey] || colourKey) : null,
    colours,
    priceOf,
    colourOf,
    variantCount: variants.length,
  };
}

/** Colours keep the seller's order; values the config does not name follow as discovered. */
function orderValuesAsConfigured(values: readonly string[], configured: readonly string[] | undefined): string[] {
  const set = new Set(values);
  const inConfig = [...new Set((configured ?? []).filter((v) => set.has(v)))];
  return [...inConfig, ...values.filter((v) => !inConfig.includes(v))];
}

// ── Stock display ────────────────────────────────────────────────────────────

/** Steps of the `banded` stock display, largest first. */
export const STOCK_BANDS = [1000, 500, 100, 50, 10, 1] as const;

/**
 * What the stock cell shows. `exact`: the number. `banded`: the largest
 * step that fits ("50+"), and 0 at zero. `hidden` or no stock number: null
 * (no cell). `plus` says the number is a lower bound.
 */
export function stockDisplay(stock: number | null, mode: QuoteStockDisplay): { amount: number; plus: boolean } | null {
  if (mode === 'hidden' || stock === null || !Number.isFinite(stock)) return null;
  const amount = Math.max(0, Math.floor(stock));
  if (mode === 'exact' || amount === 0) return { amount, plus: false };
  const step = STOCK_BANDS.find((s) => amount >= s) ?? 1;
  return { amount: step, plus: true };
}

/**
 * The stock cell of a row on a store with the supplier app
 * (plans/namez-business/PHASE4-DESIGN.md, section 3.7). The payload number
 * alone is never trusted there: the API sends 999 for a variant whose stock
 * is unknown, so a number is shown only for a variant the facts' `stock`
 * block calls known.
 *
 * - `hidden`, or no block (facts not loaded yet, none published, request
 *   failed): null, no cell.
 * - block stale, variant unknown or missing from the block: "ask us".
 * - variant known: the payload number in the chosen mode; at 0 with an
 *   incoming date, the incoming quantity too (banded in `banded` mode).
 */
export type SupplierStockCell =
  | { kind: 'ask' }
  | { kind: 'count'; amount: number; plus: boolean; incoming?: { date: string; amount: number; plus: boolean } };

export function supplierStockCell(
  variantId: string,
  payloadStock: number | null,
  mode: QuoteStockDisplay,
  block: SupplierFactsStock | null | undefined,
): SupplierStockCell | null {
  if (mode === 'hidden' || !block) return null;
  if (block.stale) return { kind: 'ask' };
  const entry = Object.hasOwn(block.variants, variantId) ? block.variants[variantId] : undefined;
  if (!entry?.known) return { kind: 'ask' };
  const shown = stockDisplay(payloadStock, mode);
  if (!shown) return { kind: 'ask' };
  if (shown.amount === 0 && entry.incoming) {
    const incoming = stockDisplay(entry.incoming.qty, mode);
    if (incoming && incoming.amount > 0) return { kind: 'count', ...shown, incoming: { date: entry.incoming.date, ...incoming } };
  }
  return { kind: 'count', ...shown };
}

/**
 * The whole number a typed or pasted text starts with, as its digits: cut at
 * the first character that is not a digit, so "12.5" is 12 and "1,5" is 1
 * (never 125 or 15). Spaces in front are skipped; a text that starts with
 * anything else ("-5", "x12") holds no quantity.
 */
export function leadingDigits(text: string): string {
  return /^\s*(\d+)/.exec(text)?.[1] ?? '';
}

/** A typed quantity: the leading digits, at most `max`. Empty or zero = 0. */
export function parseTypedQuantity(text: string, max: number): number {
  const digits = leadingDigits(text);
  if (!digits) return 0;
  const n = Number(digits.slice(0, 12));
  return Number.isFinite(n) ? Math.min(Math.max(0, Math.floor(n)), max) : 0;
}
