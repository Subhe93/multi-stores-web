// Root page slugs the storefront serves with its own routes (static folders
// next to `app/store/[storeSlug]/[pageSlug]`). A store page with one of these
// slugs would never be reached, so the `[pageSlug]` route answers nothing for
// them. Mirrored by the API's `ROOT_ROUTE_RESERVED_SLUGS`
// (multi-stores-api/src/common/slug/wp-slug.ts), which also refuses them for
// new pages; `reservedSlugs.spec.ts` checks this list is a subset of it.
//
// Pure module: no `next/*` imports.

export const ROOT_PAGE_RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'products',
  'cart',
  'checkout',
  'auth',
  'account',
  'collections',
  'legal',
  'p',
  'market-not-found',
  // M184: the blog app (`/blog`, `/blog/<post>`, `/blog/category/...`).
  'blog',
]);
