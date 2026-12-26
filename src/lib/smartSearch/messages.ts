// Client messages of the smart search app. Every message of a store page is
// serialized into its HTML for the client provider, so the texts of the
// search panel are sent only to stores that have the app on: a store without
// it keeps exactly the page payload it had before the app existed.
// Pure: no React, no `next/*` import.

/**
 * The messages for the client provider of a store page: unchanged while the
 * `smart_search` app is on, else without the `smartSearch` namespace. The
 * input is not mutated.
 */
export function smartSearchClientMessages<T extends object>(messages: T, enabled: boolean): T {
  if (enabled || !('smartSearch' in messages)) return messages;
  const rest = { ...messages } as T & { smartSearch?: unknown };
  delete rest.smartSearch;
  return rest;
}
