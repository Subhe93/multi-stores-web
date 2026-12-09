import { describe, expect, it } from 'vitest';
import { cleanGoCode, looksLikeArticleCode } from './code';

describe('looksLikeArticleCode', () => {
  it('model and article codes', () => {
    for (const text of ['CA6502', 'ca6502', 'CA6502-01-3', 'CA6502.01.03', 'PO_6632_55', ' CA6502 ', 'R6502A', 'x123']) {
      expect(looksLikeArticleCode(text), text).toBe(true);
    }
  });

  it('ordinary search texts', () => {
    for (const text of ['t-shirt', 'polo', 'hoodie svart', 'CA 6502', 'roly', 'XL', '2XL', 'A12', '6502', '123456', '6502CA', 'softshell-jacka', 'storlek 44', 'CA65', '', '   ']) {
      expect(looksLikeArticleCode(text), text).toBe(false);
    }
  });

  it('length and characters', () => {
    expect(looksLikeArticleCode('A123')).toBe(true);
    expect(looksLikeArticleCode('A12')).toBe(false);
    expect(looksLikeArticleCode(`A${'1'.repeat(31)}`)).toBe(true);
    expect(looksLikeArticleCode(`A${'1'.repeat(32)}`)).toBe(false);
    for (const text of ['CA6502/01', 'CA6502?x=1', 'CA6502#a', 'CÅ6502', 'CA6502%20', '../CA6502', 'CA6502\n']) {
      expect(looksLikeArticleCode(text), JSON.stringify(text)).toBe(text === 'CA6502\n');
    }
    for (const value of [null, undefined, 6502, {}, ['CA6502']]) expect(looksLikeArticleCode(value)).toBe(false);
  });
});

describe('cleanGoCode', () => {
  it('trims and accepts 2 to 64 safe characters', () => {
    expect(cleanGoCode(' CA6502 ')).toBe('CA6502');
    expect(cleanGoCode('ab')).toBe('ab');
    expect(cleanGoCode('6502')).toBe('6502');
    expect(cleanGoCode('a'.repeat(64))).toBe('a'.repeat(64));
  });

  it('refuses everything else', () => {
    for (const value of ['a', '', 'a'.repeat(65), 'CA 6502', 'CA/6502', '..%2F', 'CA6502?x', 'ÅÄÖ12', null, undefined, 12, ['ab']]) {
      expect(cleanGoCode(value), String(value)).toBeNull();
    }
  });
});
