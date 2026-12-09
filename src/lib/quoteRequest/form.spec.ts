import { describe, expect, it } from 'vitest';
import {
  EMPTY_QUOTE_FORM,
  bodyFingerprint,
  cleanQuoteNumber,
  contactBody,
  fieldErrorKey,
  fieldErrorsFromApi,
  firstInvalidField,
  neededByRange,
  newIdempotencyKey,
  orgNumberReason,
  submitErrorKey,
  validateQuoteForm,
  type QuoteFormValues,
} from './form';
import { CATALOG_QUOTE_DEFAULTS, normalizeCatalogQuoteSettings } from './settings';
import en from '@/i18n/quoteRequest/en.json';

// Form rules of a quote request (store app `catalog_quote`): the browser
// applies the rules of the API (`quote-contact.ts`) and maps the API's coded
// answers onto fields and friendly texts.

const NOW = new Date('2026-12-09T10:00:00.000Z');
const settings = CATALOG_QUOTE_DEFAULTS;
const filled: QuoteFormValues = {
  ...EMPTY_QUOTE_FORM,
  name: 'Anna Berg',
  company: 'Berg Bygg AB',
  email: 'anna@berg.example',
};
const check = (patch: Partial<QuoteFormValues>, s = settings) => validateQuoteForm({ ...filled, ...patch }, s, NOW);

describe('validateQuoteForm', () => {
  it('accepts the three required fields alone', () => {
    expect(check({})).toEqual({});
  });

  it('names every missing required field', () => {
    expect(validateQuoteForm(EMPTY_QUOTE_FORM, settings, NOW)).toEqual({ name: 'REQUIRED', company: 'REQUIRED', email: 'REQUIRED' });
    expect(check({ name: '   ', company: '\t' })).toEqual({ name: 'REQUIRED', company: 'REQUIRED' });
  });

  it('checks the email format', () => {
    for (const bad of ['anna', 'anna@', '@berg.example', 'anna@berg', 'an na@berg.example']) expect(check({ email: bad })).toEqual({ email: 'FORMAT' });
    expect(check({ email: '  Anna@Berg.Example ' })).toEqual({});
  });

  it('organisation number: optional by default, required by the setting', () => {
    expect(check({ org_number: '' })).toEqual({});
    const required = normalizeCatalogQuoteSettings({ org_number_required: true });
    expect(check({ org_number: '' }, required)).toEqual({ org_number: 'REQUIRED' });
    expect(check({ org_number: '556036-0793' }, required)).toEqual({});
  });

  it('organisation number: 10 or 12 digits follow the Swedish rule, anything else the generic format', () => {
    // Volvo AB, a real number with a valid check digit.
    expect(orgNumberReason('556012-5790')).toBeNull();
    expect(orgNumberReason('5560125790')).toBeNull();
    expect(orgNumberReason('16 556012-5790')).toBeNull();
    expect(orgNumberReason('556012-5791')).toBe('CHECKSUM');
    expect(orgNumberReason('HRB 12345')).toBeNull();
    expect(orgNumberReason('x')).toBe('FORMAT');
    expect(orgNumberReason('!!!!!')).toBe('FORMAT');
    expect(check({ org_number: '556012-5791' })).toEqual({ org_number: 'CHECKSUM' });
    expect(check({ org_number: '??' })).toEqual({ org_number: 'FORMAT' });
  });

  it('phone follows the form setting', () => {
    expect(check({ phone: '' })).toEqual({});
    expect(check({ phone: '+46 70 123 45 67' })).toEqual({});
    expect(check({ phone: 'call me' })).toEqual({ phone: 'FORMAT' });
    const required = normalizeCatalogQuoteSettings({ form: { phone: 'required' } });
    expect(check({ phone: '' }, required)).toEqual({ phone: 'REQUIRED' });
    // A hidden field is never an error, whatever it holds.
    const hidden = normalizeCatalogQuoteSettings({ form: { phone: 'hidden' } });
    expect(check({ phone: 'call me' }, hidden)).toEqual({});
  });

  it('needed by: a real date from today to three years ahead', () => {
    expect(neededByRange(NOW)).toEqual({ min: '2026-12-09', max: '2029-12-09' });
    expect(check({ needed_by: '2026-12-09' })).toEqual({});
    expect(check({ needed_by: '2029-12-09' })).toEqual({});
    expect(check({ needed_by: '2026-12-08' })).toEqual({ needed_by: 'RANGE' });
    expect(check({ needed_by: '2029-12-10' })).toEqual({ needed_by: 'RANGE' });
    expect(check({ needed_by: '2027-02-31' })).toEqual({ needed_by: 'FORMAT' });
    expect(check({ needed_by: '09/12/2027' })).toEqual({ needed_by: 'FORMAT' });
    const off = normalizeCatalogQuoteSettings({ form: { needed_by: false } });
    expect(check({ needed_by: 'whatever' }, off)).toEqual({});
  });

  it('print choice: one of the four fixed keys', () => {
    for (const ok of ['', 'NONE', 'PRINT', 'EMBROIDERY', 'UNSURE']) expect(check({ print_choice: ok })).toEqual({});
    expect(check({ print_choice: 'LASER' })).toEqual({ print_choice: 'INVALID' });
    const off = normalizeCatalogQuoteSettings({ form: { print_choice: false } });
    expect(check({ print_choice: 'LASER' }, off)).toEqual({});
  });

  it('refuses a value longer than the API accepts', () => {
    expect(check({ name: 'a'.repeat(121) })).toEqual({ name: 'TOO_LONG' });
    expect(check({ company: 'a'.repeat(161) })).toEqual({ company: 'TOO_LONG' });
    expect(check({ message: 'a'.repeat(4001) })).toEqual({ message: 'TOO_LONG' });
    expect(check({ message: 'a'.repeat(4000) })).toEqual({});
  });

  it('the first invalid field follows the order of the form', () => {
    expect(firstInvalidField({ email: 'FORMAT', company: 'REQUIRED', message: 'TOO_LONG' })).toBe('company');
    expect(firstInvalidField({})).toBeNull();
  });
});

describe('contactBody', () => {
  it('sends trimmed values and only the filled, visible fields', () => {
    expect(contactBody({ ...filled, name: '  Anna   Berg ', message: '  Hello\nthere  ' }, settings)).toEqual({
      name: 'Anna Berg',
      company: 'Berg Bygg AB',
      email: 'anna@berg.example',
      message: 'Hello\nthere',
    });
    const all = { ...filled, org_number: '556012-5790', phone: '+46 70 123', needed_by: '2027-01-15', print_choice: 'PRINT', message: 'x' };
    expect(Object.keys(contactBody(all, settings)).sort()).toEqual(['company', 'email', 'message', 'name', 'needed_by', 'org_number', 'phone', 'print_choice']);
    const hidden = normalizeCatalogQuoteSettings({ form: { phone: 'hidden', needed_by: false, print_choice: false } });
    expect(Object.keys(contactBody(all, hidden)).sort()).toEqual(['company', 'email', 'message', 'name', 'org_number']);
  });
});

describe('API answers', () => {
  it('maps the fields of QUOTE_CONTACT_INVALID, known fields and reasons only', () => {
    expect(fieldErrorsFromApi({ email: 'FORMAT', org_number: 'CHECKSUM', needed_by: 'RANGE', hacker: 'REQUIRED', phone: 'SOMETHING_NEW', name: 5 })).toEqual({
      email: 'FORMAT',
      org_number: 'CHECKSUM',
      needed_by: 'RANGE',
      phone: 'INVALID',
    });
    for (const odd of [null, undefined, 'x', []]) expect(fieldErrorsFromApi(odd)).toEqual({});
  });

  it('every refusal has a friendly text key, never a raw message', () => {
    const key = (status: number, code?: string) => submitErrorKey({ status, code, message: 'RAW SERVER TEXT' });
    expect(key(422, 'QUOTE_CONTACT_INVALID')).toBe('contact');
    expect(key(422, 'QUOTE_LINES_UNAVAILABLE')).toBe('unavailable');
    expect(key(422, 'QUOTE_LIMIT_EXCEEDED')).toBe('limit');
    expect(key(429, 'QUOTE_DAILY_LIMIT')).toBe('dailyLimit');
    expect(key(429)).toBe('tooFast');
    expect(key(400, 'AUTH_CAPTCHA_FAILED')).toBe('captcha');
    expect(key(503, 'AUTH_CAPTCHA_UNAVAILABLE')).toBe('captchaUnavailable');
    expect(key(404, 'QUOTE_REQUESTS_NOT_AVAILABLE')).toBe('notAvailable');
    expect(key(409, 'QUOTE_IDEMPOTENCY_CONFLICT')).toBe('generic');
    expect(key(500, 'QUOTE_SUBMIT_FAILED')).toBe('generic');
    expect(key(400)).toBe('generic');
    // A failed fetch has no status at all.
    expect(submitErrorKey(new TypeError('Failed to fetch'))).toBe('network');
    expect(submitErrorKey(null)).toBe('network');
    // Every key exists in the texts.
    for (const k of ['contact', 'unavailable', 'limit', 'dailyLimit', 'tooFast', 'captcha', 'captchaUnavailable', 'notAvailable', 'network', 'generic'] as const) {
      expect(typeof en.errors[k]).toBe('string');
    }
  });

  it('every field reason has a text', () => {
    const fields = ['name', 'company', 'org_number', 'email', 'phone', 'needed_by', 'print_choice', 'message'] as const;
    const reasons = ['REQUIRED', 'FORMAT', 'CHECKSUM', 'RANGE', 'INVALID', 'TOO_LONG'] as const;
    for (const field of fields) {
      for (const reason of reasons) {
        const key = fieldErrorKey(field, reason);
        expect(typeof (en.form.errors as Record<string, string>)[key], `${field}/${reason}`).toBe('string');
      }
    }
    expect(fieldErrorKey('org_number', 'CHECKSUM')).toBe('orgNumberChecksum');
    expect(fieldErrorKey('needed_by', 'RANGE')).toBe('neededByRange');
    expect(fieldErrorKey('email', 'FORMAT')).toBe('email');
    expect(fieldErrorKey('name', 'REQUIRED')).toBe('required');
  });
});

describe('idempotency', () => {
  it('a key the API accepts: 16 to 64 of [A-Za-z0-9_-], different every time', () => {
    const keys = new Set(Array.from({ length: 50 }, () => newIdempotencyKey()));
    expect(keys.size).toBe(50);
    for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it('the fingerprint ignores line order and changes with any content', () => {
    const a = { variant_id: 'a', quantity: 1 };
    const b = { variant_id: 'b', quantity: 2 };
    const contact = contactBody(filled, settings);
    const base = bodyFingerprint({ lines: [a, b], contact, locale: 'sv' });
    expect(bodyFingerprint({ lines: [b, a], contact, locale: 'sv' })).toBe(base);
    expect(bodyFingerprint({ lines: [a, { ...b, quantity: 3 }], contact, locale: 'sv' })).not.toBe(base);
    expect(bodyFingerprint({ lines: [a], contact, locale: 'sv' })).not.toBe(base);
    expect(bodyFingerprint({ lines: [a, b], contact: { ...contact, name: 'Other' }, locale: 'sv' })).not.toBe(base);
    expect(bodyFingerprint({ lines: [a, b], contact, locale: 'en' })).not.toBe(base);
    expect(bodyFingerprint({ lines: [a, b], contact, locale: 'sv', market_key: 'se' })).not.toBe(base);
  });
});

describe('cleanQuoteNumber', () => {
  it('accepts only the format the API issues', () => {
    expect(cleanQuoteNumber('OF-2026-0001')).toBe('OF-2026-0001');
    expect(cleanQuoteNumber('ABCDEF-2027-12345')).toBe('ABCDEF-2027-12345');
    for (const bad of ['', 'of-2026-0001', 'OF-2026-1', '<script>', 'OF-2026-0001<b>', null, undefined, 5, ['OF-2026-0001']]) {
      expect(cleanQuoteNumber(bad)).toBeNull();
    }
  });
});
