import { describe, expect, it } from 'vitest';
import type { CartItem } from '@/hooks/useCart';
import { hasIncompleteLines, mergeHandoffLines, patchGuestLineFields } from './guestCart';

// QShot hand-off: completing a line's personalization in the cart.

function line(over: Partial<CartItem>): CartItem {
  return { id: 'x', productId: 'p1', price: 10, quantity: 1, bundleOfferId: null, ...over };
}

const LOGO = '/uploads/customer-previews/u1.webp';

describe('patchGuestLineFields', () => {
  it('sets values, display and price and clears the incomplete flag', () => {
    const prev = [
      line({ id: 'a', customFields: { name: 'ACME' }, personalizationIncomplete: true, missingFieldIds: ['logo'] }),
    ];
    const next = patchGuestLineFields(prev, 'a', {
      customFields: { name: 'ACME', logo: LOGO },
      display: [{ id: 'logo', label: 'Logo', value: LOGO }],
      price: 12,
      currency: 'SEK',
      taxRateBp: 2500,
    });
    expect(next).toHaveLength(1);
    expect(next[0]).toEqual({
      id: 'a',
      productId: 'p1',
      price: 12,
      quantity: 1,
      bundleOfferId: null,
      currency: 'SEK',
      taxRateBp: 2500,
      customFields: { name: 'ACME', logo: LOGO },
      customFieldDisplay: [{ id: 'logo', label: 'Logo', value: LOGO }],
    });
  });

  it('keeps the flag while required fields are still missing', () => {
    const prev = [line({ id: 'a', personalizationIncomplete: true, missingFieldIds: ['logo', 'name'] })];
    const next = patchGuestLineFields(prev, 'a', { customFields: { name: 'ACME' }, missingFieldIds: ['logo'] });
    expect(next[0]).toMatchObject({ personalizationIncomplete: true, missingFieldIds: ['logo'] });
  });

  it('keeps the price when the patch has none; normalizes the stored values', () => {
    const prev = [line({ id: 'a', price: 9, personalizationIncomplete: true })];
    const next = patchGuestLineFields(prev, 'a', { customFields: { name: '  ACME  ', empty: '' } });
    expect(next[0]!.price).toBe(9);
    expect(next[0]!.customFields).toEqual({ name: 'ACME' });
  });

  it('merges into an identical complete line (quantities add up, its id stays)', () => {
    const prev = [
      line({ id: 'done', quantity: 2, customFields: { logo: LOGO } }),
      line({ id: 'new', quantity: 3, personalizationIncomplete: true, missingFieldIds: ['logo'] }),
    ];
    const next = patchGuestLineFields(prev, 'new', { customFields: { logo: LOGO } });
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ id: 'done', quantity: 5 });
  });

  it('never merges into another incomplete line, nor a different variant', () => {
    const prev = [
      line({ id: 'v2', variantId: 'v2', customFields: { logo: LOGO } }),
      line({ id: 'a', personalizationIncomplete: true }),
    ];
    const next = patchGuestLineFields(prev, 'a', { customFields: { logo: LOGO } });
    expect(next.map((i) => i.id)).toEqual(['v2', 'a']);
  });

  it('an unknown line id returns the cart itself', () => {
    const prev = [line({ id: 'a' })];
    expect(patchGuestLineFields(prev, 'zzz', { customFields: {} })).toBe(prev);
  });
});

describe('hasIncompleteLines', () => {
  it('true only for a flagged line', () => {
    expect(hasIncompleteLines([line({}), line({ personalizationIncomplete: true })])).toBe(true);
    expect(hasIncompleteLines([line({}), line({ personalizationInvalid: true })])).toBe(false);
    expect(hasIncompleteLines([])).toBe(false);
  });
});

describe('mergeHandoffLines with an incomplete incoming line', () => {
  it('the incoming flag is carried onto the existing identical line', () => {
    const next = mergeHandoffLines(
      [line({ id: 'old', quantity: 1 })],
      [line({ id: 'in', quantity: 2, price: 7, personalizationIncomplete: true, missingFieldIds: ['logo'] })],
    );
    expect(next).toEqual([
      line({ id: 'old', quantity: 2, price: 7, personalizationIncomplete: true, missingFieldIds: ['logo'] }),
    ]);
  });

  it('a complete incoming line leaves the shape unchanged', () => {
    const next = mergeHandoffLines([line({ id: 'old' })], [line({ id: 'in', quantity: 4, price: 8 })]);
    expect(next).toEqual([line({ id: 'old', quantity: 4, price: 8 })]);
  });
});
