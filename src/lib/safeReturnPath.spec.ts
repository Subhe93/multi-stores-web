import { describe, expect, it } from 'vitest';
import { safeStoreReturnPath, withReturnPath } from './safeReturnPath';

const UUID = '6f0c2b1e-1d2a-4c3b-9a8f-0123456789ab';

describe('safeStoreReturnPath (M183 B1)', () => {
  it.each([
    [`/reviews/write?product=${UUID}`, `/reviews/write?product=${UUID}`],
    ['/account/orders/x', '/account/orders/x'],
    ['/', '/'],
    ['/products/mugg?variant=a&b=c', '/products/mugg?variant=a&b=c'],
  ])('accepts %s', (raw, expected) => {
    expect(safeStoreReturnPath(raw)).toBe(expected);
  });

  it('drops the hash (a review-link token never rides along)', () => {
    expect(safeStoreReturnPath('/reviews/write#token=abc')).toBe('/reviews/write');
    expect(safeStoreReturnPath('/reviews/write?product=1#x')).toBe('/reviews/write?product=1');
  });

  it.each([
    '//evil.com',
    '//evil.com/path',
    '/\\evil.com',
    '\\\\evil',
    '\\evil',
    'https://evil.com',
    'http://evil.com/x',
    'javascript:alert(1)',
    'evil.com',
    '',
    '/x?u=https://evil.com',
    '/auth/login',
    '/auth',
    '/auth/register?next=/x',
    '/a/../auth/login',
    '/store/other/x',
    '/store',
    '/a/../store/other',
    '/reviews\nwrite',
    '/reviews\twrite',
    '/reviews write',
    '/reviews\u0000write',
    '/reviews\u007fwrite',
    '/reviews write',
    `/${'a'.repeat(512)}`,
    '/.//evil.com',
    '/a/..//evil.com',
    '/%2e//evil.com',
  ])('refuses %j', (raw) => {
    expect(safeStoreReturnPath(raw)).toBeNull();
  });

  it('keeps an encoded backslash on the same origin', () => {
    const out = safeStoreReturnPath('/%5C%5Cevil');
    expect(out).toBe('/%5C%5Cevil');
    expect(new URL(out as string, 'https://shop.example').origin).toBe('https://shop.example');
  });

  it.each([null, undefined, 42, {}, ['/account'], true])('refuses non-strings (%j)', (raw) => {
    expect(safeStoreReturnPath(raw)).toBeNull();
  });

  it('accepts exactly 512 characters', () => {
    const raw = `/${'a'.repeat(511)}`;
    expect(safeStoreReturnPath(raw)).toBe(raw);
  });
});

describe('withReturnPath', () => {
  it('encodes the return path as one parameter', () => {
    expect(withReturnPath('/auth/login', `/reviews/write?product=${UUID}`)).toBe(
      `/auth/login?next=%2Freviews%2Fwrite%3Fproduct%3D${UUID}`,
    );
  });
});
