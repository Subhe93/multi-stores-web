import { describe, expect, it } from 'vitest';
import {
  SEARCH_META_MAX_NEAR_IDS,
  nearIdSet,
  relatedDividerAt,
  relatedStart,
  searchMetaView,
  toSearchMeta,
  withNextPageNear,
} from './searchMeta';

// Smart search stage 2: the "related products" keys of `search_meta`
// (`semantic`, `near_only`, `near_ids`), shaped by the API contract.

describe('toSearchMeta: related keys', () => {
  it('an answer without them is read exactly as before (no new key)', () => {
    expect(toSearchMeta({ mode: 'exact' })).toEqual({ mode: 'exact' });
    expect(Object.keys(toSearchMeta({ mode: 'exact' })!)).toEqual(['mode']);
    expect(Object.keys(toSearchMeta({ mode: 'corrected', corrected: 'mugg' })!)).toEqual(['mode', 'corrected']);
    expect(Object.keys(toSearchMeta({ mode: 'relaxed', suggestions: ['mugg'] })!)).toEqual(['mode', 'suggestions']);
  });

  it('keeps the three keys of the contract', () => {
    expect(toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['a', 'b'] })).toEqual({ mode: 'exact', semantic: true, near_ids: ['a', 'b'] });
    expect(toSearchMeta({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['a'] })).toEqual({
      mode: 'relaxed',
      semantic: true,
      near_only: true,
      near_ids: ['a'],
    });
    // A page of matching products only.
    expect(toSearchMeta({ mode: 'relaxed', suggestions: ['mugg'], semantic: true })).toEqual({ mode: 'relaxed', suggestions: ['mugg'], semantic: true });
  });

  it('semantic must be exactly true; the other two need it', () => {
    for (const semantic of [false, null, 1, 'true', undefined]) {
      expect(toSearchMeta({ mode: 'exact', semantic, near_only: true, near_ids: ['a'] })).toEqual({ mode: 'exact' });
    }
    expect(toSearchMeta({ mode: 'relaxed', semantic: true, near_only: 'yes' })).toEqual({ mode: 'relaxed', semantic: true });
    expect(toSearchMeta({ mode: 'relaxed', semantic: true, near_only: false })).toEqual({ mode: 'relaxed', semantic: true });
  });

  it('malformed ids are dropped one by one, never the block', () => {
    const long = 'x'.repeat(101);
    expect(toSearchMeta({ mode: 'exact', semantic: true, near_ids: ['a', '', 7, null, long, 'a', 'b'] })).toEqual({
      mode: 'exact',
      semantic: true,
      near_ids: ['a', 'b'],
    });
    expect(toSearchMeta({ mode: 'exact', semantic: true, near_ids: 'a' })).toEqual({ mode: 'exact', semantic: true });
    expect(toSearchMeta({ mode: 'exact', semantic: true, near_ids: [] })).toEqual({ mode: 'exact', semantic: true });
    expect(toSearchMeta({ mode: 'exact', semantic: true, near_ids: [null] })).toEqual({ mode: 'exact', semantic: true });
  });

  it('keeps at most 100 ids', () => {
    const ids = Array.from({ length: 150 }, (_, i) => `id-${i}`);
    const meta = toSearchMeta({ mode: 'exact', semantic: true, near_ids: ids })!;
    expect(meta.near_ids).toHaveLength(SEARCH_META_MAX_NEAR_IDS);
    expect(meta.near_ids![99]).toBe('id-99');
  });

  it('a block with an unknown mode is still dropped whole', () => {
    expect(toSearchMeta({ mode: 'semantic', semantic: true, near_ids: ['a'] })).toBeUndefined();
  });
});

describe('related helpers', () => {
  const meta = { mode: 'exact' as const, semantic: true as const, near_ids: ['c', 'd'] };

  it('nearIdSet: null without related ids', () => {
    expect(nearIdSet(undefined)).toBeNull();
    expect(nearIdSet({ mode: 'exact' })).toBeNull();
    expect(nearIdSet({ mode: 'exact', semantic: true })).toBeNull();
    expect([...nearIdSet(meta)!]).toEqual(['c', 'd']);
  });

  it('relatedStart: the first related product of the list', () => {
    expect(relatedStart(meta, ['a', 'b', 'c', 'd'])).toBe(2);
    expect(relatedStart(meta, ['a', 'b'])).toBe(-1);
    expect(relatedStart({ mode: 'exact' }, ['a', 'c'])).toBe(-1);
    expect(relatedStart(undefined, ['c'])).toBe(-1);
  });

  it('relatedDividerAt: no divider on top of a list of related products only', () => {
    expect(relatedDividerAt(meta, ['a', 'c', 'd'])).toBe(1);
    // A later page that starts with related products still gets its label.
    expect(relatedDividerAt(meta, ['c', 'd'])).toBe(0);
    expect(relatedDividerAt({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['c', 'd'] }, ['c', 'd'])).toBe(-1);
  });

  it('withNextPageNear: joins the ids of an appended page, else the same object', () => {
    const exact = { mode: 'exact' as const };
    expect(withNextPageNear(exact, { mode: 'exact' })).toBe(exact);
    expect(withNextPageNear(exact, undefined)).toBe(exact);
    expect(withNextPageNear(undefined, undefined)).toBeUndefined();
    expect(withNextPageNear(meta, { mode: 'exact', semantic: true })).toBe(meta);
    expect(withNextPageNear(meta, { mode: 'exact', semantic: true, near_ids: ['d', 'e'] })).toEqual({ mode: 'exact', semantic: true, near_ids: ['c', 'd', 'e'] });
    // Page 1 was answered before the related products were ready.
    expect(withNextPageNear({ mode: 'corrected', corrected: 'mugg' }, { mode: 'corrected', corrected: 'mugg', semantic: true, near_ids: ['e'] })).toEqual({
      mode: 'corrected',
      corrected: 'mugg',
      semantic: true,
      near_ids: ['e'],
    });
  });
});

describe('searchMetaView: related products only', () => {
  it('says so instead of "the closest matches"', () => {
    expect(searchMetaView({ mode: 'relaxed', semantic: true, near_only: true, near_ids: ['a'] })).toEqual({ nearOnly: true });
  });
  it('nothing to say when the listing is empty', () => {
    expect(searchMetaView({ mode: 'relaxed', semantic: true, near_only: true }, { empty: true })).toBeNull();
  });
  it('related products after matching ones change no sentence', () => {
    expect(searchMetaView({ mode: 'exact', semantic: true, near_ids: ['a'] })).toBeNull();
    expect(searchMetaView({ mode: 'relaxed', suggestions: ['mugg'], semantic: true, near_ids: ['a'] })).toEqual({ relaxed: true, suggestions: ['mugg'] });
    expect(searchMetaView({ mode: 'corrected', corrected: 'mugg', semantic: true })).toEqual({ corrected: 'mugg' });
  });
});
