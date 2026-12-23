'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AlertCircle } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';

interface IncompleteLine {
  title?: string;
  name?: string;
  personalizationIncomplete?: boolean;
}

/**
 * Why checkout is blocked while a hand-off line still lacks required
 * personalization (QShot): names the products. `cartLink` adds a link to
 * the cart page, where the form is (the drawer shows no form).
 */
export function IncompleteLinesHint({
  items,
  cartLink = false,
  onNavigate,
}: {
  items: readonly IncompleteLine[];
  cartLink?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('cart.completeLine');
  const lp = useLocalePath();
  const flagged = items.filter((i) => i.personalizationIncomplete === true);
  if (flagged.length === 0) return null;
  const titles = Array.from(
    new Set(flagged.map((i) => i.title || i.name).filter((s): s is string => Boolean(s))),
  );
  return (
    <div role="status" className="flex items-start gap-1.5 text-xs text-amber-800" data-testid="incomplete-lines-hint">
      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      <p className="text-start">
        {titles.length > 0 ? t('checkoutBlocked', { products: titles.join(', ') }) : t('checkoutBlockedGeneric')}
        {cartLink && (
          <>
            {' '}
            <Link href={lp('/cart')} onClick={onNavigate} className="font-medium underline underline-offset-2 hover:opacity-80">
              {t('openCart')}
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
