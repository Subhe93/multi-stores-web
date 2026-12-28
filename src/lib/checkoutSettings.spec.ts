import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHECKOUT_SETTINGS,
  captureCouponFromSearch,
  guestEmailExistsNeedsPasswordSetup,
  normalizeCheckoutSettings,
  parseTermsLink,
  resolveCheckoutNote,
  resolvePayButtonLabel,
  resolveTermsLink,
} from './checkoutSettings';

// M5 W2-A: the storefront mirror of the store checkout settings.

describe('normalizeCheckoutSettings', () => {
  it('G0: a store without the block (or garbage) resolves to the defaults', () => {
    expect(normalizeCheckoutSettings(undefined)).toEqual(DEFAULT_CHECKOUT_SETTINGS);
    expect(normalizeCheckoutSettings(null)).toEqual(DEFAULT_CHECKOUT_SETTINGS);
    expect(normalizeCheckoutSettings('x')).toEqual(DEFAULT_CHECKOUT_SETTINGS);
    expect(normalizeCheckoutSettings([])).toEqual(DEFAULT_CHECKOUT_SETTINGS);
  });

  it('reads valid keys and ignores malformed ones', () => {
    expect(
      normalizeCheckoutSettings({
        after_add_to_cart: 'checkout',
        phone_required: 'yes',
        pay_button_label: { sv: ' Betala med kort ', en: '' },
        coupon_param: ['coupon', 'coupon1', 'bad key'],
        coupon_autoapply: true,
        nope: 1,
      }),
    ).toEqual({
      after_add_to_cart: 'checkout',
      phone_required: false,
      pay_button_label: { sv: 'Betala med kort' },
      coupon_param: ['coupon', 'coupon1'],
      coupon_autoapply: true,
    });
    expect(normalizeCheckoutSettings({ after_add_to_cart: 'home', coupon_param: [] })).toEqual(DEFAULT_CHECKOUT_SETTINGS);
  });
});

describe('resolvePayButtonLabel', () => {
  const settings = normalizeCheckoutSettings({ pay_button_label: { sv: 'Betala med kort' } });
  it('exact locale, then language fallback, never another language', () => {
    expect(resolvePayButtonLabel(settings, 'sv')).toBe('Betala med kort');
    expect(resolvePayButtonLabel(settings, 'sv-SE')).toBe('Betala med kort');
    expect(resolvePayButtonLabel(settings, 'en')).toBeNull();
    expect(resolvePayButtonLabel(DEFAULT_CHECKOUT_SETTINGS, 'sv')).toBeNull();
    expect(resolvePayButtonLabel(null, 'sv')).toBeNull();
  });
});

describe('captureCouponFromSearch', () => {
  const on = { coupon_param: ['coupon', 'coupon1'], coupon_autoapply: true };

  it('drops punctuation a pasted link picks up, keeps code characters', () => {
    expect(captureCouponFromSearch('?coupon=TESTPARTNER10%D8%8C', on)).toEqual({ code: 'TESTPARTNER10', search: '' });
    expect(captureCouponFromSearch('?coupon=ABC.', on)?.code).toBe('ABC');
    expect(captureCouponFromSearch('?coupon=ABC),', on)?.code).toBe('ABC');
    expect(captureCouponFromSearch('?coupon=%C2%ABABC%C2%BB', on)?.code).toBe('ABC');
    expect(captureCouponFromSearch('?coupon=ABC%E2%80%9D%E2%80%A6', on)?.code).toBe('ABC');
    expect(captureCouponFromSearch('?coupon=SALE-10', on)?.code).toBe('SALE-10');
    expect(captureCouponFromSearch('?coupon=50%25OFF!', on)?.code).toBe('50%OFF!');
    expect(captureCouponFromSearch('?coupon=%D8%8C', on)).toBeNull();
  });

  it('off (default): nothing is captured even with ?coupon=', () => {
    expect(captureCouponFromSearch('?coupon=X', DEFAULT_CHECKOUT_SETTINGS)).toBeNull();
  });

  it('captures the code and strips every coupon key, keeping the rest', () => {
    expect(captureCouponFromSearch('?utm=a&coupon1=SPRING&x=1', on)).toEqual({ code: 'SPRING', search: '?utm=a&x=1' });
    expect(captureCouponFromSearch('?coupon=ONLY', on)).toEqual({ code: 'ONLY', search: '' });
    expect(captureCouponFromSearch('coupon1=%20abc%20', on)).toEqual({ code: 'abc', search: '' });
  });

  it('the first configured key wins when several are present', () => {
    expect(captureCouponFromSearch('?coupon1=B&coupon=A', on)).toEqual({ code: 'A', search: '' });
  });

  it('an empty / oversized value is ignored (but still stripped)', () => {
    expect(captureCouponFromSearch('?coupon=', on)).toBeNull();
    expect(captureCouponFromSearch(`?coupon=${'x'.repeat(65)}`, on)).toBeNull();
    expect(captureCouponFromSearch('', on)).toBeNull();
    expect(captureCouponFromSearch('?other=1', on)).toBeNull();
  });
});

describe('no_customer_accounts', () => {
  it('is present only when literally true', () => {
    expect(normalizeCheckoutSettings({ no_customer_accounts: true }).no_customer_accounts).toBe(true);
    for (const value of [false, null, undefined, 'true', 1, {}]) {
      expect(normalizeCheckoutSettings({ no_customer_accounts: value })).not.toHaveProperty('no_customer_accounts');
    }
    expect(normalizeCheckoutSettings(null)).not.toHaveProperty('no_customer_accounts');
  });

  it('works without an external site and changes nothing else', () => {
    expect(normalizeCheckoutSettings({ no_customer_accounts: true })).toStrictEqual({
      ...DEFAULT_CHECKOUT_SETTINGS,
      no_customer_accounts: true,
    });
    const withSite = normalizeCheckoutSettings({ external_site_url: 'https://example.se/', no_customer_accounts: true });
    expect(withSite.no_customer_accounts).toBe(true);
    expect(withSite.external_site_url).toBe('https://example.se/');
  });

  it('the defaults carry neither new key', () => {
    expect(DEFAULT_CHECKOUT_SETTINGS).not.toHaveProperty('no_customer_accounts');
    expect(DEFAULT_CHECKOUT_SETTINGS).not.toHaveProperty('return_label');
    expect(normalizeCheckoutSettings({})).toStrictEqual({ ...DEFAULT_CHECKOUT_SETTINGS });
  });
});

describe('guestEmailExistsNeedsPasswordSetup', () => {
  it('is true only for AUTH_EMAIL_EXISTS on a store without customer accounts', () => {
    const on = normalizeCheckoutSettings({ no_customer_accounts: true });
    expect(guestEmailExistsNeedsPasswordSetup('AUTH_EMAIL_EXISTS', on)).toBe(true);
    expect(guestEmailExistsNeedsPasswordSetup('AUTH_CAPTCHA_FAILED', on)).toBe(false);
    expect(guestEmailExistsNeedsPasswordSetup(undefined, on)).toBe(false);
    expect(guestEmailExistsNeedsPasswordSetup(null, on)).toBe(false);
  });

  it('stays false for stores without the option (former "log in" message)', () => {
    expect(guestEmailExistsNeedsPasswordSetup('AUTH_EMAIL_EXISTS', normalizeCheckoutSettings(null))).toBe(false);
    expect(guestEmailExistsNeedsPasswordSetup('AUTH_EMAIL_EXISTS', { ...DEFAULT_CHECKOUT_SETTINGS })).toBe(false);
    expect(
      guestEmailExistsNeedsPasswordSetup('AUTH_EMAIL_EXISTS', normalizeCheckoutSettings({ no_customer_accounts: false })),
    ).toBe(false);
  });
});

describe('checkout heading badge and note', () => {
  it('keeps the default shape without the keys and reads swish / none and the note', () => {
    expect(normalizeCheckoutSettings({})).toEqual(DEFAULT_CHECKOUT_SETTINGS);
    expect(normalizeCheckoutSettings({ checkout_badge: 'klarna' })).not.toHaveProperty('checkout_badge');
    expect(normalizeCheckoutSettings({ checkout_badge: 'paypal' })).not.toHaveProperty('checkout_badge');
    expect(normalizeCheckoutSettings({ checkout_badge: 'swish' }).checkout_badge).toBe('swish');
    expect(normalizeCheckoutSettings({ checkout_badge: 'none' }).checkout_badge).toBe('none');
    const s = normalizeCheckoutSettings({ checkout_note: { sv: ' Betala med kort. ', en: '' } });
    expect(s.checkout_note).toEqual({ sv: 'Betala med kort.' });
    expect(resolveCheckoutNote(s, 'sv-SE')).toBe('Betala med kort.');
    expect(resolveCheckoutNote(s, 'en')).toBeNull();
  });
});

describe('show_shipping_early (M177)', () => {
  it('is present only when literally true', () => {
    expect(normalizeCheckoutSettings({ show_shipping_early: true }).show_shipping_early).toBe(true);
    for (const value of [false, null, undefined, 'true', 1, {}]) {
      expect(normalizeCheckoutSettings({ show_shipping_early: value })).not.toHaveProperty('show_shipping_early');
    }
    expect(normalizeCheckoutSettings(null)).not.toHaveProperty('show_shipping_early');
    expect(DEFAULT_CHECKOUT_SETTINGS).not.toHaveProperty('show_shipping_early');
  });

  it('adds one key and leaves the rest of the shape alone', () => {
    expect(normalizeCheckoutSettings({ show_shipping_early: true })).toStrictEqual({
      ...normalizeCheckoutSettings({}),
      show_shipping_early: true,
    });
  });
});

describe('focus_product_layout', () => {
  const site = { external_site_url: 'https://example.se/', external_focus: true };

  it('is present only as goods; booking, null and garbage keep the previous shape', () => {
    expect(normalizeCheckoutSettings({ ...site, focus_product_layout: 'goods' })).toStrictEqual({
      ...normalizeCheckoutSettings(site),
      focus_product_layout: 'goods',
    });
    for (const value of ['booking', 'GOODS', '', null, undefined, true, 1, {}, ['goods']]) {
      expect(normalizeCheckoutSettings({ ...site, focus_product_layout: value })).toStrictEqual(normalizeCheckoutSettings(site));
    }
  });

  it('is dropped without a valid external site', () => {
    for (const raw of [{}, { external_site_url: 'http://example.se/' }, { external_site_url: 'nope', external_focus: true }]) {
      expect(normalizeCheckoutSettings({ ...raw, focus_product_layout: 'goods' })).toStrictEqual(normalizeCheckoutSettings({}));
    }
  });
});

describe('checkout_legal_links', () => {
  it('is present only when literally true', () => {
    for (const value of [false, null, undefined, 'true', 1, {}]) {
      expect(normalizeCheckoutSettings({ checkout_legal_links: value })).toStrictEqual(normalizeCheckoutSettings({}));
    }
  });

  it('works without an external site and adds one key', () => {
    expect(normalizeCheckoutSettings({ checkout_legal_links: true })).toStrictEqual({
      ...normalizeCheckoutSettings({}),
      checkout_legal_links: true,
    });
  });
});

// Terms-acceptance checkbox (M190).
describe('terms_checkbox', () => {
  const on = {
    terms_checkbox: true,
    terms_url: 'https://mollstrands.se/kopvillkor',
    privacy_url: '/legal/privacy',
    terms_version: '2026-12',
  };

  it('adds the four keys when on and complete (five with a returns link)', () => {
    expect(normalizeCheckoutSettings(on)).toStrictEqual({ ...normalizeCheckoutSettings({}), ...on });
    expect(normalizeCheckoutSettings({ ...on, refund_url: 'https://mollstrands.se/retur' })).toStrictEqual({
      ...normalizeCheckoutSettings({}),
      ...on,
      refund_url: 'https://mollstrands.se/retur',
    });
  });

  it('is present only when literally true', () => {
    for (const value of [false, null, undefined, 'true', 1, {}]) {
      expect(normalizeCheckoutSettings({ ...on, terms_checkbox: value })).toStrictEqual(normalizeCheckoutSettings({}));
    }
  });

  it('is off, with no key at all, when a link or the version is missing or invalid', () => {
    const broken = [
      { terms_url: undefined }, { terms_url: '' }, { terms_url: 'http://mollstrands.se/k' },
      { terms_url: '//evil.example/k' }, { terms_url: 'javascript:alert(1)' },
      { terms_url: 'https://user:pass@mollstrands.se/k' }, { terms_url: 'https://mollstrands.se/a b' },
      { terms_url: `/${'a'.repeat(200)}` }, { terms_url: `https://mollstrands.se/${'a'.repeat(500)}` },
      { privacy_url: null }, { privacy_url: 'legal/privacy' }, { privacy_url: 42 },
      { terms_version: undefined }, { terms_version: '   ' }, { terms_version: 'x'.repeat(41) }, { terms_version: 'a\nb' },
    ];
    for (const patch of broken) {
      expect(normalizeCheckoutSettings({ ...on, ...patch })).toStrictEqual(normalizeCheckoutSettings({}));
    }
  });

  it('drops only an invalid returns link', () => {
    expect(normalizeCheckoutSettings({ ...on, refund_url: 'http://x.se/r' })).toStrictEqual({ ...normalizeCheckoutSettings({}), ...on });
  });

  it('trims the values', () => {
    const out = normalizeCheckoutSettings({ ...on, terms_url: ' https://mollstrands.se/kopvillkor ', terms_version: ' 2026-12 ' });
    expect(out.terms_url).toBe('https://mollstrands.se/kopvillkor');
    expect(out.terms_version).toBe('2026-12');
  });

  it('is independent of the legal-links line and the external site', () => {
    expect(normalizeCheckoutSettings({ ...on, checkout_legal_links: true })).toStrictEqual({
      ...normalizeCheckoutSettings({ checkout_legal_links: true }),
      ...on,
    });
  });

  it('parseTermsLink / resolveTermsLink', () => {
    expect(parseTermsLink('/legal/terms')).toBe('/legal/terms');
    expect(parseTermsLink('/kopvillkor')).toBe('/kopvillkor');
    expect(parseTermsLink('/')).toBeNull();
    expect(parseTermsLink('/a?b=1')).toBeNull();
    expect(parseTermsLink('HTTPS://Mollstrands.se/k')).toBe('HTTPS://Mollstrands.se/k');
    const lp = (path: string) => `/sv${path}`;
    expect(resolveTermsLink('/legal/terms', lp)).toBe('/sv/legal/terms');
    expect(resolveTermsLink('https://mollstrands.se/kopvillkor', lp)).toBe('https://mollstrands.se/kopvillkor');
  });
});
