// Browser calls of the `catalog_quote` store app (plans/namez-business/
// PHASE6-DESIGN.md, section 3): the price preview and the submit. The browser
// talks to the API directly, so the per-IP limits see the real visitor.
//
// A body names variants and quantities only (plus the contact fields on
// submit). No price, title or total is ever sent: the server computes them.

import { API_URL } from '@/lib/api';

export interface QuoteLineInput {
  variant_id: string;
  quantity: number;
}

export interface QuotePreviewLine {
  variant_id: string;
  product_id: string;
  quantity: number;
  title: string;
  product_slug: string | null;
  supplier_ref: string | null;
  model_ref: string | null;
  colour: string | null;
  size: string | null;
  options: { name: string; value: string; name_label: string; value_label: string }[];
  image_url: string | null;
  list_unit_price: number;
  unit_price: number;
  tier_pct: number;
  tier_label: string | null;
  line_total: number;
}

export interface QuotePreview {
  currency: string;
  lines: QuotePreviewLine[];
  /** Variant ids of the request that cannot be requested (any more). */
  unavailable: string[];
  total_pieces: number;
  estimated_total: number;
}

export interface QuoteContactInput {
  name: string;
  company: string;
  email: string;
  org_number?: string;
  phone?: string;
  needed_by?: string;
  print_choice?: string;
  message?: string;
}

export interface QuoteSubmitBody {
  idempotency_key: string;
  lines: QuoteLineInput[];
  contact: QuoteContactInput;
  locale?: string;
  market_key?: string;
  hostname?: string;
  /** Honeypot: sent only when something filled the hidden field. */
  website?: string;
  turnstile_token?: string;
}

export interface QuoteSubmitAnswer {
  ok: true;
  /** Null only for a dropped spam post. */
  number: string | null;
  created_at?: string;
  currency?: string;
  total_pieces?: number;
  estimated_total?: number;
}

/** A refused call: HTTP status, the stable code and the coded extras. */
export class QuoteApiError extends Error {
  status: number;
  code?: string;
  /** `QUOTE_CONTACT_INVALID`: reason per contact field. */
  fields?: Record<string, string>;
  /** `QUOTE_LINES_UNAVAILABLE`: variant ids. */
  unavailable?: string[];
  /** `QUOTE_LIMIT_EXCEEDED`: which limit. */
  limit?: string;

  constructor(status: number, body: Record<string, unknown>) {
    // The API message is never shown: the form translates the code.
    super(typeof body.code === 'string' ? body.code : `HTTP ${status}`);
    this.name = 'QuoteApiError';
    this.status = status;
    if (typeof body.code === 'string') this.code = body.code;
    if (body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields)) {
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(body.fields)) if (typeof value === 'string') fields[key] = value;
      this.fields = fields;
    }
    if (Array.isArray(body.unavailable)) this.unavailable = body.unavailable.filter((v): v is string => typeof v === 'string');
    if (typeof body.limit === 'string') this.limit = body.limit;
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  // An error answer without a JSON body (a proxy page, an empty 429) still
  // becomes an error carrying its HTTP status.
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new QuoteApiError(res.status, json && typeof json === 'object' ? json : {});
  return json.data as T;
}

const base = (storeSlug: string) => `/storefront/${encodeURIComponent(storeSlug)}/quote-requests`;

export function previewQuote(
  storeSlug: string,
  body: { lines: QuoteLineInput[]; locale?: string; market_key?: string },
  signal?: AbortSignal,
): Promise<QuotePreview> {
  return post<QuotePreview>(`${base(storeSlug)}/preview`, body, signal);
}

export function submitQuote(storeSlug: string, body: QuoteSubmitBody): Promise<QuoteSubmitAnswer> {
  return post<QuoteSubmitAnswer>(base(storeSlug), body);
}
