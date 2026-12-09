// Form rules of a quote request (store app `catalog_quote`). The same rules
// as the API (`quote-contact.ts`), checked in the browser first so a person
// gets the message next to the field before anything is sent. The server
// checks everything again; its coded answer is mapped onto the same fields.
// Pure: no React, no `next/*` import.

import { checkOrgNumber } from '@/lib/b2bValidators';
import type { QuoteContactInput, QuoteLineInput } from './api';
import type { CatalogQuoteSettings } from './settings';

export const QUOTE_FORM_FIELDS = ['name', 'company', 'org_number', 'email', 'phone', 'needed_by', 'print_choice', 'message'] as const;
export type QuoteFormField = (typeof QUOTE_FORM_FIELDS)[number];

export type QuoteFieldReason = 'REQUIRED' | 'FORMAT' | 'CHECKSUM' | 'RANGE' | 'INVALID' | 'TOO_LONG';
const REASONS: readonly string[] = ['REQUIRED', 'FORMAT', 'CHECKSUM', 'RANGE', 'INVALID', 'TOO_LONG'];

export type QuoteFormValues = Record<QuoteFormField, string>;
export type QuoteFormErrors = Partial<Record<QuoteFormField, QuoteFieldReason>>;

export const EMPTY_QUOTE_FORM: QuoteFormValues = {
  name: '',
  company: '',
  org_number: '',
  email: '',
  phone: '',
  needed_by: '',
  print_choice: '',
  message: '',
};

export const PRINT_CHOICES = ['NONE', 'PRINT', 'EMBROIDERY', 'UNSURE'] as const;
export type PrintChoice = (typeof PRINT_CHOICES)[number];

/** Field sizes of the API DTO. */
export const QUOTE_FIELD_MAX: Record<QuoteFormField, number> = {
  name: 120,
  company: 160,
  org_number: 32,
  email: 254,
  phone: 40,
  needed_by: 10,
  print_choice: 16,
  message: 4000,
};

export const NEEDED_BY_MAX_YEARS = 3;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[+0-9][0-9 ()./-]{4,38}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const oneLine = (v: string | undefined): string => (v ?? '').replace(/\s+/g, ' ').trim();

/** `YYYY-MM-DD` of a date in UTC. */
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** First and last day the "needed by" field accepts. */
export function neededByRange(now: Date): { min: string; max: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start);
  end.setUTCFullYear(end.getUTCFullYear() + NEEDED_BY_MAX_YEARS);
  return { min: isoDay(start), max: isoDay(end) };
}

function validIsoDate(raw: string): boolean {
  const m = ISO_DATE.exec(raw);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * Organisation number: 10 or 12 digits (separators stripped) must pass the
 * Swedish rule; anything else must match the generic format.
 */
export function orgNumberReason(raw: string): 'FORMAT' | 'CHECKSUM' | null {
  const digits = raw.replace(/[\s\-.]/g, '');
  const swedish = /^\d{10}$|^\d{12}$/.test(digits);
  const result = checkOrgNumber(swedish ? 'SE' : null, raw, swedish ? ['SE'] : []);
  if (result.ok) return null;
  return result.reason === 'CHECKSUM' ? 'CHECKSUM' : 'FORMAT';
}

type FormSettings = Pick<CatalogQuoteSettings, 'org_number_required' | 'form'>;

/** Reason per field that is not acceptable; an empty object = the form is fine. */
export function validateQuoteForm(values: QuoteFormValues, settings: FormSettings, now: Date): QuoteFormErrors {
  const errors: QuoteFormErrors = {};

  for (const field of QUOTE_FORM_FIELDS) {
    if ((values[field] ?? '').length > QUOTE_FIELD_MAX[field]) errors[field] = 'TOO_LONG';
  }

  if (!oneLine(values.name)) errors.name = 'REQUIRED';
  if (!oneLine(values.company)) errors.company = 'REQUIRED';

  const email = oneLine(values.email);
  if (!email) errors.email = 'REQUIRED';
  else if (!errors.email && !EMAIL.test(email)) errors.email = 'FORMAT';

  const org = oneLine(values.org_number);
  if (!org) {
    if (settings.org_number_required) errors.org_number = 'REQUIRED';
  } else if (!errors.org_number) {
    const reason = orgNumberReason(org);
    if (reason) errors.org_number = reason;
  }

  if (settings.form.phone !== 'hidden') {
    const phone = oneLine(values.phone);
    if (!phone) {
      if (settings.form.phone === 'required') errors.phone = 'REQUIRED';
    } else if (!errors.phone && !PHONE.test(phone)) errors.phone = 'FORMAT';
  } else {
    delete errors.phone;
  }

  if (settings.form.needed_by) {
    const day = oneLine(values.needed_by);
    if (day) {
      const { min, max } = neededByRange(now);
      if (!validIsoDate(day)) errors.needed_by = 'FORMAT';
      else if (day < min || day > max) errors.needed_by = 'RANGE';
    }
  } else {
    delete errors.needed_by;
  }

  if (settings.form.print_choice) {
    const choice = oneLine(values.print_choice);
    if (choice && !(PRINT_CHOICES as readonly string[]).includes(choice)) errors.print_choice = 'INVALID';
  } else {
    delete errors.print_choice;
  }

  return errors;
}

/** The first field with an error, in the order of the form. */
export function firstInvalidField(errors: QuoteFormErrors): QuoteFormField | null {
  return QUOTE_FORM_FIELDS.find((field) => errors[field]) ?? null;
}

/** The contact block of the request body: filled, visible fields only. */
export function contactBody(values: QuoteFormValues, settings: FormSettings): QuoteContactInput {
  const contact: QuoteContactInput = {
    name: oneLine(values.name),
    company: oneLine(values.company),
    email: oneLine(values.email),
  };
  const org = oneLine(values.org_number);
  if (org) contact.org_number = org;
  const phone = oneLine(values.phone);
  if (phone && settings.form.phone !== 'hidden') contact.phone = phone;
  const day = oneLine(values.needed_by);
  if (day && settings.form.needed_by) contact.needed_by = day;
  const choice = oneLine(values.print_choice);
  if (choice && settings.form.print_choice) contact.print_choice = choice;
  const message = (values.message ?? '').trim();
  if (message) contact.message = message;
  return contact;
}

/** The `fields` map of a `QUOTE_CONTACT_INVALID` answer, limited to known fields and reasons. */
export function fieldErrorsFromApi(fields: unknown): QuoteFormErrors {
  const out: QuoteFormErrors = {};
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return out;
  for (const field of QUOTE_FORM_FIELDS) {
    const reason = (fields as Record<string, unknown>)[field];
    if (typeof reason === 'string') out[field] = REASONS.includes(reason) ? (reason as QuoteFieldReason) : 'INVALID';
  }
  return out;
}

/** Keys of the form-level error texts (`labels.errors`). */
export type QuoteSubmitErrorKey =
  | 'contact'
  | 'unavailable'
  | 'limit'
  | 'dailyLimit'
  | 'tooFast'
  | 'captcha'
  | 'captchaUnavailable'
  | 'notAvailable'
  | 'network'
  | 'generic';

/** The text key for a refused submit. Never shows a raw API message. */
export function submitErrorKey(err: unknown): QuoteSubmitErrorKey {
  const e = err as { status?: unknown; code?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : 0;
  switch (typeof e?.code === 'string' ? e.code : '') {
    case 'QUOTE_CONTACT_INVALID':
      return 'contact';
    case 'QUOTE_LINES_UNAVAILABLE':
      return 'unavailable';
    case 'QUOTE_LIMIT_EXCEEDED':
      return 'limit';
    case 'QUOTE_DAILY_LIMIT':
      return 'dailyLimit';
    case 'AUTH_CAPTCHA_FAILED':
      return 'captcha';
    case 'AUTH_CAPTCHA_UNAVAILABLE':
      return 'captchaUnavailable';
    case 'QUOTE_REQUESTS_NOT_AVAILABLE':
      return 'notAvailable';
    default:
      break;
  }
  if (status === 429) return 'tooFast';
  if (status === 0) return 'network';
  return 'generic';
}

/** Key of a field message: `labels.form.errors[...]`. */
export function fieldErrorKey(field: QuoteFormField, reason: QuoteFieldReason): string {
  if (reason === 'REQUIRED') return 'required';
  if (reason === 'TOO_LONG') return 'tooLong';
  if (field === 'email') return 'email';
  if (field === 'phone') return 'phone';
  if (field === 'org_number') return reason === 'CHECKSUM' ? 'orgNumberChecksum' : 'orgNumber';
  if (field === 'needed_by') return reason === 'RANGE' ? 'neededByRange' : 'neededBy';
  return 'invalid';
}

/** A fresh idempotency key: 32 characters of [a-f0-9]. */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  const c = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * What the server hashes for a replay: lines, contact, locale and market.
 * The same fingerprint keeps its idempotency key (a retry answers the first
 * result again); any change gets a new key.
 */
export function bodyFingerprint(body: { lines: QuoteLineInput[]; contact: QuoteContactInput; locale?: string; market_key?: string }): string {
  const lines = [...body.lines]
    .map((l) => [l.variant_id, l.quantity] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const contact = Object.entries(body.contact).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([lines, contact, body.locale ?? null, body.market_key ?? null]);
}

/** A request number as the API formats it (`OF-2026-0001`), else null. */
export function cleanQuoteNumber(raw: unknown): string | null {
  return typeof raw === 'string' && /^[A-Z]{1,6}-\d{4}-\d{4,9}$/.test(raw) ? raw : null;
}
