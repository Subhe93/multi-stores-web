import { describe, expect, it, vi } from 'vitest';

// The module reads store hooks at render time only; stub them so the pure
// helpers import without a provider.
vi.mock('@/hooks/useStoreApps', () => ({ useStoreApp: () => null }));
vi.mock('@/lib/supplierGo/useSupplierFacts', () => ({ useSupplierFacts: () => null }));

import type { SupplierFacts } from '@/lib/supplierGo/api';
import { collectFacts, rangeText } from './CatalogFacts.client';

const nbsp = (s: string | undefined) => s?.replace(/\s/g, ' ');

describe('CatalogFacts rangeText (X4)', () => {
  it('uses locale decimals, at most two of them, and the unit', () => {
    expect(rangeText({ min: 0.06, max: 0.12 }, 'sv', 'kg')).toBe('0,06–0,12 kg');
    expect(rangeText({ min: 0.06, max: 0.12 }, 'en', 'kg')).toBe('0.06–0.12 kg');
    expect(rangeText({ min: 0.1234, max: 0.1234 }, 'sv', 'kg')).toBe('0,12 kg');
    expect(rangeText({ min: 160, max: 160 }, 'sv')).toBe('160');
    expect(rangeText({ min: 5, max: 10 }, 'sv')).toBe('5–10');
  });

  it('an empty or missing unit leaves only the number', () => {
    expect(rangeText({ min: 1, max: 1 }, 'sv', '  ')).toBe('1');
    expect(rangeText({ min: 1, max: 1 }, 'sv', null)).toBe('1');
  });

  it('an unknown locale falls back to plain formatting', () => {
    expect(rangeText({ min: 0.5, max: 0.5 }, 'xx-invalid-@@')).toMatch(/^0[.,]5$/);
  });

  it('collectFacts appends the supplier weight unit when the answer carries one', () => {
    const supplier = {
      model_code: 'CA6502',
      weight: { min: 0.16, max: 0.18 },
      weight_unit: 'kg',
      pack_size: { min: 5, max: 5 },
      variants: [],
      versions: [],
    } satisfies SupplierFacts;
    const facts = collectFacts({ attributes: [] }, supplier, 'sv');
    expect(nbsp(facts.weight)).toBe('0,16–0,18 kg');
    expect(facts.packSize).toBe('5');
    expect(collectFacts({ attributes: [] }, supplier, 'sv', '{count} st per förpackning').packSize).toBe('5 st per förpackning');
    const noUnit = collectFacts({ attributes: [] }, { ...supplier, weight_unit: undefined }, 'sv');
    expect(noUnit.weight).toBe('0,16–0,18');
  });
});
