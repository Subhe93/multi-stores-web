// Related products and related posts under a post (M184, 6.3).

import { ProductCard } from '@/components/product/ProductCard';
import { encodeUrlPath } from '@/lib/slugRoute';
import { resolveMediaUrl } from '@/lib/api';
import type { PublicPostCard } from '@/lib/blog/types';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';
import { BlogPostCard, type BlogCardLabels } from './BlogPostCard';

export function BlogRelatedProducts({
  ids,
  products,
  lp,
  currency,
  heading,
}: {
  ids: readonly string[];
  products: Readonly<Record<string, PickedProduct>>;
  lp: string;
  currency: string;
  heading: string;
}) {
  const list = ids.map((id) => products[id.toLowerCase()]).filter((p): p is PickedProduct => Boolean(p));
  if (list.length === 0) return null;
  return (
    <section aria-labelledby="blog-related-products" className="mt-12">
      <h2 id="blog-related-products" className="mb-4 text-xl font-semibold">
        {heading}
      </h2>
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {list.map((p) => (
          <li key={p.slug}>
            <ProductCard
              title={p.title}
              href={`${lp}${encodeUrlPath(p.url)}`}
              price={p.price ?? 0}
              {...(p.compareAt ? { comparePrice: p.compareAt } : null)}
              {...(p.image ? { imageUrl: resolveMediaUrl(p.image) } : null)}
              currency={p.currency || currency}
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
}: {
  posts: readonly PublicPostCard[];
  lp: string;
  locale: string;
  heading: string;
  labels: BlogCardLabels;
  showReadingTime: boolean;
}) {
  if (posts.length === 0) return null;
  return (
    <section aria-labelledby="blog-related-posts" className="mt-12">
      <h2 id="blog-related-posts" className="mb-4 text-xl font-semibold">
        {heading}
      </h2>
      <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((p) => (
          <BlogPostCard key={p.id} post={p} lp={lp} locale={locale} labels={labels} headingLevel="h3" showReadingTime={showReadingTime} />
        ))}
      </div>
    </section>
  );
}
