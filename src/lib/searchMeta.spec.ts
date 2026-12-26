import { describe, expect, it } from 'vitest';
import { searchMetaLabels, searchMetaView, splitQuerySlot, toSearchMeta } from './searchMeta';

// Smart search: the `search_meta` block of a paged product list answer.

describe('toSearchMeta', () => {
  it('absent or not a block: undefined', () => {
    for (const bad of [undefined, null, '', 'exact', 3, true, [], [{ mode: 'exact' }], {}, { mode: 'fuzzy' }, { mode: null }]) {
      expect(toSearchMeta(bad)).toBeUndefined();
    }
  });

  it('exact carries nothing else', () => {
    expect(toSearchMeta({ mode: 'exact' })).toEqual({ mode: 'exact' });
    expect(toSearchMeta({ mode: 'exact', corrected: 'x', suggestions: ['y'] })).toEqual({ mode: 'exact' });
  });

  it('corrected needs its text', () => {
    expect(toSearchMeta({ mode: 'corrected', corrected: ' troja ' })).toEqual({ mode: 'corrected', corrected: 'troja' });
    expect(toSearchMeta({ mode: 'corrected' })).toBeUndefined();
    expect(toSearchMeta({ mode: 'corrected', corrected: '  ' })).toBeUndefined();
    expect(toSearchMeta({ mode: 'corrected', corrected: 7 })).toBeUndefined();
    expect(toSearchMeta({ mode: 'corrected', corrected: 'x'.repeat(121) })).toBeUndefined();
    // Suggestions belong to `relaxed` only.
    expect(toSearchMeta({ mode: 'corrected', corrected: 'mugg', suggestions: ['a'] })).toEqual({ mode: 'corrected', corrected: 'mugg' });
  });

  it('relaxed keeps clean suggestions, at most three, and no empty key', () => {
    expect(toSearchMeta({ mode: 'relaxed' })).toEqual({ mode: 'relaxed' });
    expect(toSearchMeta({ mode: 'relaxed', suggestions: [] })).toEqual({ mode: 'relaxed' });
    expect(toSearchMeta({ mode: 'relaxed', suggestions: 'mugg' })).toEqual({ mode: 'relaxed' });
    expect(toSearchMeta({ mode: 'relaxed', suggestions: [null, 4, '', ' '] })).toEqual({ mode: 'relaxed' });
    expect(toSearchMeta({ mode: 'relaxed', suggestions: ['svart mugg'], corrected: 'x' })).toEqual({
      mode: 'relaxed',
      suggestions: ['svart mugg'],
    });
    expect(toSearchMeta({ mode: 'relaxed', suggestions: ['a', 'a', 5, 'b', 'c', 'd'] })).toEqual({
      mode: 'relaxed',
      suggestions: ['a', 'b', 'c'],
    });
  });
});

describe('searchMetaView', () => {
  it('nothing to say: null', () => {
    expect(searchMetaView(undefined)).toBeNull();
    expect(searchMetaView(null)).toBeNull();
    expect(searchMetaView({ mode: 'exact' })).toBeNull();
    expect(searchMetaView({ mode: 'corrected' })).toBeNull();
    // An empty listing has no "closest results" to announce.
    expect(searchMetaView({ mode: 'relaxed' }, { empty: true })).toBeNull();
  });

  it('corrected shows the query, with or without products', () => {
    expect(searchMetaView({ mode: 'corrected', corrected: 'troja' })).toEqual({ corrected: 'troja' });
    expect(searchMetaView({ mode: 'corrected', corrected: 'troja' }, { empty: true })).toEqual({ corrected: 'troja' });
  });

  it('relaxed: the closest-results sentence and the suggestions', () => {
    expect(searchMetaView({ mode: 'relaxed' })).toEqual({ relaxed: true });
    expect(searchMetaView({ mode: 'relaxed', suggestions: ['mugg'] })).toEqual({ relaxed: true, suggestions: ['mugg'] });
    expect(searchMetaView({ mode: 'relaxed', suggestions: ['mugg'] }, { empty: true })).toEqual({ suggestions: ['mugg'] });
  });
});

describe('labels', () => {
  it('reads the three texts raw, under an optional namespace prefix', () => {
    const asked: string[] = [];
    const t = { raw: (k: string) => (asked.push(k), k === 'listing.searchRelaxed' ? { not: 'text' } : `<${k}>`) };
    expect(searchMetaLabels(t, 'listing.')).toEqual({
      corrected: '<listing.searchCorrected>',
      relaxed: '',
      didYouMean: '<listing.searchDidYouMean>',
    });
    expect(asked).toEqual(['listing.searchCorrected', 'listing.searchRelaxed', 'listing.searchDidYouMean']);
    expect(searchMetaLabels({ raw: (k) => k }).corrected).toBe('searchCorrected');
  });

  it('splitQuerySlot', () => {
    expect(splitQuerySlot('Showing results for {query}')).toEqual(['Showing results for ', '']);
    expect(splitQuerySlot('{query} için sonuçlar')).toEqual(['', ' için sonuçlar']);
    expect(splitQuerySlot('Did you mean')).toEqual(['Did you mean ', '']);
    expect(splitQuerySlot('')).toEqual(['', '']);
  });
});
