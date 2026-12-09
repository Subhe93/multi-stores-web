// Quantity bands as the storefront shows them (store app `catalog_quote`,
// plans/namez-business/PHASE7-DESIGN.md, sections 3 and 5). Every number
// comes from the shared module `@multi-stores/core/quote-bands`, the one the
// API prices a request with, so the product page, the basket, the stored
// request and the mail cannot disagree. Nothing here does money maths of its
// own. Pure: no React, no `next/*` import.

import {
  bandFor,
  bandUnitPrice,
  priceWithBands,
  tierIndexFor,
  tierLabel,
  type BandedLine,
  type BandLineInput,
  type QuoteTier,
  type QuoteTierScope,
} from '@multi-stores/core/quote-bands';
import { formatLocale } from '@/lib/storeLocales';

export type { BandedLine, BandLineInput, QuoteTier, QuoteTierScope };
export { bandUnitPrice, tierLabel };

export interface BandSettings {
  tiers: readonly QuoteTier[];
  tier_scope: QuoteTierScope;
}

/** Pieces that count towards the band without being priced here. */
export interface OtherPieces {
  total: number;
  byGroup?: Readonly<Record<string, number>>;
}

export interface BasketLineLike {
  product_id: string;
  quantity: number;
}

/** The request basket as "other pieces" of a product page. */
export function otherPiecesOf(lines: readonly BasketLineLike[]): Required<OtherPieces> {
  const byGroup: Record<string, number> = {};
  let total = 0;
  for (const line of lines) {
    const quantity = Number.isInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0;
    total += quantity;
    byGroup[line.product_id] = (byGroup[line.product_id] ?? 0) + quantity;
  }
  return { total, byGroup };
}

export interface ActiveBand {
  /** Pieces that chose the band: typed now plus the counted part of the basket. */
  counted: number;
  /** Counted pieces that are already in the basket. */
  fromBasket: number;
  /** -1 = no band (no tiers). */
  tierIndex: number;
  pct: number;
  label: string | null;
  /** The next band with a higher discount, or null on the last one. */
  next: { missing: number; pct: number; label: string } | null;
}

/**
 * The band a product page is in: `typed` pieces of the product `group` plus
 * what the basket already holds (all of it in `basket` scope, the same
 * product in `model` scope). With nothing counted yet the first band shows.
 */
export function activeBand(settings: BandSettings, group: string, typed: number, other?: OtherPieces | null): ActiveBand {
  const fromBasket = Math.max(0, settings.tier_scope === 'model' ? (other?.byGroup?.[group] ?? 0) : (other?.total ?? 0));
  const counted = Math.max(0, typed) + fromBasket;
  const tiers = settings.tiers;
  const tierIndex = tierIndexFor(tiers, Math.max(counted, 1));
  const tier = tierIndex >= 0 ? tiers[tierIndex] : null;
  let next: ActiveBand['next'] = null;
  if (tier) {
    const higher = tiers.slice(tierIndex + 1).find((t) => t.pct > tier.pct);
    if (higher) next = { missing: higher.min - counted, pct: higher.pct, label: tierLabel(higher) };
  }
  return { counted, fromBasket, tierIndex, pct: tier ? tier.pct : 0, label: tier ? tierLabel(tier) : null, next };
}

export interface GridSummary {
  lines: BandedLine[];
  /** Pieces of the priced lines. */
  totalPieces: number;
  total: number;
  /** True when a priced line has no listed price ("price on request"). */
  hasUnpriced: boolean;
}

/**
 * Prices what is typed into the grid. The one call of the shared pricing
 * function on the product page; the parity spec feeds it the vectors the API
 * is tested with.
 */
export function gridSummary(
  lines: readonly BandLineInput[],
  opts: { tiers: readonly QuoteTier[]; scope: QuoteTierScope; currency: string; otherPieces?: OtherPieces | null },
): GridSummary {
  const priced = priceWithBands(lines, {
    tiers: opts.tiers,
    scope: opts.scope,
    currency: opts.currency,
    ...(opts.otherPieces ? { otherPieces: opts.otherPieces } : {}),
  });
  return {
    lines: priced.lines,
    totalPieces: priced.totalPieces,
    total: priced.total,
    hasUnpriced: priced.lines.some((line) => line.quantity > 0 && !(line.listPrice > 0)),
  };
}

/** Unit price of one listed price in the band `pieces` reach. */
export function unitPriceAt(tiers: readonly QuoteTier[], pieces: number, listPrice: number, currency: string): number {
  return bandFor(tiers, Math.max(pieces, 1), listPrice, currency).unitPrice;
}

/** The lowest positive listed price, or null when none is positive. */
export function lowestListPrice(prices: readonly number[]): number | null {
  let lowest: number | null = null;
  for (const price of prices) {
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    if (lowest === null || price < lowest) lowest = price;
  }
  return lowest;
}

/**
 * The "from" price of a product page: the lowest positive listed price for
 * one piece (`single`), or that price in the best band (`best_tier`).
 * Null when no variant has a positive price.
 */
export function fromPrice(
  prices: readonly number[],
  settings: { tiers: readonly QuoteTier[]; from_basis: 'single' | 'best_tier' },
  currency: string,
): number | null {
  const lowest = lowestListPrice(prices);
  if (lowest === null) return null;
  if (settings.from_basis !== 'best_tier' || settings.tiers.length === 0) return unitPriceAt(settings.tiers, 1, lowest, currency);
  const best = settings.tiers.reduce((max, tier) => Math.max(max, tier.pct), 0);
  return bandUnitPrice(lowest, best, currency);
}

export interface TierRow {
  index: number;
  label: string;
  pct: number;
  /** Null when there is no positive listed price to show. */
  unitPrice: number | null;
}

/** The rows of the tier table for one listed price. */
export function tierRows(tiers: readonly QuoteTier[], listPrice: number | null, currency: string): TierRow[] {
  return tiers.map((tier, index) => ({
    index,
    label: tierLabel(tier),
    pct: tier.pct,
    unitPrice: listPrice !== null && listPrice > 0 ? bandUnitPrice(listPrice, tier.pct, currency) : null,
  }));
}

// ── The basket: numbers of the server preview, never computed here ──────────

export interface PricedLineLike {
  product_id: string;
  list_unit_price: number;
  unit_price: number;
  tier_pct: number;
  tier_label: string | null;
}

/** Whether the server lowered the unit price of a line. */
export function isBanded(line: Pick<PricedLineLike, 'list_unit_price' | 'unit_price' | 'tier_pct' | 'tier_label'>): boolean {
  return Boolean(line.tier_label) && line.tier_pct > 0 && line.unit_price < line.list_unit_price;
}

/**
 * The band every line of a list shares (the server's label and percent), or
 * null when the lines are in different bands or none is discounted.
 */
export function sharedBand(lines: readonly Pick<PricedLineLike, 'tier_pct' | 'tier_label'>[]): { label: string; pct: number } | null {
  const first = lines[0];
  if (!first || !first.tier_label || !(first.tier_pct > 0)) return null;
  for (const line of lines) {
    if (line.tier_label !== first.tier_label || line.tier_pct !== first.tier_pct) return null;
  }
  return { label: first.tier_label, pct: first.tier_pct };
}

/** A percent as text in the page locale: 20, 12,5. */
export function formatPct(pct: number, locale: string): string {
  try {
    return new Intl.NumberFormat(formatLocale(locale), { maximumFractionDigits: 2 }).format(pct);
  } catch {
    return String(pct);
  }
}
