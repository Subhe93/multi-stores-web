// Return path of the storefront sign-in / sign-up pages (M183 B1):
// `?next=<store-relative path>`. Only a plain path inside the current store
// is accepted, so the parameter can never send a shopper to another site
// (open redirect) or into a loop through the auth pages. The caller adds the
// locale / market prefix with `lp()`.
//
// Pure functions, no `next/*` import.

export const RETURN_PATH_PARAM = 'next';

const MAX_LENGTH = 512;
const PROBE_ORIGIN = 'https://x.invalid';
// Control characters, whitespace (incl. Unicode spaces) and DEL / C1.
const UNSAFE_CHARS = /[\u0000- \u007f-\u009f\s]/;

/**
 * The return path to use, or null when `raw` is not a safe store-relative
 * path. The hash is dropped (a review-link token can never ride along).
 */
export function safeStoreReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_LENGTH) return null;
  if (raw[0] !== '/') return null;
  // `//host` and `/\host` are protocol-relative in browsers.
  if (raw[1] === '/' || raw[1] === '\\') return null;
  if (raw.includes('\\') || raw.includes('://')) return null;
  if (UNSAFE_CHARS.test(raw)) return null;
  // No loop through the auth pages.
  if (raw === '/auth' || raw.startsWith('/auth/') || raw.startsWith('/auth?')) return null;
  // Paths are store-relative; the store prefix is never part of them.
  if (raw === '/store' || raw.startsWith('/store/')) return null;
  let url: URL;
  try {
    url = new URL(raw, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;
  // Dot segments can normalise to a protocol-relative path (`/.//host`).
  if (url.pathname.startsWith('//') || url.pathname.includes('\\')) return null;
  // Normalisation (`/a/../auth/login`) must not reopen the auth loop.
  if (url.pathname === '/auth' || url.pathname.startsWith('/auth/')) return null;
  if (url.pathname === '/store' || url.pathname.startsWith('/store/')) return null;
  return `${url.pathname}${url.search}`;
}

/** `path?next=<encoded next>` (`path` carries no query of its own). */
export function withReturnPath(path: string, next: string): string {
  return `${path}?${RETURN_PATH_PARAM}=${encodeURIComponent(next)}`;
}
