'use client';

// Product card inside a post body (M184, D8, D9, 6.3): live price (market
// aware, tax display of the store), compare-at price, image and a "View
// product" link to its canonical slug. The image is decorative (`alt=""`):
// the product name is right next to it. No Product JSON-LD.

import Link from 'next/link';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { intlLocale } from '@/lib/intlLocale';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';

export function BlogProductEmbed({
  product,
  href,
  currency,
  locale,
  viewLabel,
}: {
  product: PickedProduct;
  /** Localized product URL. */
  href: string;
  currency: string;
  locale: string;
  viewLabel: string;
}) {
  const display = useDisplayPrice();
  const cur = product.currency || currency;
  const fmt = (amount: number) => {
    try {
      return new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: cur }).format(display(amount, null, cur).amount);
    } catch {
      return String(amount);
    }
  };
  const price = typeof product.price === 'number' ? fmt(product.price) : null;
  const compare = typeof product.compareAt === 'number' && typeof product.price === 'number' && product.compareAt > product.price ? fmt(product.compareAt) : null;
  return (
    <aside className="not-prose my-8 flex items-center gap-4 rounded-lg border border-gray-200 p-4" data-blog-product-embed="">
      {product.image && (
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md bg-gray-100">
          <StoreImage src={resolveMediaUrl(product.image)} alt="" fill className="object-cover" sizes="96px" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold leading-snug">{product.title}</p>
        {price && (
          <p className="text-sm">
            <span className="font-medium">{price}</span>
            {compare && <s className="ms-2 text-gray-500">{compare}</s>}
          </p>
        )}
        <p>
          <Link href={href} className="text-sm font-medium underline underline-offset-4 hover:no-underline">
            {viewLabel}
            <span className="sr-only">: {product.title}</span>
          </Link>
        </p>
      </div>
    </aside>
  );
}
