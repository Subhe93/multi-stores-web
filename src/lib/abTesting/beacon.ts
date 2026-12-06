// A/B experiments (M181): the counting beacon of the storefront
// (contract 4.3). Best effort: it never throws and never blocks a click.

import { API_URL } from '@/lib/api';

export type AbEvent = 'visitor' | 'add_to_cart' | 'checkout_started' | 'target_missing' | 'js_error';

export interface AbBeaconBody {
  experiment_id: string;
  vid: string;
  event: AbEvent;
  product_id?: string;
}

/**
 * Sends one event. Resolves true when the API accepted the request (204);
 * the server alone decides whether it counts (variant, dedup, limits).
 */
export function sendAbEvent(storeSlug: string, body: AbBeaconBody): Promise<boolean> {
  try {
    if (typeof fetch !== 'function' || !storeSlug) return Promise.resolve(false);
    return fetch(`${API_URL}/storefront/${encodeURIComponent(storeSlug)}/ab/events`, {
      method: 'POST',
      keepalive: true,
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(
      (res) => res.ok,
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}
