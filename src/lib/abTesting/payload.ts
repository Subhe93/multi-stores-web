// A/B experiments on product pages (M181, store app `ab_testing`).
//
// The experiment payload of one product page: read from the API on the
// server, normalized here and embedded in the page as inert JSON
// (plans/namez-store-apps/M181-API-CONTRACT.md 4.1 / 4.2). The payload is the
// same for every visitor; the variant is picked in the browser.

import { AB_CODE_MAX_BYTES, AB_MAX_TARGETS, abUtf8Bytes } from '@multi-stores/core/ab-testing';
import { CONSENT_PURPOSE_VERSION } from '@/lib/consent';

/** Query parameter of a private preview link (forces B, never counted). */
export const AB_PREVIEW_PARAM = 'ab_preview';
/** Id of the inert JSON element that carries the payload. */
export const AB_DATA_ELEMENT_ID = 'msab-data';
/** Id of the inline script that picks the variant. */
export const AB_HEAD_ELEMENT_ID = 'msab-head';
/** Id of the style element the script adds to <head> (variant B only). */
export const AB_STYLE_ELEMENT_ID = 'msab-css';

export interface AbStorefrontPayload {
  v: 1;
  id: string;
  product_id: string;
  split_b: number;
  css: string;
  js: string;
  targets: string[];
  consent: 'none' | 'analytics';
  consent_pv: number;
  /** Store slug: key of the consent record and of the exposure store. */
  slug: string;
  preview?: true;
}

/** State the head script leaves on `window.__msab`. */
export interface AbWindowState {
  id: string;
  v: 'A' | 'B';
  /** 1: this visitor is counted (not a bot, consent given, cookie stored). */
  c: 0 | 1;
  vid?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/i;
const PREVIEW_TOKEN_RE = /^[0-9a-f]{64}$/i;
const TARGET_RE = /^\[data-section-(?:id|key)="[A-Za-z0-9_-]{1,80}"\]$/;

/** The preview token of a request, or null (absent, repeated, malformed). */
export function abPreviewToken(value: unknown): string | null {
  return typeof value === 'string' && PREVIEW_TOKEN_RE.test(value) ? value : null;
}

/**
 * The API answer as the page embeds it, or null. Anything malformed gives
 * null (the page then renders exactly as without an experiment); unknown
 * keys are dropped, so nothing but the documented fields reaches the page.
 */
export function normalizeAbPayload(raw: unknown, storeSlug: string): AbStorefrontPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  if (typeof r.id !== 'string' || !UUID_RE.test(r.id)) return null;
  if (typeof r.product_id !== 'string' || !UUID_RE.test(r.product_id)) return null;
  if (typeof r.split_b !== 'number' || !Number.isInteger(r.split_b) || r.split_b < 1 || r.split_b > 99) return null;
  if (typeof r.css !== 'string' || typeof r.js !== 'string') return null;
  if (abUtf8Bytes(r.css) > AB_CODE_MAX_BYTES || abUtf8Bytes(r.js) > AB_CODE_MAX_BYTES) return null;
  if (r.consent !== 'none' && r.consent !== 'analytics') return null;
  if (!SLUG_RE.test(storeSlug)) return null;
  const targets = Array.isArray(r.targets)
    ? r.targets.filter((t): t is string => typeof t === 'string' && TARGET_RE.test(t)).slice(0, AB_MAX_TARGETS)
    : [];
  return {
    v: 1,
    id: r.id,
    product_id: r.product_id,
    split_b: r.split_b,
    css: r.css,
    js: r.js,
    targets,
    consent: r.consent,
    // The API does not know the storefront's consent version (always 0).
    consent_pv: r.consent === 'analytics' ? CONSENT_PURPOSE_VERSION : 0,
    slug: storeSlug,
    ...(r.preview === true ? { preview: true as const } : null),
  };
}

/**
 * JSON text of the payload for a `<script type="application/json">`. `<` is
 * escaped so no css / js value can close the element or open a comment; the
 * two line separators are escaped for old parsers.
 */
export function serializeAbPayload(payload: AbStorefrontPayload): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Reads the payload back from the page (client side); null when absent. */
export function readAbPayloadFromDocument(doc: Document = document): AbStorefrontPayload | null {
  try {
    const el = doc.getElementById(AB_DATA_ELEMENT_ID);
    if (!el || !el.textContent) return null;
    const parsed = JSON.parse(el.textContent) as AbStorefrontPayload;
    return parsed && typeof parsed === 'object' && typeof parsed.id === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
