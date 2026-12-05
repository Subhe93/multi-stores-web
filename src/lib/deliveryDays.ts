// Web copy of the API's shipping/delivery-days.ts; keep the rule identical.
// The customer sees ONE delivery figure: the method's transit days plus the
// store's handling days (M178). Structured data keeps the two apart
// (handlingTime / transitTime in productJsonLd.ts) and never uses this.

export interface DayRange {
  min: number;
  max: number;
}

function validRange(value: unknown): value is DayRange {
  if (!value || typeof value !== 'object') return false;
  const { min, max } = value as { min?: unknown; max?: unknown };
  return (
    typeof min === 'number' &&
    typeof max === 'number' &&
    Number.isInteger(min) &&
    Number.isInteger(max) &&
    min >= 0 &&
    min <= max
  );
}

/** Customer-visible total: transit + handling (min+min, max+max).
 *  Returns `transit` itself (same reference) when handling is absent or not a
 *  valid range (integers, 0 <= min <= max); null when transit is null/undefined. */
export function totalDeliveryDays(
  transit: DayRange | null | undefined,
  handling: DayRange | null | undefined,
): DayRange | null {
  if (!transit) return null;
  if (!validRange(handling)) return transit;
  return { min: transit.min + handling.min, max: transit.max + handling.max };
}

/** Reads the `handling_days` block of the store payload; null unless it is a valid range. */
export function normalizeHandlingDays(raw: unknown): DayRange | null {
  return validRange(raw) ? { min: raw.min, max: raw.max } : null;
}
