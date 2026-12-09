// Public settings of the `catalog_quote` store app as the storefront payload
// carries them (`apps.catalog_quote.settings`; API projector
// `catalogQuotePublicSettings`). Lenient: anything odd is the default.
// Pure: no React, no `next/*` import.
//
// Phase 7 keys (quantity bands, band scope, "from" basis, stock display,
// stock note): the bands are read with the shared lenient parser, the one
// the API uses, so a broken stored value means "no bands" on both sides.

import { parseQuoteTiers, type QuoteTier, type QuoteTierScope } from '@multi-stores/core/quote-bands';

export type QuoteFormPhoneMode = 'optional' | 'required' | 'hidden';
export type QuoteFromBasis = 'single' | 'best_tier';
export type QuoteStockDisplay = 'exact' | 'banded' | 'hidden';

/** Locales a stock note can be stored for. */
export const STOCK_NOTE_LOCALES = ['sv', 'en', 'ar', 'tr', 'de', 'fr'] as const;
export type StockNoteLocale = (typeof STOCK_NOTE_LOCALES)[number];
export const STOCK_NOTE_MAX = 200;

export interface CatalogQuoteSettings {
  org_number_required: boolean;
  form: {
    phone: QuoteFormPhoneMode;
    needed_by: boolean;
    print_choice: boolean;
  };
  /** Path of the store's privacy page (starts with one slash). */
  privacy_path: string;
  /** Quantity bands; an empty list = no bands. */
  tiers: QuoteTier[];
  /** Which pieces choose the band: the whole request or the same product. */
  tier_scope: QuoteTierScope;
  /** Basis of the "from" price of a product page. */
  from_basis: QuoteFromBasis;
  stock_display: QuoteStockDisplay;
  /** Stock note per locale. An absent locale = the built-in text, '' = no note. */
  stock_note: Partial<Record<StockNoteLocale, string>>;
}

export const CATALOG_QUOTE_DEFAULTS: CatalogQuoteSettings = {
  org_number_required: false,
  form: { phone: 'optional', needed_by: true, print_choice: true },
  privacy_path: '/legal/privacy',
  tiers: parseQuoteTiers(undefined),
  tier_scope: 'basket',
  from_basis: 'single',
  stock_display: 'exact',
  stock_note: {},
};

const PHONE_MODES: readonly string[] = ['optional', 'required', 'hidden'];

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** A path of the store itself: one leading slash, no scheme, no backslash, no whitespace. */
export function isStorePath(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.length <= 200 &&
    /^\/(?!\/)[^\s\\]*$/.test(v) &&
    ![...v].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)
  );
}

/** A stock note as the API accepts it: short text without markup or a line break. */
export function isStockNote(v: unknown): v is string {
  return typeof v === 'string' && v.length <= STOCK_NOTE_MAX && !/[<>\r\n]/.test(v);
}

export function normalizeCatalogQuoteSettings(raw: unknown): CatalogQuoteSettings {
  const r = isRecord(raw) ? raw : {};
  const f = isRecord(r.form) ? r.form : {};
  const d = CATALOG_QUOTE_DEFAULTS;
  const stockNote: CatalogQuoteSettings['stock_note'] = {};
  if (isRecord(r.stock_note)) {
    for (const locale of STOCK_NOTE_LOCALES) {
      const text = r.stock_note[locale];
      if (isStockNote(text)) stockNote[locale] = text;
    }
  }
  return {
    org_number_required: typeof r.org_number_required === 'boolean' ? r.org_number_required : d.org_number_required,
    form: {
      phone: typeof f.phone === 'string' && PHONE_MODES.includes(f.phone) ? (f.phone as QuoteFormPhoneMode) : d.form.phone,
      needed_by: typeof f.needed_by === 'boolean' ? f.needed_by : d.form.needed_by,
      print_choice: typeof f.print_choice === 'boolean' ? f.print_choice : d.form.print_choice,
    },
    privacy_path: isStorePath(r.privacy_path) ? r.privacy_path : d.privacy_path,
    // Absent = the default bands, valid = itself, broken = none (never a made-up discount).
    tiers: parseQuoteTiers(r.tiers),
    tier_scope: r.tier_scope === 'model' || r.tier_scope === 'basket' ? r.tier_scope : d.tier_scope,
    from_basis: r.from_basis === 'best_tier' || r.from_basis === 'single' ? r.from_basis : d.from_basis,
    stock_display: r.stock_display === 'banded' || r.stock_display === 'hidden' || r.stock_display === 'exact' ? r.stock_display : d.stock_display,
    stock_note: stockNote,
  };
}
