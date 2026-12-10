import { describe, expect, it } from 'vitest';
import { buildProductJsonLd } from './productJsonLd';
import type { ProductReviewsPage } from './reviews';
import { LD_FIXTURE_INPUTS, type LdShape } from '@/test/fixtures/productJsonLdInputs';
import golden from '@/test/fixtures/productJsonLd.m170.json';

// Store app `catalog_quote` (plans/namez-business/PHASE6-DESIGN.md, section
// 6.2 W4): in catalog mode the product markup carries no offer.
// `productJsonLd.m170.json` is the builder output recorded before the reviews
// app; it is reused here unchanged, so "no catalog input" is proven to be the
// byte-identical markup every store had before this app.

const SHAPES: LdShape[] = ['product', 'group', 'aggregate'];

const reviews: Pick<ProductReviewsPage, 'summary' | 'items'> = {
  summary: { average: 4.6, count: 12, distribution: { '1': 0, '2': 0, '3': 1, '4': 3, '5': 8 } },
  items: [
    {
      id: 'r1',
      rating: 5,
      title: 'Perfect',
      body: 'Fast delivery.',
      display_name: 'Anna S.',
      locale: 'en',
      verified: true,
      published_at: '2026-11-20T10:12:00.000Z',
      reply: null,
    },
  ],
};

describe('without catalog mode: byte-identical to the output before the app', () => {
  for (const shape of SHAPES) {
    it(`${shape}: no input, undefined and false`, () => {
      const input = LD_FIXTURE_INPUTS[shape];
      const expected = (golden as Record<string, string>)[shape];
      expect(JSON.stringify(buildProductJsonLd(input))).toBe(expected);
      expect(JSON.stringify(buildProductJsonLd({ ...input, catalogMode: undefined }))).toBe(expected);
      expect(JSON.stringify(buildProductJsonLd({ ...input, catalogMode: false }))).toBe(expected);
    });

    it(`${shape}: only the literal true switches it on`, () => {
      const input = LD_FIXTURE_INPUTS[shape];
      const expected = (golden as Record<string, string>)[shape];
      for (const value of [1, 'true', {}, null]) {
        expect(JSON.stringify(buildProductJsonLd({ ...input, catalogMode: value as unknown as boolean }))).toBe(expected);
      }
    });

    it(`${shape}: an mpn on the product adds only the mpn key outside catalog mode`, () => {
      // Per-variant MPN (feeds commit) states the product mpn for every store;
      // apart from that key the output stays byte-identical.
      const input = LD_FIXTURE_INPUTS[shape];
      const withMpn = { ...input, product: { ...input.product, mpn: 'ST2000' } };
      const ld = buildProductJsonLd(withMpn);
      const json = JSON.stringify(ld);
      // A ProductGroup carries the mpn on each variant, a Product on itself.
      if (shape === 'group') expect(ld.mpn).toBeUndefined();
      else expect(ld.mpn).toBe('ST2000');
      expect(json).toContain('"mpn":"ST2000"');
      // Removing every mpn key gives back the golden output byte for byte.
      const stripped = JSON.stringify(JSON.parse(json, (key, value) => (key === 'mpn' ? undefined : value)));
      expect(stripped).toBe((golden as Record<string, string>)[shape]);
    });
  }
});

describe('catalog mode: a Product without offers', () => {
  for (const shape of SHAPES) {
    it(`${shape}: one Product, no offer, price, seller, shipping or return policy anywhere`, () => {
      const input = LD_FIXTURE_INPUTS[shape];
      const ld = buildProductJsonLd({ ...input, catalogMode: true });
      const text = JSON.stringify(ld);
      expect(ld['@type']).toBe('Product');
      for (const word of ['offers', 'Offer', 'price', 'priceCurrency', 'availability', 'seller', 'shippingDetails', 'hasMerchantReturnPolicy', 'hasVariant', 'ProductGroup']) {
        expect(text).not.toContain(word);
      }
    });

    it(`${shape}: keeps what describes the product, in a fixed key order`, () => {
      const input = LD_FIXTURE_INPUTS[shape];
      const ld = buildProductJsonLd({ ...input, catalogMode: true });
      expect(ld).toEqual({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Namenskette',
        description: 'Kette mit Gravur',
        image: input.images,
        url: input.canonical,
        ...(input.product.sku ? { sku: input.product.sku } : {}),
        brand: { '@type': 'Brand', name: 'Namez' },
        subjectOf: input.videos,
      });
      expect(Object.keys(ld)).toEqual(
        ['@context', '@type', 'name', 'description', 'image', 'url', 'sku', 'brand', 'subjectOf'].filter((key) => key !== 'sku' || input.product.sku),
      );
    });
  }

  it('emits mpn only when the product object carries one', () => {
    const input = LD_FIXTURE_INPUTS.product;
    expect(buildProductJsonLd({ ...input, catalogMode: true })).not.toHaveProperty('mpn');
    expect(buildProductJsonLd({ ...input, catalogMode: true, product: { ...input.product, mpn: '  ' } })).not.toHaveProperty('mpn');
    const ld = buildProductJsonLd({ ...input, catalogMode: true, product: { ...input.product, mpn: ' ST2000 ' } });
    expect(ld.mpn).toBe('ST2000');
    expect(Object.keys(ld).indexOf('mpn')).toBe(Object.keys(ld).indexOf('sku') + 1);
  });

  it('keeps the reviews markup of the reviews app', () => {
    const ld = buildProductJsonLd({ ...LD_FIXTURE_INPUTS.group, catalogMode: true, reviews });
    expect(ld.aggregateRating).toMatchObject({ '@type': 'AggregateRating', ratingValue: 4.6, reviewCount: 12 });
    expect(Array.isArray(ld.review)).toBe(true);
    expect(JSON.stringify(ld)).not.toContain('offers');
  });

  it('leaves out empty optional parts', () => {
    const ld = buildProductJsonLd({
      product: { id: 'p9', base_price: 10 },
      name: 'Plain',
      locale: 'sv',
      canonical: 'https://shop.example.com/products/plain',
      images: [],
      currency: 'SEK',
      resolveMedia: (u) => u,
      catalogMode: true,
    });
    expect(ld).toEqual({ '@context': 'https://schema.org', '@type': 'Product', name: 'Plain', url: 'https://shop.example.com/products/plain' });
  });
});
