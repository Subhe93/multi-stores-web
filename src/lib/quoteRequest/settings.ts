// Public settings of the `catalog_quote` store app as the storefront payload
// carries them (`apps.catalog_quote.settings`; API projector
// `catalogQuotePublicSettings`). Lenient: anything odd is the default.
// Pure: no React, no `next/*` import.

export type QuoteFormPhoneMode = 'optional' | 'required' | 'hidden';

export interface CatalogQuoteSettings {
  org_number_required: boolean;
  form: {
    phone: QuoteFormPhoneMode;
    needed_by: boolean;
    print_choice: boolean;
  };
  /** Path of the store's privacy page (starts with one slash). */
  privacy_path: string;
}

export const CATALOG_QUOTE_DEFAULTS: CatalogQuoteSettings = {
  org_number_required: false,
  form: { phone: 'optional', needed_by: true, print_choice: true },
  privacy_path: '/legal/privacy',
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

export function normalizeCatalogQuoteSettings(raw: unknown): CatalogQuoteSettings {
  const r = isRecord(raw) ? raw : {};
  const f = isRecord(r.form) ? r.form : {};
  const d = CATALOG_QUOTE_DEFAULTS;
  return {
    org_number_required: typeof r.org_number_required === 'boolean' ? r.org_number_required : d.org_number_required,
    form: {
      phone: typeof f.phone === 'string' && PHONE_MODES.includes(f.phone) ? (f.phone as QuoteFormPhoneMode) : d.form.phone,
      needed_by: typeof f.needed_by === 'boolean' ? f.needed_by : d.form.needed_by,
      print_choice: typeof f.print_choice === 'boolean' ? f.print_choice : d.form.print_choice,
    },
    privacy_path: isStorePath(r.privacy_path) ? r.privacy_path : d.privacy_path,
  };
}
