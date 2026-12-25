/**
 * Completing a cart line's personalization in the cart (QShot hand-off).
 *
 * An external site (qshot.com) hands lines over with `?c=`; a line may arrive
 * without required values it cannot carry in a URL (a logo upload). The
 * hand-off quote prices such a line and flags it (`personalizationIncomplete`);
 * the cart then asks for the missing values with the product page's field
 * renderer. Pure helpers: request body / answer of
 * `POST /storefront/:slug/cart-fields`, which fields the cart shows, client
 * validation and display lines. Lines without the flag never get here.
 */
import {
  buildCartPayload,
  fieldErrorFromApi,
  fieldErrorsFrom,
  mapFormFields,
  validateFormValues,
  type FieldDisplayLine,
  type FormField,
  type PersonalizationProduct,
  type StorefrontCustomField,
  type Translate,
} from '@/lib/personalization/form';
import type { CartItem } from '@/hooks/useCart';

/** Max lines per request (the API caps the body at 20). */
export const CART_FIELDS_MAX_LINES = 20;

/** One answer of `POST /storefront/:slug/cart-fields`. */
export interface CartFieldsEntry {
  productId: string | null;
  customProductId: string | null;
  /** Product page slug in the page locale (fallback link); null if none. */
  slug: string | null;
  customFields: StorefrontCustomField[];
  fieldValues: { custom_field_id: string; value?: string | null; file_url?: string | null }[];
  /** Personalization app product: values are validated on the server. */
  personalizationEnabled: boolean;
}

/** The line kinds the helpers read. */
type FieldLine = Pick<CartItem, 'productId' | 'customProductId' | 'customFields' | 'missingFieldIds'>;

/** Cache / request key of a line's product (own or custom product). */
export function cartFieldsKey(line: Pick<CartItem, 'productId' | 'customProductId'>): string {
  return line.customProductId ? `c:${line.customProductId}` : `p:${line.productId}`;
}

/** Request body for a set of lines (one entry per distinct product, capped). */
export function buildCartFieldsBody(
  lines: readonly Pick<CartItem, 'productId' | 'customProductId'>[],
  locale?: string,
): { locale?: string; lines: { product_id?: string; custom_product_id?: string }[]; keys: string[] } {
  const keys: string[] = [];
  const out: { product_id?: string; custom_product_id?: string }[] = [];
  for (const l of lines) {
    const key = cartFieldsKey(l);
    if (keys.includes(key)) continue;
    if (out.length >= CART_FIELDS_MAX_LINES) break;
    keys.push(key);
    out.push(l.customProductId ? { custom_product_id: l.customProductId } : { product_id: l.productId });
  }
  return { ...(locale ? { locale } : {}), lines: out, keys };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Reads one entry leniently; null for anything out of shape. */
export function readCartFieldsEntry(raw: unknown): CartFieldsEntry | null {
  if (!isRecord(raw) || !Array.isArray(raw.custom_fields)) return null;
  const fields = raw.custom_fields.filter(
    (f): f is StorefrontCustomField => isRecord(f) && typeof f.id === 'string' && typeof f.type === 'string',
  );
  const values = Array.isArray(raw.field_values)
    ? raw.field_values.filter(
        (v): v is CartFieldsEntry['fieldValues'][number] => isRecord(v) && typeof v.custom_field_id === 'string',
      )
    : [];
  return {
    productId: typeof raw.product_id === 'string' ? raw.product_id : null,
    customProductId: typeof raw.custom_product_id === 'string' ? raw.custom_product_id : null,
    slug: typeof raw.slug === 'string' && raw.slug ? raw.slug : null,
    customFields: fields,
    fieldValues: values,
    personalizationEnabled: raw.personalization_enabled === true,
  };
}

/** Entries of an answer by request key (`keys` from `buildCartFieldsBody`). */
export function readCartFieldsAnswer(raw: unknown, keys: readonly string[]): Record<string, CartFieldsEntry | null> {
  const items = isRecord(raw) && Array.isArray(raw.items) ? raw.items : [];
  const out: Record<string, CartFieldsEntry | null> = {};
  keys.forEach((key, i) => {
    out[key] = readCartFieldsEntry(items[i]);
  });
  return out;
}

/** The entry as the personalization form helpers read a product. */
export function entryProduct(entry: CartFieldsEntry): PersonalizationProduct {
  return { custom_fields: entry.customFields, field_values: entry.fieldValues };
}

/** Field types the cart form renders (the M4.0 renderer of the product page). */
const FORM_TYPES = new Set<string>([
  'TEXT', 'NUMBER', 'SELECT', 'COLOR', 'TEXTAREA', 'BOOLEAN', 'DATE', 'IMAGE', 'FILE', 'FONT', 'MULTI_IMAGE',
]);
/** Upload fields: also offered when optional (a hand-off URL never carries a file). */
const UPLOAD_TYPES = new Set<string>(['IMAGE', 'FILE', 'MULTI_IMAGE']);

function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/** What the cart form of one incomplete line shows. */
export interface LineCompletion {
  /** Fields to ask for: empty required ones, plus empty optional uploads. */
  fields: FormField[];
  /** Every customer field of the product (display labels). */
  allFields: FormField[];
  /**
   * A missing required field the cart cannot render (an advanced app field
   * such as a repeater): the line must be completed on the product page.
   */
  needsProductPage: boolean;
}

/**
 * The fields the cart asks for on an incomplete line. Required fields count
 * as missing when the line has no value for them (or the quote named them);
 * empty optional uploads are offered too. Fields the creator filled
 * (custom products) are never shown.
 */
export function lineCompletion(
  entry: CartFieldsEntry,
  line: FieldLine,
  locale: string,
  primaryLocale: string,
): LineCompletion {
  const allFields = mapFormFields(entryProduct(entry), locale, primaryLocale).filter((f) => FORM_TYPES.has(f.type));
  const current = line.customFields ?? {};
  const named = new Set(line.missingFieldIds ?? []);
  const fields = allFields.filter((f) => {
    if (!isEmptyValue(current[f.id])) return false;
    return f.required || named.has(f.id) || UPLOAD_TYPES.has(f.type);
  });
  const renderable = new Set(allFields.map((f) => f.id));
  const prefilled = new Set(entry.fieldValues.map((v) => v.custom_field_id));
  const needsProductPage = [...named].some((id) => !renderable.has(id) && !prefilled.has(id));
  return { fields, allFields, needsProductPage };
}

/** The line's values with the buyer's input laid over (empty input dropped). */
export function mergeLineValues(
  current: Record<string, unknown> | undefined,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(current ?? {}) };
  for (const [id, v] of Object.entries(input)) {
    if (isEmptyValue(v)) delete out[id];
    else out[id] = v;
  }
  return out;
}

/**
 * Client check of the merged values (legacy products; app products are
 * checked by the server). Returns localized messages per field id; empty
 * when the values pass.
 */
export function completionErrors(
  entry: CartFieldsEntry,
  values: Record<string, unknown>,
  locale: string,
  primaryLocale: string,
  t: Translate,
): Record<string, string> {
  const res = validateFormValues(entryProduct(entry), values);
  if (res.ok) return {};
  return fieldErrorsFrom(res.issues, entryProduct(entry), locale, primaryLocale, t);
}

/**
 * Field messages of a refused save: an app `PERSONALIZATION_INVALID {errors}`
 * or a coded field error of the quote (`CUSTOM_FIELD_*`, `CUSTOMER_UPLOAD_*`).
 * Null when the error is not about a field of this product.
 */
export function completionApiErrors(
  err: unknown,
  entry: CartFieldsEntry,
  locale: string,
  primaryLocale: string,
  t: Translate,
  has: (key: string) => boolean,
): Record<string, string> | null {
  const product = entryProduct(entry);
  const e = err as { code?: unknown; errors?: unknown } | null;
  if (e?.code === 'PERSONALIZATION_INVALID' && Array.isArray(e.errors)) {
    const issues = e.errors
      .filter((x): x is Record<string, unknown> => isRecord(x) && typeof x.code === 'string')
      .map((x) => ({
        code: has(`errors.${x.code as string}`) ? (x.code as string) : 'CUSTOM_FIELD_INVALID_PAYLOAD',
        field_id: typeof x.field_id === 'string' ? x.field_id : '',
        field_name: typeof x.field_name === 'string' ? x.field_name : '',
        params: isRecord(x.params) ? x.params : undefined,
      }));
    return issues.length > 0 ? fieldErrorsFrom(issues, product, locale, primaryLocale, t) : null;
  }
  const one = fieldErrorFromApi(err, product, locale, primaryLocale, t, has);
  return one ? { [one.fieldId]: one.message } : null;
}

/**
 * "label: value" lines for a line that arrived without labels (hand-off):
 * every value whose field this product still has, in field order.
 */
export function unlabelledLineDisplay(
  entry: CartFieldsEntry,
  values: Record<string, unknown>,
  locale: string,
  primaryLocale: string,
): FieldDisplayLine[] {
  const fields = mapFormFields(entryProduct(entry), locale, primaryLocale);
  const order = new Map(fields.map((f, i) => [f.id, i]));
  return completionDisplay(values, fields).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** Display lines of the completed values (labels of the product's fields). */
export function completionDisplay(values: Record<string, unknown>, allFields: FormField[]): FieldDisplayLine[] {
  // Only fields of this product (a stale key never shows as a raw id).
  const known = new Set(allFields.map((f) => f.id));
  return (buildCartPayload(values, allFields).display ?? []).filter((l) => known.has(l.id));
}
