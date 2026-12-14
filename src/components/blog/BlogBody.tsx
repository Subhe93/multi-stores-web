// Post body (M184, D8, 6.3; typography M185 5.3): the sanitised HTML split
// at the product embeds. HTML pieces arrive already rewritten by the page
// (product references resolved, root-relative links prefixed, h2/h3 ids for
// the table of contents) and render through `RichHtml` (consent facades for
// video embeds) with the `blog-prose` typography of blog.css. Embeds with a
// loaded product become a card; an embed whose product is missing,
// unpublished or hidden in the market renders nothing (no dead link), or a
// dashed placeholder in the builder preview.

import { RichHtml } from '@/components/common/RichHtml';
import { encodeUrlPath } from '@/lib/slugRoute';
import type { BlogBodySegment } from '@/lib/blog/body';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';
import { BlogProductEmbed } from './BlogProductEmbed';
import { cx, ui } from './ui';

export const BLOG_PROSE_CLASS = 'blog-prose';

export function BlogBody({
  segments,
  products,
  storeSlug,
  lp,
  locale,
  currency,
  viewLabel,
  placeholder,
}: {
  segments: readonly BlogBodySegment[];
  products: Readonly<Record<string, PickedProduct & { taxRateBp?: number | null }>>;
  storeSlug: string;
  lp: string;
  locale: string;
  currency: string;
  viewLabel: string;
  /** Builder preview only: text of the placeholder shown for an embed without its product. */
  placeholder?: string;
}) {
  return (
    <div className="blog-body">
      {segments.map((seg, i) => {
        if (seg.kind === 'html') return <RichHtml key={`h-${i}`} className={BLOG_PROSE_CLASS} html={seg.html} storeSlug={storeSlug} />;
        const product = products[seg.id];
        if (!product) {
          if (!placeholder) return null;
          return (
            <div key={`p-${i}`} className={cx('my-8 border-2 border-dashed p-5 text-sm', ui.rlg, ui.border, ui.muted)} data-blog-product-placeholder="">
              {placeholder}
              {seg.label ? `: ${seg.label}` : ''}
            </div>
          );
        }
        return (
          <BlogProductEmbed
            key={`p-${i}`}
            product={product}
            href={`${lp}${encodeUrlPath(product.url)}`}
            currency={currency}
            locale={locale}
            viewLabel={viewLabel}
          />
        );
      })}
    </div>
  );
}
