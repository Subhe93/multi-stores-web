import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CardExtras } from '@/lib/productCard/model';
import { readProductCard, resolveProductCard, type ProductCardSettings } from '@/lib/productCard/settings';

// The optional card setting `price_prefix` (plans/namez-business/
// PHASE7-DESIGN.md, section 6). The enhanced card is shared by every store
// that opted into it, so the proof is a recording: the markup and the
// resolved settings of a list of cases were written to
// `__fixtures__/pricePrefix.baseline.json` from the code BEFORE the key
// existed, and a store without the key must still get exactly that.
//
// Re-record only when the card is changed on purpose, on a tree WITHOUT the
// prefix code: `RECORD_CARD=1 npx vitest run
// src/components/product/card/ProductCardEnhanced.pricePrefix.test.tsx`.

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns?: string) => (k: string, values?: Record<string, unknown>) =>
    `${ns ? `${ns}.` : ''}${k}${values ? `:${JSON.stringify(values)}` : ''}`,
}));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));
vi.mock('@/components/product/PriceTaxSuffix', () => ({
  PriceTaxSuffix: ({ taxRateBp, className }: { taxRateBp?: number | null; className?: string }) => (
    <span className={className} data-rate={String(taxRateBp)} />
  ),
}));
vi.mock('@/components/StoreImage', () => ({
  StoreImage: ({ src, alt, loading, className }: { src: string; alt: string; loading?: 'lazy' | 'eager'; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading={loading} className={className} />
  ),
}));
vi.mock('./QuickAddButton.client', () => ({
  QuickAddButton: ({ productSlug }: { productSlug: string }) => <button type="button" data-slug={productSlug} />,
}));

import { ProductCardEnhanced } from './ProductCardEnhanced';

const FIXTURE = resolve(dirname(fileURLToPath(import.meta.url)), '__fixtures__/pricePrefix.baseline.json');

const extras = (over: Partial<CardExtras> = {}): CardExtras => ({
  second_image: null,
  swatches: null,
  sizes: null,
  stock: null,
  has_variants: false,
  ...over,
});

const BASE = { title: 'Polo Star', href: '/products/polo-star', price: 70, imageUrl: '/uploads/a.jpg', currency: 'SEK' };

type CardProps = Partial<React.ComponentProps<typeof ProductCardEnhanced>>;

/** Stored `card` objects WITHOUT the new key, with the props each is drawn with. */
const CASES: { name: string; stored: unknown; props?: CardProps }[] = [
  { name: 'empty object', stored: {} },
  { name: 'editorial', stored: { style: 'editorial' } },
  { name: 'on sale, percent badge', stored: { badge: 'percent' }, props: { comparePrice: 100 } },
  { name: 'on sale, sale badge, editorial', stored: { style: 'editorial', badge: 'sale' }, props: { comparePrice: 100 } },
  { name: 'no badge, tax rate, vendor', stored: { badge: 'none' }, props: { comparePrice: 90, taxRateBp: 2500, vendorName: 'Roly' } },
  {
    name: 'every option on',
    stored: { style: 'classic', aspect: 'portrait', corners: 'square', hover_image: true, swatches: true, sizes_line: true, availability: 'sold_out_and_low', low_stock_threshold: 5, badge: 'percent', quick_add: true },
    props: {
      productSlug: 'polo-star',
      productId: 'p1',
      card: extras({ second_image: '/uploads/b.jpg', stock: { soldOut: false, count: 2 } as CardExtras['stock'], has_variants: true }),
      promotionLabel: '3 for 2',
      badge: 'New',
    },
  },
  { name: 'sold out', stored: { availability: 'sold_out' }, props: { card: extras({ stock: { soldOut: true, count: 0 } as CardExtras['stock'] }) } },
  { name: 'no image, free', stored: { aspect: 'landscape' }, props: { imageUrl: undefined, price: 0 } },
  { name: 'unknown values and keys', stored: { style: 'x', aspect: 3, badge: null, low_stock_threshold: 99, unknown_key: 'from', quick_add: 'yes' } },
  // Values of the new key that are NOT the one accepted word behave as "absent".
  { name: 'prefix key with another value', stored: { price_prefix: 'From' } },
  { name: 'prefix key true', stored: { price_prefix: true } },
  { name: 'prefix key empty', stored: { price_prefix: '' } },
];

const NOT_OBJECTS: unknown[] = [undefined, null, 'from', 7, [], true];

function html(stored: unknown, props: CardProps = {}): string {
  const settings = resolveProductCard(stored) as ProductCardSettings;
  return renderToStaticMarkup(<ProductCardEnhanced {...BASE} settings={settings} {...props} />);
}

interface Recording {
  cases: Record<string, { resolved: unknown; html: string }>;
}

function currentRecording(): Recording {
  const cases: Recording['cases'] = {};
  for (const c of CASES) cases[c.name] = { resolved: resolveProductCard(c.stored), html: html(c.stored, c.props) };
  return { cases };
}

if (process.env.RECORD_CARD === '1') {
  writeFileSync(FIXTURE, `${JSON.stringify(currentRecording(), null, 2)}\n`);
}

const recorded: Recording = existsSync(FIXTURE) ? (JSON.parse(readFileSync(FIXTURE, 'utf8')) as Recording) : { cases: {} };

describe('price_prefix absent: the card of every other store', () => {
  it('the recording covers every case', () => {
    expect(Object.keys(recorded.cases)).toEqual(CASES.map((c) => c.name));
  });

  for (const c of CASES) {
    it(`${c.name}: the resolved settings and the markup equal the recording, byte for byte`, () => {
      const was = recorded.cases[c.name];
      const resolved = resolveProductCard(c.stored);
      expect(resolved).toEqual(was.resolved);
      // Key list too: toEqual would accept an added `undefined` key.
      expect(Object.keys(resolved ?? {})).toEqual(Object.keys((was.resolved as object) ?? {}));
      expect(JSON.stringify(resolved)).toBe(JSON.stringify(was.resolved));
      expect('price_prefix' in (resolved ?? {})).toBe(false);
      expect(html(c.stored, c.props)).toBe(was.html);
      expect(was.html).not.toContain('pcard-price-from');
      expect(was.html).not.toContain('listing.');
    });
  }

  it('a stored value that is not an object still means "no enhanced card"', () => {
    for (const stored of NOT_OBJECTS) expect(resolveProductCard(stored), String(stored)).toBeNull();
    expect(readProductCard({ product: {} })).toBeNull();
    expect(readProductCard({ product: { card: {} } })).toEqual(recorded.cases['empty object'].resolved);
  });
});

describe("price_prefix: 'from'", () => {
  it('the resolved settings gain exactly the one key, last', () => {
    for (const c of CASES.slice(0, 9)) {
      const without = resolveProductCard(c.stored)!;
      const withKey = resolveProductCard({ ...(c.stored as object), price_prefix: 'from' })!;
      expect(withKey, c.name).toEqual({ ...without, price_prefix: 'from' });
      expect(Object.keys(withKey), c.name).toEqual([...Object.keys(without), 'price_prefix']);
    }
    // The trimmed-card payload key of a supplier_sync store is kept beside it.
    expect(readProductCard({ product: { card: { price_prefix: 'from' } } }, { supplier_sync: { enabled: true } })).toMatchObject({ price_prefix: 'from', payload: '2' });
  });

  it('the price row starts with the word of the existing listing text, and nothing else moves', () => {
    for (const c of CASES.slice(0, 9)) {
      const markup = html({ ...(c.stored as object), price_prefix: 'from' }, c.props);
      const span = '<span class="pcard-price-from">listing.priceFrom </span>';
      expect(markup.split(span), c.name).toHaveLength(2);
      // Removing the one element gives the markup of the store without the key.
      expect(markup.replace(span, ''), c.name).toBe(recorded.cases[c.name].html);
      // It stands first in the price row, right before the current price.
      expect(markup, c.name).toMatch(/<div class="pcard-price"[^>]*><span class="pcard-price-from">listing\.priceFrom <\/span><span class="pcard-price-now">/);
    }
  });

  it('reads as one phrase: "From" and the price, inside the price row', () => {
    const { container } = render(<ProductCardEnhanced {...BASE} settings={resolveProductCard({ price_prefix: 'from' })!} />);
    const row = container.querySelector('.pcard-price')!;
    expect(row.firstElementChild!.className).toBe('pcard-price-from');
    expect(row.textContent).toContain('listing.priceFrom SEK');
    // Still one link, no button: the prefix adds no control.
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });
});
