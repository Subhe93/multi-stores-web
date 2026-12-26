import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addRecentSearch, clearRecentSearches, readRecentSearches, RECENT_MAX, removeRecentSearch } from './recent';

// Recent searches of the search panel: per store, newest first, at most
// six, kept in the browser only.

beforeEach(() => window.localStorage.clear());

describe('recent searches', () => {
  it('newest first, per store', () => {
    addRecentSearch('a', 'mugg');
    addRecentSearch('a', 'penna');
    addRecentSearch('b', 'väska');
    expect(readRecentSearches('a')).toEqual(['penna', 'mugg']);
    expect(readRecentSearches('b')).toEqual(['väska']);
    expect(readRecentSearches('c')).toEqual([]);
  });

  it('a repeated search moves to the front (case-insensitive), spaces are tidied', () => {
    addRecentSearch('a', 'mugg');
    addRecentSearch('a', 'penna');
    expect(addRecentSearch('a', '  MUGG ')).toEqual(['MUGG', 'penna']);
    expect(addRecentSearch('a', 'röd   tröja')).toEqual(['röd tröja', 'MUGG', 'penna']);
  });

  it(`keeps at most ${RECENT_MAX}`, () => {
    for (let i = 1; i <= 9; i += 1) addRecentSearch('a', `ord ${i}`);
    expect(readRecentSearches('a')).toEqual(['ord 9', 'ord 8', 'ord 7', 'ord 6', 'ord 5', 'ord 4']);
  });

  it('empty and oversized texts are not stored', () => {
    expect(addRecentSearch('a', '   ')).toEqual([]);
    expect(addRecentSearch('a', 'x'.repeat(101))).toEqual([]);
    expect(window.localStorage.length).toBe(0);
  });

  it('one entry can be removed, or all of them', () => {
    addRecentSearch('a', 'mugg');
    addRecentSearch('a', 'penna');
    expect(removeRecentSearch('a', 'MUGG')).toEqual(['penna']);
    expect(clearRecentSearches('a')).toEqual([]);
    expect(window.localStorage.getItem('ms.search.recent.a')).toBeNull();
  });

  it('survives a corrupt or foreign value', () => {
    window.localStorage.setItem('ms.search.recent.a', '{not json');
    expect(readRecentSearches('a')).toEqual([]);
    window.localStorage.setItem('ms.search.recent.a', JSON.stringify(['ok', 5, null, 'ok', { a: 1 }, '  ']));
    expect(readRecentSearches('a')).toEqual(['ok']);
    window.localStorage.setItem('ms.search.recent.a', JSON.stringify({ a: 1 }));
    expect(readRecentSearches('a')).toEqual([]);
  });

  it('survives a blocked storage', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(addRecentSearch('a', 'mugg')).toEqual(['mugg']);
    expect(readRecentSearches('a')).toEqual([]);
    set.mockRestore();
    get.mockRestore();
  });
});
