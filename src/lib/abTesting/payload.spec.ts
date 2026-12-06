import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { AB_CODE_MAX_BYTES } from '@multi-stores/core/ab-testing';
import { CONSENT_PURPOSE_VERSION } from '@/lib/consent';
import { abPreviewToken, normalizeAbPayload, serializeAbPayload } from './payload';

const ID = '11111111-2222-4333-8444-555555555555';
const PRODUCT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const raw = (extra: Record<string, unknown> = {}) => ({
  v: 1,
  id: ID,
  product_id: PRODUCT_ID,
  split_b: 50,
  css: '[data-section-key="product-buy"]{--store-primary:#E11D48}',
  js: '',
  targets: ['[data-section-key="product-buy"]'],
  consent: 'none',
  consent_pv: 0,
  ...extra,
});

describe('normalizeAbPayload', () => {
  it('keeps the documented fields in the documented order and adds the slug', () => {
    const payload = normalizeAbPayload(raw({ name: 'secret name', preview_token: 'x', visitor_salt: 'y' }), 'demo');
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!)).toEqual([
      'v', 'id', 'product_id', 'split_b', 'css', 'js', 'targets', 'consent', 'consent_pv', 'slug',
    ]);
    expect(payload!.slug).toBe('demo');
    expect(payload!.consent_pv).toBe(0);
  });

  it('appends preview last, only for the literal true', () => {
    expect(Object.keys(normalizeAbPayload(raw({ preview: true }), 'demo')!).pop()).toBe('preview');
    expect(normalizeAbPayload(raw({ preview: 'yes' }), 'demo')).not.toHaveProperty('preview');
  });

  it('fills in the storefront consent version when statistics consent is required', () => {
    expect(normalizeAbPayload(raw({ consent: 'analytics', consent_pv: 0 }), 'demo')!.consent_pv).toBe(CONSENT_PURPOSE_VERSION);
    // A value the API might send is never trusted.
    expect(normalizeAbPayload(raw({ consent: 'none', consent_pv: 99 }), 'demo')!.consent_pv).toBe(0);
  });

  it('answers null for anything malformed', () => {
    const bad: unknown[] = [
      null,
      undefined,
      'x',
      [],
      raw({ v: 2 }),
      raw({ id: 'not-a-uuid' }),
      raw({ product_id: 5 }),
      raw({ split_b: 0 }),
      raw({ split_b: 100 }),
      raw({ split_b: 12.5 }),
      raw({ css: null }),
      raw({ js: 5 }),
      raw({ consent: 'marketing' }),
      raw({ css: 'a'.repeat(AB_CODE_MAX_BYTES + 1) }),
    ];
    for (const value of bad) expect(normalizeAbPayload(value, 'demo')).toBeNull();
    expect(normalizeAbPayload(raw(), 'bad slug;')).toBeNull();
  });

  it('keeps only well-formed section selectors as targets', () => {
    const payload = normalizeAbPayload(
      raw({ targets: ['[data-section-id="abc"]', 'body', 5, '[data-section-key="x"],script'] }),
      'demo',
    );
    expect(payload!.targets).toEqual(['[data-section-id="abc"]']);
    expect(normalizeAbPayload(raw({ targets: 'x' }), 'demo')!.targets).toEqual([]);
  });
});

describe('serializeAbPayload', () => {
  it('cannot close the script element or open a comment', () => {
    const payload = normalizeAbPayload(
      raw({ css: 'a::after{content:"</script><script>alert(1)</script>"}', js: 'var x = "<!--"; // </SCRIPT>' }),
      'demo',
    )!;
    const text = serializeAbPayload(payload);
    expect(text).not.toContain('<');
    expect(text.toLowerCase()).not.toContain('</script');
    expect(JSON.parse(text)).toEqual(payload);
  });

  it('escapes the two line separators', () => {
    const payload = normalizeAbPayload(raw({ js: `var a = "${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}";` }), 'demo')!;
    const text = serializeAbPayload(payload);
    expect(text).not.toContain(String.fromCharCode(0x2028));
    expect(text).not.toContain(String.fromCharCode(0x2029));
    expect(JSON.parse(text)).toEqual(payload);
  });
});

describe('abPreviewToken', () => {
  it('accepts 64 hex characters only', () => {
    const token = 'a1'.repeat(32);
    expect(abPreviewToken(token)).toBe(token);
    for (const value of [undefined, '', 'abc', [token], `${token}0`, 'z'.repeat(64)]) {
      expect(abPreviewToken(value)).toBeNull();
    }
  });
});

// Experiment code must never load on cart, checkout, account or any other
// non-product page: the markup component and the experiment read are used by
// the product route alone, and no layout knows them.
describe('where experiment code can load (source check)', () => {
  const SRC = join(process.cwd(), 'src');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\./.test(name)) files.push(path);
    }
  };
  walk(SRC);
  const rel = (path: string) => relative(SRC, path).split(sep).join('/');
  const using = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map(rel).sort();
  const PRODUCT_ROUTE = 'app/store/[storeSlug]/products/[slug]/page.tsx';

  it('only the product route renders <AbExperiment> and reads the experiment', () => {
    expect(using(/<AbExperiment\b/)).toEqual([PRODUCT_ROUTE]);
    expect(using(/getProductExperiment\b/)).toEqual([PRODUCT_ROUTE, 'lib/api.ts'].sort());
  });

  it('the head script, the runtime and the helper are imported by the experiment components only', () => {
    expect(using(/abTesting\/(headScript|helperApi)['"]/)).toEqual([
      'components/abTesting/AbExperiment.tsx',
      'components/abTesting/AbExperimentRuntime.client.tsx',
    ]);
    expect(using(/AbExperimentRuntime\.client['"]/)).toEqual(['components/abTesting/AbExperiment.tsx']);
  });

  it('cart and checkout code imports the counting calls only', () => {
    const counting = using(/abTesting\/exposure['"]/).filter((f) => !f.startsWith('components/abTesting/'));
    expect(counting).toEqual([
      'app/store/[storeSlug]/(checkout)/checkout/page.tsx',
      'hooks/useCart.ts',
      'hooks/useKustomCheckout.ts',
    ]);
  });
});
