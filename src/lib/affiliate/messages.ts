// Client messages of the affiliates app. Every message of a store page is
// serialized into its HTML for the client provider, so the texts of the
// affiliate tab are sent only to stores that have the app on: a store
// without it keeps exactly the page payload it had before the app existed.
// Pure: no React, no `next/*` import.

type Messages = Record<string, unknown>;

const isObj = (v: unknown): v is Messages => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The messages for the client provider of a store page: unchanged while the
 * `affiliates` app is on, else without `account.affiliate`. The input is not
 * mutated; other namespaces keep their object identity.
 */
export function affiliateClientMessages<T extends object>(messages: T, enabled: boolean): T {
  if (enabled || !isObj(messages)) return messages;
  const account = messages.account;
  if (!isObj(account) || !('affiliate' in account)) return messages;
  const rest: Messages = { ...account };
  delete rest.affiliate;
  return { ...messages, account: rest } as T;
}
