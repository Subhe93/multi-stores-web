'use client';

import { useTranslations } from 'next-intl';
import { Info, X } from 'lucide-react';
import { useCart } from '@/hooks/useCart';

// Guest carts keep the unit price stored when a line was added. When the
// cart / checkout load probe finds the owner changed a price since, the
// lines are refreshed and this neutral notice says so; nothing otherwise.
export function PricesRefreshedNotice({ className = '' }: { className?: string }) {
  const t = useTranslations();
  const { pricesRefreshed, dismissPricesRefreshed } = useCart();
  if (!pricesRefreshed) return null;
  return (
    <div role="status" className={`flex items-center justify-between gap-3 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700 ${className}`}>
      <span className="flex items-center gap-2">
        <Info className="w-3.5 h-3.5 shrink-0" aria-hidden />
        <span>{t('cart.pricesRefreshed')}</span>
      </span>
      <button
        type="button"
        onClick={dismissPricesRefreshed}
        className="size-8 -me-2 flex items-center justify-center opacity-70 hover:opacity-100 transition-opacity"
        aria-label={t('cart.couponNoticeDismiss')}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
