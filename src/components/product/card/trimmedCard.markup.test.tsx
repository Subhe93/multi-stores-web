import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toListingCard, type StorefrontProductRow } from '@/lib/listing';
import { toCardExtras, type CardSourceRow } from '@/lib/productCard/model';
import { readProductCard } from '@/lib/productCard/settings';

// Markup of the enhanced card for a trimmed row (`card=2`, supplier_sync
// stores) against the `card=1` row of the same product: the same HTML, with
// the real swatch list and size line. Pairs recorded from the API (see
// lib/productCard/trimmedCard.spec.ts). The settings of a store without the
// app are the object of before, so its markup cannot move either.

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (k: string, values?: Record<string, unknown>) => (values ? `${k}:${JSON.stringify(values)}` : k),
}));
vi.mock('@/hooks/useDisplayPrice', () => ({ useDisplayPrice: () => (amount: number) => ({ amount }) }));
vi.mock('@/components/product/PriceTaxSuffix', () => ({
  PriceTaxSuffix: ({ taxRateBp }: { taxRateBp?: number | null }) => <span data-testid="tax" data-rate={String(taxRateBp)} />,
}));
vi.mock('@/components/StoreImage', () => ({
  StoreImage: ({ src, alt, className }: { src: string; alt: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} />
  ),
}));
vi.mock('./QuickAddButton.client', () => ({
  QuickAddButton: ({ productSlug, card }: { productSlug: string; card?: { stock?: { soldOut?: boolean } | null; has_variants?: boolean } | null }) =>
    card?.stock?.soldOut ? null : <button type="button" data-testid="quick-add" data-slug={productSlug} data-variants={String(card?.has_variants)} />,
}));

import { ProductCardEnhanced } from './ProductCardEnhanced';

interface Pair {
  store: string;
  locale: string;
  full: CardSourceRow & StorefrontProductRow & { variants: Array<{ id: string }> };
  lean: CardSourceRow & StorefrontProductRow;
}
const PAIRS = JSON.parse(readFileSync(resolve(__dirname, '../../../lib/productCard/__fixtures__/card-pairs.json'), 'utf8')) as Pair[];

const STORED = {
  product: {
    card: { style: 'editorial', hover_image: true, swatches: true, sizes_line: true, availability: 'sold_out_and_low', low_stock_threshold: 10, quick_add: true },
  },
};

function draw(row: CardSourceRow & StorefrontProductRow, locale: string, apps: unknown): string {
  const settings = readProductCard(STORED, apps)!;
  const p = toListingCard(row);
  const tr = p.translations?.find((t) => t.locale === locale) ?? p.translations?.[0];
  const { container } = render(
    <ProductCardEnhanced
      title={tr?.title ?? ''}
      href={`/products/${tr?.slug ?? ''}`}
      price={p.base_price}
      comparePrice={p.compare_at_price}
      imageUrl={p.images?.[0]?.url}
      currency="SEK"
      taxRateBp={p.tax_rate_bp}
      settings={settings}
      card={toCardExtras(row, locale)}
      productId={p.id}
      productSlug={tr?.slug}
    />,
  );
  return container.innerHTML;
}

describe('enhanced card markup: trimmed row = card=1 row', () => {
  it('for every recorded pair', () => {
    let withSwatches = 0;
    let withSizes = 0;
    let withAvailability = 0;
    for (const { full, lean, locale, store } of PAIRS) {
      // Variant rows in id order: the order the summary lists option values
      // the option config does not name (design note 15).
      const ordered = { ...full, variants: [...full.variants].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) };
      const want = draw(ordered, locale, {});
      const got = draw(lean, locale, { supplier_sync: { enabled: true } });
      expect(got, `${store} ${full.id}`).toBe(want);
      if (got.includes('pcopt-dot')) withSwatches += 1;
      if (got.includes('pcopt-size')) withSizes += 1;
      if (/outOfStock|onlyNLeft/.test(got)) withAvailability += 1;
    }
    expect(withSwatches).toBeGreaterThan(0);
    expect(withSizes).toBeGreaterThan(0);
    expect(withAvailability).toBeGreaterThan(0);
  });
});
