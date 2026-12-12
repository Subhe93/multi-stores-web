import { describe, expect, it } from 'vitest';
import { normalizeBlogSearch, withoutPage, BLOG_SEARCH_MAX_CHARS } from './query';

describe('normalizeBlogSearch', () => {
  it('trims, collapses whitespace and NFC-normalises', () => {
    expect(normalizeBlogSearch('  red   mug ')).toBe('red mug');
    expect(normalizeBlogSearch('Café')).toBe('Café');
  });
  it('empty, missing and repeated values', () => {
    expect(normalizeBlogSearch('   ')).toBe('');
    expect(normalizeBlogSearch(undefined)).toBe('');
    expect(normalizeBlogSearch(['a', 'b'])).toBe('a');
  });
  it('cuts at 100 characters (code points)', () => {
    expect(normalizeBlogSearch('x'.repeat(150))).toHaveLength(BLOG_SEARCH_MAX_CHARS);
    expect(Array.from(normalizeBlogSearch('😀'.repeat(120)))).toHaveLength(100);
  });
  it('keeps % and _ literally (the API escapes them)', () => {
    expect(normalizeBlogSearch('50%_off')).toBe('50%_off');
  });
  it('withoutPage drops only page', () => {
    expect(withoutPage({ page: '2', s: 'x', lang: 'ar' })).toEqual({ s: 'x', lang: 'ar' });
  });
});
