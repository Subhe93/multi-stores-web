import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ar from '@/i18n/messages/ar.json';
import de from '@/i18n/messages/de.json';
import en from '@/i18n/messages/en.json';
import fr from '@/i18n/messages/fr.json';
import ku from '@/i18n/messages/ku.json';
import sv from '@/i18n/messages/sv.json';
import tr from '@/i18n/messages/tr.json';
import { DEFAULT_CHECKOUT_SETTINGS } from '../checkoutSettings';
import { isZeroValueCoupon } from '../couponPreview';
import { STORE_APP_KEYS } from '../storeApps';
import { isNoAffiliateError } from './api';
import { buyerDiscount, formatAffiliateDay, formatAffiliateMoney, formatRatePercent, pageCount } from './format';
import { affiliateClientMessages } from './messages';
import { affiliateShareLink } from './shareLink';

// Affiliate tab (plans/affiliate T11/T12): share link, client payload
// stripping, display helpers, the seven locale files and the wiring of the
// account layout / store layouts (checked on their source).

type Tree = { [key: string]: string | Tree };
const FILES: Record<string, Tree> = { en, ar, de, fr, ku, sv, tr } as unknown as Record<string, Tree>;

function paths(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : paths(value, `${prefix}${key}.`),
  );
}
function at(tree: Tree, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], tree);
}
function args(message: string): string[] {
  return [...new Set([...message.matchAll(/\{\s*([a-zA-Z_]+)\s*[,}]/g)].map((m) => m[1]!))].sort();
}

const ON = { coupon_param: ['coupon', 'coupon1'], coupon_autoapply: true };

describe('affiliateShareLink', () => {
  it('origin + store root + first coupon_param key', () => {
    expect(affiliateShareLink({ origin: 'https://shop.example', rootPath: '/', code: 'ANNA', settings: ON })).toBe(
      'https://shop.example/?coupon=ANNA',
    );
  });

  it('keeps a locale / market prefix without the trailing slash', () => {
    expect(affiliateShareLink({ origin: 'https://shop.example/', rootPath: '/sv/', code: 'ANNA', settings: ON })).toBe(
      'https://shop.example/sv?coupon=ANNA',
    );
    expect(affiliateShareLink({ origin: 'https://shop.example', rootPath: '/de-at', code: 'ANNA', settings: ON })).toBe(
      'https://shop.example/de-at?coupon=ANNA',
    );
  });

  it('uses the store key (legacy coupon1) and encodes the code', () => {
    const settings = { coupon_param: ['coupon1'], coupon_autoapply: true };
    expect(affiliateShareLink({ origin: 'https://a.b', rootPath: '/', code: 'A&B 1', settings })).toBe(
      'https://a.b/?coupon1=A%26B+1',
    );
  });

  it('null while auto-apply is off or without a code', () => {
    expect(affiliateShareLink({ origin: 'https://a.b', rootPath: '/', code: 'ANNA', settings: DEFAULT_CHECKOUT_SETTINGS })).toBeNull();
    expect(affiliateShareLink({ origin: 'https://a.b', rootPath: '/', code: null, settings: ON })).toBeNull();
    expect(affiliateShareLink({ origin: 'https://a.b', rootPath: '/', code: '  ', settings: ON })).toBeNull();
  });

  it('the link is read back by the cart capture of the same settings', async () => {
    const { captureCouponFromSearch } = await import('../checkoutSettings');
    const link = new URL(affiliateShareLink({ origin: 'https://a.b', rootPath: '/sv/', code: 'ANNA', settings: ON })!);
    expect(captureCouponFromSearch(link.search, ON)).toEqual({ code: 'ANNA', search: '' });
  });
});

describe('affiliateClientMessages', () => {
  const messages = { account: { title: 'My Account', affiliate: { nav: 'Affiliate' } }, cart: { a: 'b' } };

  it('unchanged while the app is on', () => {
    expect(affiliateClientMessages(messages, true)).toBe(messages);
  });

  it('app off: account.affiliate removed, input not mutated, other namespaces kept', () => {
    const out = affiliateClientMessages(messages, false);
    expect(out).toEqual({ account: { title: 'My Account' }, cart: { a: 'b' } });
    expect(out.cart).toBe(messages.cart);
    expect(messages.account.affiliate).toBeDefined();
  });

  it('a payload without the texts is returned as is', () => {
    const plain = { account: { title: 'x' } };
    expect(affiliateClientMessages(plain, false)).toBe(plain);
  });

  it('the real English catalogue loses exactly the affiliate keys', () => {
    const out = affiliateClientMessages(en, false) as unknown as Tree;
    const before = paths(en as unknown as Tree);
    const after = paths(out);
    expect(before.filter((p) => !after.includes(p)).every((p) => p.startsWith('account.affiliate.'))).toBe(true);
    expect(after.some((p) => p.startsWith('account.affiliate.'))).toBe(false);
  });
});

describe('display helpers', () => {
  it('money: wire strings in the store currency, negative included', () => {
    expect(formatAffiliateMoney('72.00', 'SEK', 'en')).toBe(new Intl.NumberFormat('en', { style: 'currency', currency: 'SEK' }).format(72));
    expect(formatAffiliateMoney('-14.40', 'EUR', 'en')).toBe(new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(-14.4));
    expect(formatAffiliateMoney('garbage', 'EUR', 'en')).toBe(new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(0));
  });

  it('rate: basis points as a percent number', () => {
    expect(formatRatePercent(1000, 'en')).toBe('10');
    expect(formatRatePercent(750, 'en')).toBe('7.5');
    expect(formatRatePercent(1, 'en')).toBe('0.01');
  });

  it('day: the UTC day, never shifted', () => {
    expect(formatAffiliateDay('2026-03-01', 'en')).toBe(
      new Date(Date.UTC(2026, 2, 1)).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
    );
    expect(formatAffiliateDay('bad', 'en')).toBe('bad');
  });

  it('buyer discount: null for zero or unknown', () => {
    expect(buyerDiscount('percentage', '10')).toEqual({ kind: 'percentage', value: 10 });
    expect(buyerDiscount('fixed', '50.00')).toEqual({ kind: 'fixed', value: 50 });
    expect(buyerDiscount('percentage', '0')).toBeNull();
    expect(buyerDiscount('fixed', '0.00')).toBeNull();
    expect(buyerDiscount(null, null)).toBeNull();
  });

  it('page count', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(20, 20)).toBe(1);
    expect(pageCount(21, 20)).toBe(2);
  });

  it('no-affiliate answers vs load errors', () => {
    expect(isNoAffiliateError({ status: 404, code: 'AFFILIATE_NOT_FOUND' })).toBe(true);
    expect(isNoAffiliateError({ status: 403, code: 'STORE_APP_NOT_ENABLED' })).toBe(true);
    expect(isNoAffiliateError({ status: 403, code: 'CUSTOMER_STORE_MISMATCH' })).toBe(true);
    expect(isNoAffiliateError({ status: 500 })).toBe(false);
    expect(isNoAffiliateError({ status: 429 })).toBe(false);
    expect(isNoAffiliateError(new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('T12: zero-value coupon', () => {
  const base = { code: 'ANNA', percent: null, amount: null, free_shipping: false, applies: true, min_amount: null, min_quantity: null } as const;
  it('0 % and a 0 amount are zero-value; free shipping or a real discount is not', () => {
    expect(isZeroValueCoupon({ ...base, discount_kind: 'percentage', percent: 0 })).toBe(true);
    expect(isZeroValueCoupon({ ...base, discount_kind: 'fixed', amount: 0 })).toBe(true);
    expect(isZeroValueCoupon({ ...base, discount_kind: 'percentage', percent: 10 })).toBe(false);
    expect(isZeroValueCoupon({ ...base, discount_kind: 'fixed', amount: 0, free_shipping: true })).toBe(false);
    expect(isZeroValueCoupon({ ...base, discount_kind: null })).toBe(false);
    expect(isZeroValueCoupon(null)).toBe(false);
  });
});

describe('affiliate messages in the seven locale files', () => {
  const enKeys = paths(en.account.affiliate as unknown as Tree).sort();
  const PRODUCT_KEYS = ['product.couponPendingNoDiscount', 'product.couponActiveNoDiscount'];

  it('the store app key exists', () => {
    expect(STORE_APP_KEYS).toContain('affiliates');
  });

  for (const [locale, file] of Object.entries(FILES)) {
    it(`${locale}: same keys and ICU arguments as English, all non-empty`, () => {
      const tree = file.account as Tree;
      expect(paths(tree.affiliate as Tree).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        const value = at(tree.affiliate as Tree, key) as string;
        expect(value.trim()).not.toBe('');
        expect(args(value)).toEqual(args(at(en.account.affiliate as unknown as Tree, key) as string));
      }
      for (const key of PRODUCT_KEYS) {
        const value = at(file, key) as string;
        expect(typeof value).toBe('string');
        expect(args(value)).toEqual(['code']);
        expect(value).toContain('<strong>{code}</strong>');
      }
    });
  }

  it('the log statuses cover exactly what the customer route returns', () => {
    expect(Object.keys(en.account.affiliate.status).sort()).toEqual(['APPROVED', 'PAID', 'PENDING']);
  });

  it('Arabic is translated (not English)', () => {
    expect(ar.account.affiliate.title).not.toBe(en.account.affiliate.title);
    expect(ar.account.affiliate.copy).not.toBe(en.account.affiliate.copy);
  });
});

describe('wiring (source)', () => {
  const SRC = join(__dirname, '..', '..');
  const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

  it('both store layouts strip the affiliate texts; only the store layout follows the app', () => {
    const store = read('app/store/[storeSlug]/layout.tsx');
    expect(store).toContain('Boolean(storeApps.affiliates))}');
    expect(store.match(/affiliateClientMessages\(/g)).toHaveLength(2);
    const checkout = read('app/store/[storeSlug]/(checkout)/layout.tsx');
    expect(checkout).toMatch(/affiliateClientMessages\([\s\S]*?, false\)\}/);
  });

  it('the page never reads order or buyer fields', () => {
    const page = read('app/store/[storeSlug]/account/affiliate/page.tsx');
    for (const field of ['order_id', 'order_number', 'customer_name', 'email', 'code_snapshot', 'void_reason', 'base_amount']) {
      expect(page).not.toContain(field);
    }
  });
});
