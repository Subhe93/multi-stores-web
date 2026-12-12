import { describe, expect, it } from 'vitest';
import { blogCardProductIds, blogEmbedIds, splitBlogBody, withCardSlots, BLOG_MAX_PRODUCT_CARDS } from './body';

// M184 D8 / 6.3: the body is cut at the exact embed markup of contract 9.4.

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const embed = (id: string, label = 'Product') => `<figure class="ms-product-embed"><a href="product:${id}">${label}</a></figure>`;

describe('splitBlogBody', () => {
  it('no embed: one html segment, empty body: none', () => {
    expect(splitBlogBody('<p>Hello</p>')).toEqual([{ kind: 'html', html: '<p>Hello</p>' }]);
    expect(splitBlogBody('')).toEqual([]);
    expect(splitBlogBody(null)).toEqual([]);
  });

  it('cuts at each embed, keeps the order and the raw markup', () => {
    const html = `<p>A</p>${embed(ID(1), 'Mug &amp; cup')}<p>B</p>${embed(ID(2))}`;
    const segs = splitBlogBody(html);
    expect(segs.map((s) => s.kind)).toEqual(['html', 'product', 'html', 'product']);
    expect(segs[1]).toEqual({ kind: 'product', id: ID(1), label: 'Mug & cup', raw: embed(ID(1), 'Mug &amp; cup') });
    expect(segs[2]).toEqual({ kind: 'html', html: '<p>B</p>' });
  });

  it('upper-case ids are normalised; whitespace-only pieces between embeds are dropped', () => {
    const segs = splitBlogBody(`${embed(ID(3).toUpperCase())}\n${embed(ID(4))}`);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ kind: 'product', id: ID(3) });
  });

  it('a figure that is not the exact embed shape stays html (no partial match, no swallowing)', () => {
    const odd = `<figure class="ms-product-embed"><a href="https://x.example">x</a></figure>`;
    const nested = `<figure class="ms-product-embed"><a href="product:${ID(5)}"><img src="/x.png"></a></figure>`;
    const html = `${odd}${nested}${embed(ID(6))}`;
    const segs = splitBlogBody(html);
    expect(segs).toEqual([
      { kind: 'html', html: `${odd}${nested}` },
      { kind: 'product', id: ID(6), label: 'Product', raw: embed(ID(6)) },
    ]);
  });

  it('a link inside a list or table text is never cut', () => {
    const html = `<ul><li><a href="product:${ID(7)}">x</a></li></ul>`;
    expect(splitBlogBody(html)).toEqual([{ kind: 'html', html }]);
  });
});

describe('card slots', () => {
  it('related products first, then embeds in body order, distinct, capped at 12', () => {
    const embeds = Array.from({ length: 15 }, (_, i) => ID(i + 1));
    const ids = blogCardProductIds([ID(20), ID(2)], embeds);
    expect(ids).toHaveLength(BLOG_MAX_PRODUCT_CARDS);
    expect(ids.slice(0, 3)).toEqual([ID(20), ID(2), ID(1)]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('embeds past the limit go back into the html as their link markup', () => {
    const html = Array.from({ length: 14 }, (_, i) => embed(ID(i + 1))).join('<p>x</p>');
    const segs = splitBlogBody(html);
    const cardIds = new Set(blogCardProductIds([], blogEmbedIds(segs)));
    const slotted = withCardSlots(segs, cardIds);
    expect(slotted.filter((s) => s.kind === 'product')).toHaveLength(12);
    const tail = slotted[slotted.length - 1]!;
    expect(tail.kind).toBe('html');
    expect(tail.kind === 'html' && tail.html).toContain(`product:${ID(14)}`);
    expect(tail.kind === 'html' && tail.html).toContain(`product:${ID(13)}`);
  });

  it('the same product embedded twice keeps both cards', () => {
    const segs = splitBlogBody(`${embed(ID(1))}<p>x</p>${embed(ID(1))}`);
    expect(blogEmbedIds(segs)).toEqual([ID(1)]);
    expect(withCardSlots(segs, new Set([ID(1)])).filter((s) => s.kind === 'product')).toHaveLength(2);
  });
});
