// Share link of an affiliate code (plans/affiliate PHASE1-PLAN.md section 8):
// built in the browser from the origin the affiliate stands on, the store
// root of the current path (locale / market prefix kept) and the first
// `coupon_param` key. The coupon auto-apply of the cart reads that key on
// any store page, so the link only works while `coupon_autoapply` is on.
// Pure: no React, no `next/*` import.

import type { CheckoutSettings } from '../checkoutSettings';

/** The share link, or null when the store would ignore it. */
export function affiliateShareLink(input: {
  origin: string;
  /** Store root of the current path, e.g. `/`, `/sv/` or `/de-at`. */
  rootPath: string;
  code: string | null | undefined;
  settings: Pick<CheckoutSettings, 'coupon_param' | 'coupon_autoapply'>;
}): string | null {
  const code = (input.code ?? '').trim();
  const param = input.settings.coupon_param[0];
  if (!input.settings.coupon_autoapply || !code || !param) return null;
  const origin = input.origin.replace(/\/+$/, '');
  // `/sv/` -> `/sv` (no trailing-slash redirect); the bare root stays `/`.
  const trimmed = input.rootPath.replace(/\/+$/, '');
  const root = trimmed === '' ? '/' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const query = new URLSearchParams({ [param]: code }).toString();
  return `${origin}${root}?${query}`;
}
