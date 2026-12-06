// A/B experiments (M181): full document navigations of the experiment
// runtime, behind one object so tests can observe them.
export const abNavigation = {
  /**
   * True while experiment JS has run on the current page (set and cleared by
   * the runtime). Always false on a page without a variant-B experiment
   * with JS, so every store without the app navigates exactly as before.
   */
  jsActive: false,
  assign(href: string): void {
    window.location.assign(href);
  },
  reload(): void {
    window.location.reload();
  },
};

/**
 * `router.push(href)` of platform code that leaves the product page (buy
 * now, the designer's "to cart").
 *
 * While experiment JS has run, the destination is loaded as a new document
 * instead: nothing the code did can reach the cart or the checkout, and the
 * destination is not mounted once by the router and then again by the
 * runtime's reload fallback (which would start the checkout twice for
 * variant B only). Otherwise this is `router.push` and nothing else.
 */
export function abRouterPush(router: { push: (href: string) => void }, href: string): void {
  if (abNavigation.jsActive && typeof window !== 'undefined') {
    try {
      abNavigation.assign(href);
      return;
    } catch {
      // Fall through to the router.
    }
  }
  router.push(href);
}
