import { describe, expect, it } from 'vitest';
import { normalizeHandlingDays, totalDeliveryDays, type DayRange } from './deliveryDays';

// Same cases as the API's delivery-days.spec (totalDeliveryDays).
describe('totalDeliveryDays', () => {
  const transit: DayRange = { min: 2, max: 4 };

  it('no handling: the transit range itself (same reference)', () => {
    expect(totalDeliveryDays(transit, null)).toBe(transit);
    expect(totalDeliveryDays(transit, undefined)).toBe(transit);
  });

  it('adds min to min and max to max', () => {
    expect(totalDeliveryDays(transit, { min: 1, max: 3 })).toEqual({ min: 3, max: 7 });
    expect(totalDeliveryDays(transit, { min: 2, max: 2 })).toEqual({ min: 4, max: 6 });
    expect(totalDeliveryDays({ min: 3, max: 3 }, { min: 0, max: 0 })).toEqual({ min: 3, max: 3 });
  });

  it('no transit: null, whatever the handling', () => {
    expect(totalDeliveryDays(null, { min: 1, max: 3 })).toBeNull();
    expect(totalDeliveryDays(undefined, { min: 1, max: 3 })).toBeNull();
  });

  it('handling that is not a valid range is ignored (the transit reference)', () => {
    for (const handling of [
      { min: 3, max: 1 },
      { min: -1, max: 2 },
      { min: 1.5, max: 2 },
      { min: '1', max: 2 },
      { min: NaN, max: 2 },
      NaN,
    ]) {
      expect(totalDeliveryDays(transit, handling as unknown as DayRange)).toBe(transit);
    }
  });

  it('never mutates its arguments', () => {
    const handling = { min: 1, max: 3 };
    totalDeliveryDays(transit, handling);
    expect(transit).toEqual({ min: 2, max: 4 });
    expect(handling).toEqual({ min: 1, max: 3 });
  });
});

describe('normalizeHandlingDays', () => {
  it('a valid range is kept (only min and max)', () => {
    expect(normalizeHandlingDays({ min: 1, max: 3 })).toEqual({ min: 1, max: 3 });
    expect(normalizeHandlingDays({ min: 0, max: 0 })).toEqual({ min: 0, max: 0 });
    expect(normalizeHandlingDays({ min: 1, max: 2, extra: 'x' })).toEqual({ min: 1, max: 2 });
  });

  it('anything else is null', () => {
    for (const raw of [
      null,
      undefined,
      '',
      '1-3',
      3,
      [],
      {},
      { min: 1 },
      { min: '1', max: '3' },
      { min: 3, max: 1 },
      { min: -1, max: 2 },
      { min: 1.5, max: 2 },
      { min: NaN, max: 2 },
    ]) {
      expect(normalizeHandlingDays(raw)).toBeNull();
    }
  });
});
