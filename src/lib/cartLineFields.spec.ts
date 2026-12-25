import { describe, expect, it } from 'vitest';
import {
  buildCartFieldsBody,
  cartFieldsKey,
  completionApiErrors,
  completionDisplay,
  completionErrors,
  lineCompletion,
  mergeLineValues,
  readCartFieldsAnswer,
  unlabelledLineDisplay,
  type CartFieldsEntry,
} from './cartLineFields';

// QShot hand-off: which fields the cart asks for on an incomplete line, the
// client check and the display lines.

const F_LOGO = 'f-logo';
const F_NAME = 'f-name';
const F_TITLE = 'f-title';
const F_PHOTO = 'f-photo';
const F_NOTE = 'f-note';

const field = (id: string, name: string, type: string, required: boolean, sort: number, extra = {}) => ({
  id,
  name,
  type,
  is_required: required,
  sort_order: sort,
  translations: [
    { locale: 'en', label: `${name} (en)` },
    { locale: 'ar', label: `${name} (ar)` },
  ],
  ...extra,
});

function entry(over: Partial<CartFieldsEntry> = {}): CartFieldsEntry {
  return {
    productId: 'p1',
    customProductId: null,
    slug: 'nfc-card',
    customFields: [
      field(F_LOGO, 'logo', 'FILE', true, 0),
      field(F_NAME, 'name', 'TEXT', true, 1, { validation_rules: { max_length: 5 } }),
      field(F_TITLE, 'title', 'TEXT', false, 2),
      field(F_PHOTO, 'photo', 'IMAGE', false, 3),
      field(F_NOTE, 'note', 'TEXTAREA', false, 4),
    ],
    fieldValues: [],
    personalizationEnabled: false,
    ...over,
  };
}

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}(${Object.values(params).join(',')})` : key;

describe('cart-fields request / answer', () => {
  it('one entry per distinct product; custom products by their id', () => {
    const body = buildCartFieldsBody(
      [
        { productId: 'p1' },
        { productId: 'p1' },
        { productId: 'cp1', customProductId: 'cp1' },
      ],
      'ar',
    );
    expect(body).toEqual({
      locale: 'ar',
      lines: [{ product_id: 'p1' }, { custom_product_id: 'cp1' }],
      keys: ['p:p1', 'c:cp1'],
    });
    expect(cartFieldsKey({ productId: 'cp1', customProductId: 'cp1' })).toBe('c:cp1');
  });

  it('caps the request at 20 products', () => {
    const lines = Array.from({ length: 25 }, (_, i) => ({ productId: `p${i}` }));
    expect(buildCartFieldsBody(lines).lines).toHaveLength(20);
  });

  it('reads the answer leniently (null for anything out of shape)', () => {
    const answer = readCartFieldsAnswer(
      {
        items: [
          {
            product_id: 'p1',
            custom_product_id: null,
            slug: 'nfc-card',
            custom_fields: [{ id: F_LOGO, type: 'FILE' }, { nope: 1 }],
            field_values: [{ custom_field_id: F_NAME, value: 'ACME' }, 'x'],
            personalization_enabled: true,
          },
          null,
          { custom_fields: 'x' },
        ],
      },
      ['p:p1', 'p:p2', 'p:p3', 'p:p4'],
    );
    expect(answer['p:p1']).toEqual({
      productId: 'p1',
      customProductId: null,
      slug: 'nfc-card',
      customFields: [{ id: F_LOGO, type: 'FILE' }],
      fieldValues: [{ custom_field_id: F_NAME, value: 'ACME' }],
      personalizationEnabled: true,
    });
    expect(answer['p:p2']).toBeNull();
    expect(answer['p:p3']).toBeNull();
    expect(answer['p:p4']).toBeNull();
  });
});

describe('lineCompletion', () => {
  it('asks for empty required fields and empty optional uploads, never for filled ones', () => {
    const c = lineCompletion(entry(), { productId: 'p1', customFields: { [F_NAME]: 'ACME' }, missingFieldIds: [F_LOGO] }, 'en', 'en');
    expect(c.fields.map((f) => f.id)).toEqual([F_LOGO, F_PHOTO]);
    expect(c.fields[0]).toMatchObject({ label: 'logo (en)', required: true, type: 'FILE' });
    expect(c.allFields).toHaveLength(5);
    expect(c.needsProductPage).toBe(false);
  });

  it('a hand-off line without files (no values at all) asks for both required fields', () => {
    const c = lineCompletion(entry(), { productId: 'p1', missingFieldIds: [F_LOGO, F_NAME] }, 'ar', 'en');
    expect(c.fields.map((f) => f.id)).toEqual([F_LOGO, F_NAME, F_PHOTO]);
    expect(c.fields[0]!.label).toBe('logo (ar)');
  });

  it('creator-filled fields (custom products) are hidden and never missing', () => {
    const c = lineCompletion(
      entry({ fieldValues: [{ custom_field_id: F_NAME, value: 'ACME' }] }),
      { productId: 'cp1', customProductId: 'cp1', missingFieldIds: [F_LOGO] },
      'en',
      'en',
    );
    expect(c.fields.map((f) => f.id)).toEqual([F_LOGO, F_PHOTO]);
  });

  it('a missing field the cart cannot render sends the buyer to the product page', () => {
    const e = entry({
      customFields: [...entry().customFields, field('f-rep', 'items', 'REPEATER', true, 5)],
      personalizationEnabled: true,
    });
    const c = lineCompletion(e, { productId: 'p1', customFields: { [F_NAME]: 'ACME' }, missingFieldIds: ['f-rep'] }, 'en', 'en');
    expect(c.needsProductPage).toBe(true);
    expect(c.fields.map((f) => f.id)).not.toContain('f-rep');
  });
});

describe('mergeLineValues', () => {
  it('lays the input over the line values; empty input removes a value', () => {
    expect(mergeLineValues({ a: 'x', b: 'y' }, { b: '', c: 'z', d: [] })).toEqual({ a: 'x', c: 'z' });
    expect(mergeLineValues(undefined, { c: 'z' })).toEqual({ c: 'z' });
  });
});

describe('completionErrors / completionApiErrors', () => {
  it('missing required file and too long name are reported per field', () => {
    const errors = completionErrors(entry(), { [F_NAME]: 'TOOLONG' }, 'en', 'en', t);
    expect(errors[F_LOGO]).toBe('errors.CUSTOM_FIELD_REQUIRED(logo (en))');
    expect(errors[F_NAME]).toContain('errors.CUSTOM_FIELD_TOO_LONG');
  });

  it('a complete line passes', () => {
    const ok = completionErrors(entry(), { [F_NAME]: 'ACME', [F_LOGO]: '/uploads/customer-previews/u1.webp' }, 'en', 'en', t);
    expect(ok).toEqual({});
  });

  it('maps a coded quote error and an app PERSONALIZATION_INVALID to fields', () => {
    const has = () => true;
    expect(
      completionApiErrors({ code: 'CUSTOM_FIELD_INVALID_FILE', field_id: F_LOGO, field_name: 'logo' }, entry(), 'en', 'en', t, has),
    ).toEqual({ [F_LOGO]: 'errors.CUSTOM_FIELD_INVALID_FILE(logo (en))' });
    expect(
      completionApiErrors(
        { code: 'PERSONALIZATION_INVALID', errors: [{ code: 'CUSTOM_FIELD_REQUIRED', field_id: F_NAME, field_name: 'name' }] },
        entry(),
        'en',
        'en',
        t,
        has,
      ),
    ).toEqual({ [F_NAME]: 'errors.CUSTOM_FIELD_REQUIRED(name (en))' });
    expect(completionApiErrors(new Error('network'), entry(), 'en', 'en', t, has)).toBeNull();
  });
});

describe('completionDisplay', () => {
  it('label lines for the product fields only (a stale key never shows as an id)', () => {
    const c = lineCompletion(entry(), { productId: 'p1' }, 'en', 'en');
    expect(completionDisplay({ [F_NAME]: 'ACME', stale: 'x' }, c.allFields)).toEqual([
      { id: F_NAME, label: 'name (en)', value: 'ACME', display: null },
    ]);
  });
});

describe('unlabelledLineDisplay (hand-off line without labels)', () => {
  it('labels the values in field order, in the page locale, and skips unknown ids', () => {
    const lines = unlabelledLineDisplay(entry(), { [F_TITLE]: 'CEO', 'gone-field': 'x', [F_NAME]: 'Sara | Omar' }, 'ar', 'en');
    expect(lines.map((l) => [l.id, l.label, l.value])).toEqual([
      [F_NAME, 'name (ar)', 'Sara | Omar'],
      [F_TITLE, 'title (ar)', 'CEO'],
    ]);
  });

  it('no known field gives no lines (the cart keeps the bare values)', () => {
    expect(unlabelledLineDisplay(entry(), { 'gone-field': 'x' }, 'en', 'en')).toEqual([]);
  });
});
