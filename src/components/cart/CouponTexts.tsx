'use client';

import { useLocale } from 'next-intl';
import { useStorePrimaryLocale } from '@/hooks/useStorePrimaryLocale';
import { couponTexts, type CouponTexts, type CouponTranslation } from '@/lib/couponTexts';

// Coupon name and description next to the code (M182b). The texts are the
// store owner's plain text: always rendered as text nodes. A coupon without
// texts renders exactly what the surface rendered before. dir="auto": the
// text may come from a fallback row written in the other script direction.
// The title wraps under a long code instead of being squeezed to an ellipsis.

/** Title / description of a coupon for the current storefront locale. */
export function useCouponTexts(
  code: string | null | undefined,
  translations: readonly CouponTranslation[] | null | undefined,
): CouponTexts {
  const locale = useLocale();
  const primaryLocale = useStorePrimaryLocale();
  return couponTexts(translations, code, locale, primaryLocale);
}

/** Small muted description line (at most three lines). */
export function CouponDescription({ text, className = 'text-gray-600' }: { text: string; className?: string }) {
  return (
    <p dir="auto" className={`text-xs font-normal line-clamp-3 break-words ${className}`} data-testid="coupon-description">
      {text}
    </p>
  );
}

/**
 * Label of the green coupon chip (cart page, checkout order summary): the
 * code, the title next to it on one line and the description under them.
 */
export function CouponChipLabel({
  code,
  translations,
}: {
  code: string;
  translations?: readonly CouponTranslation[] | null;
}) {
  const { title, description } = useCouponTexts(code, translations);
  if (!title && !description) return <span className="text-sm font-medium text-green-700">{code}</span>;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
        <span className="text-sm font-medium text-green-700 shrink-0">{code}</span>
        {title && (
          <span dir="auto" className="text-sm text-green-700 truncate max-w-full" title={title} data-testid="coupon-title">
            {title}
          </span>
        )}
      </div>
      {description && <CouponDescription text={description} />}
    </div>
  );
}
