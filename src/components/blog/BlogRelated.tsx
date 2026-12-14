// Related products and related posts under a post (M184 6.3; M185 5.3).
// Products use the store's product card (StoreProductCard: classic card or
// the enhanced card of the store settings), so their price format is the
// one of every product grid of the store (D7). No `card` extras (swatches,
// quick add): the blog reads single products, not the card listing.

import { StoreProductCard } from '@/components/product/card/StoreProductCard';
import { encodeUrlPath } from '@/lib/slugRoute';
import { resolveMediaUrl } from '@/lib/api';
import type { BlogCardProduct } from '@/lib/blog/templateTypes';
import type { PublicPostCard } from '@/lib/blog/types';
import { BlogPostCard, type BlogCardLabels } from './BlogPostCard';
import { cx, ui } from './ui';

function SectionHeading({ id, children }: { id: string; children: string }) {
  return (
    <div className="mb-6 flex items-center gap-4">
      <h2 id={id} className={cx('shrink-0 font-[family-name:var(--theme-font-heading)] text-2xl [font-weight:var(--theme-weight-heading,700)]', ui.text)}>
        {children}
      </h2>
      <span aria-hidden="true" className={cx('h-px flex-1 border-t', ui.border)} />
    </div>
  );
}

export function BlogRelatedProducts({
  ids,
  products,
  lp,
  currency,
  heading,
  withSidebar = false,
}: {
  ids: readonly string[];
  products: Readonly<Record<string, BlogCardProduct>>;
  lp: string;
  currency: string;
  heading: string;
  /** Beside the sidebar the main column is narrower: fewer columns. */
  withSidebar?: boolean;
}) {
  const list = ids.map((id) => products[id.toLowerCase()]).filter((p): p is BlogCardProduct => Boolean(p));
  if (list.length === 0) return null;
  return (
    <section aria-labelledby="blog-related-products" className="mt-16" data-blog-related-products="">
      <SectionHeading id="blog-related-products">{heading}</SectionHeading>
      <ul className={cx('grid grid-cols-2 gap-4', withSidebar ? 'md:grid-cols-3 xl:grid-cols-4' : 'md:grid-cols-4')}>
        {list.map((p) => (
          <li key={p.id}>
            <StoreProductCard
              title={p.title}
              href={`${lp}${encodeUrlPath(p.url)}`}
              price={p.price ?? 0}
              {...(p.compareAt ? { comparePrice: p.compareAt } : null)}
              {...(p.image ? { imageUrl: resolveMediaUrl(p.image) } : null)}
              currency={p.currency || currency}
              taxRateBp={p.taxRateBp}
              productId={p.id}
              productSlug={p.slug}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BlogRelatedPosts({
  posts,
  lp,
  locale,
  heading,
  labels,
  showReadingTime,
  withSidebar = false,
}: {
  posts: readonly PublicPostCard[];
  lp: string;
  locale: string;
  heading: string;
  labels: BlogCardLabels;
  showReadingTime: boolean;
  withSidebar?: boolean;
}) {
  if (posts.length === 0) return null;
  return (
    <section aria-labelledby="blog-related-posts" className="mt-16" data-blog-related-posts="">
      <SectionHeading id="blog-related-posts">{heading}</SectionHeading>
      <div className={cx('grid gap-8 sm:grid-cols-2', withSidebar ? 'lg:grid-cols-2 xl:grid-cols-3' : 'lg:grid-cols-3')}>
        {posts.map((p) => (
          <BlogPostCard
            key={p.id}
            post={p}
            lp={lp}
            locale={locale}
            labels={labels}
            headingLevel="h3"
            showReadingTime={showReadingTime}
            sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 400px"
          />
        ))}
      </div>
    </section>
  );
}
