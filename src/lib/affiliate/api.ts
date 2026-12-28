// Browser calls of the affiliates app (plans/affiliate CONTRACT.md 3.2): the
// signed-in customer's own summary and commission log. The browser talks to
// the API directly, like the reviews app, so the per-IP throttle sees the
// real visitor.

import { api, type ApiError } from '../api';
import type { CustomerAffiliateCommissionsResponse, CustomerAffiliateSummary } from './types';

const base = (storeSlug: string) => `/storefront/${encodeURIComponent(storeSlug)}/affiliate/mine`;

// In-flight summary requests, shared by the account layout (tab visibility)
// and the affiliate page, so one page view asks once. Dropped when settled.
const inflight = new Map<string, Promise<CustomerAffiliateSummary>>();

export const affiliateApi = {
  summary(storeSlug: string, token: string): Promise<CustomerAffiliateSummary> {
    const key = `${storeSlug}\u0000${token}`;
    const running = inflight.get(key);
    if (running) return running;
    const request = api<CustomerAffiliateSummary>(`${base(storeSlug)}/summary`, { token }).finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, request);
    return request;
  },

  commissions: (storeSlug: string, page: number, token: string) =>
    api<CustomerAffiliateCommissionsResponse>(
      `${base(storeSlug)}/commissions${page > 1 ? `?page=${page}` : ''}`,
      { token },
    ),
};

/**
 * True when the answer means "no affiliate tab for this customer": no link
 * in this store (404 AFFILIATE_NOT_FOUND), the app is off (403
 * STORE_APP_NOT_ENABLED), or the session is not a customer of this store.
 * Any other failure (network, 5xx, rate limit) is a load error.
 */
export function isNoAffiliateError(err: unknown): boolean {
  const e = err as ApiError | null | undefined;
  if (!e || typeof e !== 'object') return false;
  if (e.status === 404) return true;
  if (e.status === 403) return true;
  return e.code === 'AFFILIATE_NOT_FOUND' || e.code === 'STORE_APP_NOT_ENABLED';
}
