// Post body (M184, D8, 6.3): the sanitised HTML split at the product embeds.
// HTML pieces arrive already rewritten by the page (product references
// resolved, root-relative links prefixed) and render through `RichHtml`
// (consent facades for video embeds). Embeds with a loaded product become a
// card; an embed whose product is missing, unpublished or hidden in the
// market renders nothing (no dead link).

import { RichHtml } from '@/components/common/RichHtml';
import { PRODUCT_PROSE_CLASS } from '@/lib/richHtml';
import { encodeUrlPath } from '@/lib/slugRoute';
import type { BlogBodySegment } from '@/lib/blog/body';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';
import { BlogProductEmbed } from './BlogProductEmbed';

export const BLOG_PROSE_CLASS = PRODUCT_PROSE_CLASS.replace('prose-sm', 'prose-base lg:prose-lg').replace('text-gray-600', 'text-gray-800');

export function BlogBody({
  segments,
  products,
  storeSlug,
  lp,
  locale,
  currency,
  viewLabel,
}: {
  segments: readonly BlogBodySegment[];
  products: Readonly<Record<string, PickedProduct>>;
  storeSlug: string;
  lp: string;
  locale: string;
  currency: string;
  viewLabel: string;
}) {
  return (
    <div className="blog-body">
      {segments.map((seg, i) => {
        if (seg.kind === 'html') return <RichHtml key={`h-${i}`} className={BLOG_PROSE_CLASS} html={seg.html} storeSlug={storeSlug} />;
        const product = products[seg.id];
        if (!product) return null;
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
