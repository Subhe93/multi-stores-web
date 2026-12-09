// The product a model or article code belongs to: the one read behind the
// `/go/<code>` page (store app `supplier_sync`, plans/namez-business/
// PHASE7-DESIGN.md, section 7). Read-only, no credentials.
//
// SERVER SIDE ONLY: this file uses the server cache of Next and is never
// imported from a client component (the browser read of the app is
// `./api.ts`).

import { unstable_cache } from 'next/cache';
import { API_URL, storeTag } from '@/lib/api';
import { isRecord, isSlug, text } from './api';
import { cleanGoCode } from './code';

export interface SupplierGoTarget {
  slug: string;
  variant_id?: string;
}

/** Seconds a found code keeps its answer on the web server, so a repeated code does not reach the API. */
export const SUPPLIER_GO_REVALIDATE_SECONDS = 300;

/**
 * Seconds the answer of one code (a miss above all: the fetch cache keeps
 * only 200 answers) is kept on the web server. Every visitor reaches the API
 * from the web server's address and shares its request budget there, so a
 * repeated unknown code must not spend it.
 */
export const SUPPLIER_GO_MISS_SECONDS = 60;

/** Defensive read of the go answer: a slug that may stand in a link, an optional variant id. */
export function parseSupplierGo(raw: unknown): SupplierGoTarget | null {
  if (!isRecord(raw) || !isSlug(raw.slug)) return null;
  const variant = text(raw.variant_id);
  return variant && /^[A-Za-z0-9-]{1,64}$/.test(variant) ? { slug: raw.slug, variant_id: variant } : { slug: raw.slug };
}

/**
 * What the API said about a code:
 * - found: the published product (and variant) it belongs to;
 * - miss: a definitive "not there" (the neutral 404: unknown code, app off);
 * - unavailable: no answer to rely on (limit hit, 5xx, timeout, network). The
 *   code may well exist, so this is never shown as "not found".
 */
export type SupplierGoResult = { kind: 'found'; target: SupplierGoTarget } | { kind: 'miss' } | { kind: 'unavailable' };

/** Thrown inside the cached read, so a temporary failure is never kept. */
class SupplierGoUnavailable extends Error {}

/** A 4xx that is an answer; 408 / 429 and everything else are not (the rule of lib/apiAvailability). */
const isDefinitiveMiss = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

/** One read of the route: the target, null for a definitive miss; throws on a temporary failure. */
async function readSupplierGo(url: string, init: RequestInit): Promise<{ target: SupplierGoTarget | null }> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new SupplierGoUnavailable();
  }
  if (!res.ok) {
    if (isDefinitiveMiss(res.status)) return { target: null };
    throw new SupplierGoUnavailable();
  }
  let json: unknown;
  try {
    json = (await res.json()) as unknown;
  } catch {
    // A 200 without JSON is a proxy page, not an answer about the code.
    throw new SupplierGoUnavailable();
  }
  return { target: parseSupplierGo(isRecord(json) && isRecord(json.data) ? json.data : json) };
}

/**
 * The published product a model or article code belongs to. Server side.
 * In production a found code is kept for five minutes (fetch cache) and the
 * answer of a code, found or not, for one minute; both are store-tagged, so
 * a change in the store drops them. A temporary failure is never kept.
 */
export async function fetchSupplierGo(storeSlug: string, rawCode: string, locale?: string): Promise<SupplierGoResult> {
  const code = cleanGoCode(rawCode);
  if (!code) return { kind: 'miss' };
  const query = locale ? `?locale=${encodeURIComponent(locale)}` : '';
  const url = `${API_URL}/storefront/${encodeURIComponent(storeSlug)}/supplier/go/${encodeURIComponent(code)}${query}`;
  const cached = process.env.NODE_ENV === 'production';
  const tags = [storeTag(storeSlug)];
  // Same rule as the other storefront reads: cached in production only.
  const init: RequestInit & { next?: { tags: string[]; revalidate: number } } = cached
    ? { method: 'GET', next: { tags, revalidate: SUPPLIER_GO_REVALIDATE_SECONDS } }
    : { method: 'GET', cache: 'no-store' };
  try {
    const { target } = cached
      ? await unstable_cache(() => readSupplierGo(url, init), ['supplier-go', storeSlug, code, locale ?? ''], { tags, revalidate: SUPPLIER_GO_MISS_SECONDS })()
      : await readSupplierGo(url, init);
    return target ? { kind: 'found', target } : { kind: 'miss' };
  } catch {
    // Whatever failed (the read, or the cache around it): no answer about the code.
    return { kind: 'unavailable' };
  }
}
