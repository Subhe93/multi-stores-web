// Display helpers of the affiliate tab. Money arrives as a decimal string in
// major units (CONTRACT.md: never a float on the wire); it is only turned
// into a number for Intl formatting, never for arithmetic.
// Pure: no React, no `next/*` import.

import { formatPrice } from '../format';
import { formatLocale } from '../storeLocales';

/** A wire amount ("72.00", "-14.40", "926") formatted in `currency`. */
export function formatAffiliateMoney(amount: string | null | undefined, currency: string, locale: string): string {
  const n = Number(amount);
  return formatPrice(Number.isFinite(n) ? n : 0, currency, locale);
}

/** Basis points as a plain percent number: 1000 -> "10", 750 -> "7.5" (locale digits). */
export function formatRatePercent(rateBp: number, locale: string): string {
  const bp = Number.isFinite(rateBp) ? Math.trunc(rateBp) : 0;
  return new Intl.NumberFormat(formatLocale(locale), { maximumFractionDigits: 2 }).format(bp / 100);
}

/** `YYYY-MM-DD` (UTC day) as a localized date, never shifted by the viewer's time zone. */
export function formatAffiliateDay(day: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toLocaleDateString(formatLocale(locale, 'date'), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Buyer discount line of the summary: null for a zero or unknown discount. */
export function buyerDiscount(
  kind: 'percentage' | 'fixed' | null,
  value: string | null,
): { kind: 'percentage' | 'fixed'; value: number } | null {
  if (kind !== 'percentage' && kind !== 'fixed') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return { kind, value: n };
}

/** Number of pages of a paged answer (at least 1). */
export function pageCount(total: number, limit: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(limit) || limit <= 0 || total <= 0) return 1;
  return Math.max(1, Math.ceil(total / limit));
}
