// Redirect target of the cart and checkout pages of a store in catalog mode
// (store app `catalog_quote`, plans/namez-business/PHASE6-DESIGN.md, section
// 6.2 W2 / W3). Server side only; called only inside the branch of a store
// with the app, so no other store pays for these two reads.

import { headers } from 'next/headers';
import { getRequestPathPrefix } from '@/lib/market.server';
import { canonicalRedirectHref } from '@/lib/slugRoute';

export const REQUEST_BASKET_PATH = '/request/basket';
export const REQUEST_SENT_PATH = '/request/sent';

/**
 * Public URL of the request basket for this request: the path prefix of a
 * locale-path market when the proxy sent one, else the locale prefix the
 * URL carried (`x-locale`, set by the proxy only for a prefixed URL).
 */
export async function catalogBasketRedirect(): Promise<string> {
  const pathPrefix = await getRequestPathPrefix();
  let urlLocale: string | null = null;
  try {
    urlLocale = (await headers()).get('x-locale');
  } catch {
    urlLocale = null;
  }
  return canonicalRedirectHref(REQUEST_BASKET_PATH, urlLocale ? { lang: urlLocale } : {}, pathPrefix);
}
