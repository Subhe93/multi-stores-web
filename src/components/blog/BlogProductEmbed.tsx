'use client';

// Product card inside a post body (M184, D8, D9, 6.3; redesigned M185 5.3):
// live price in the store's product card format (useCardPriceFormatter, the
// same string as the product cards under the post), compare-at price, image
// and a "View product" button to its canonical slug. The image is a second,
// non-focusable link and decorative (`alt=""`): the product name is right
// next to it. The title is a <p>, not a heading (it sits inside the body's
// outline). No Product JSON-LD.

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { useCardPriceFormatter } from '@/hooks/useCardPriceFormatter';
import type { PickedProduct } from '@/themes/creative/data/pickedProducts';
import { cx, ui } from './ui';

export function BlogProductEmbed({
  product,
  href,
  currency,
  viewLabel,
}: {
  product: PickedProduct & { taxRateBp?: number | null };
  /** Localized product URL. */
  href: string;
  currency: string;
  /** Page locale; the price follows the store card rule instead (kept for callers). */
  locale?: string;
  viewLabel: string;
}) {
  const fmt = useCardPriceFormatter();
  const cur = product.currency || currency;
  const tax = product.taxRateBp ?? null;
  const price = typeof product.price === 'number' ? fmt(product.price, cur, tax) : null;
  const compare =
    typeof product.compareAt === 'number' && typeof product.price === 'number' && product.compareAt > product.price ? fmt(product.compareAt, cur, tax) : null;
  return (
    <aside className={cx('blog-embed not-prose my-8 flex items-center gap-4 border p-4 sm:gap-5 sm:p-5', ui.rlg, ui.border, ui.bg)} data-blog-product-embed="">
      {product.image && (
        <Link href={href} tabIndex={-1} aria-hidden="true" className={cx('relative h-24 w-24 shrink-0 overflow-hidden sm:h-28 sm:w-28', ui.rmd, ui.surface)}>
          <StoreImage src={resolveMediaUrl(product.image)} alt="" fill className="object-cover" sizes="112px" />
        </Link>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <p className={cx('line-clamp-2 break-words text-base font-semibold leading-snug sm:text-lg', ui.text)}>{product.title}</p>
        {price && (
          <p className="mt-1 text-base font-semibold">
            <span className="blog-embed__price" data-blog-price="">
              {price}
            </span>
            {compare && <s className={cx('ms-2 text-sm font-normal', ui.muted)}>{compare}</s>}
          </p>
        )}
        <p className="mt-3">
          <Link
            href={href}
            className={cx('inline-flex h-11 items-center gap-1.5 whitespace-nowrap px-4 text-sm font-semibold', ui.rbtn, ui.primaryBg, ui.onPrimary, ui.focus)}
            data-on-primary=""
          >
            {viewLabel}
            <span className="sr-only">: {product.title}</span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Link>
        </p>
      </div>
    </aside>
  );
}
