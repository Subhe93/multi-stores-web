'use client';

// Request-basket button of the catalog header (store app `catalog_quote`):
// the pieces in the visitor's request as a live count, and the way to the
// request (the phase 6 drawer, loaded on its first opening, or the basket
// page). It is not a cart button: it never reads the cart and never links to
// it. On the server and before hydration the count is absent, so the HTML is
// the same for every visitor.

import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { useStoreApp } from '@/hooks/useStoreApps';
import { useQuoteBasket } from '@/lib/quoteRequest/basketStore';
import { useQuoteStoreKey } from '@/lib/quoteRequest/storeKey';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';

const RequestBasketDrawer = dynamic(() => import('../RequestBasketDrawer').then((m) => m.RequestBasketDrawer), { ssr: false });

/** Counts above this are shown as "999+". */
export const BASKET_COUNT_CAP = 999;

export interface CatalogBasketButtonProps {
  storeSlug: string;
  locale: string;
  /** The basket page of the store (`/request/basket`, with the locale prefix). */
  basketHref: string;
  action: 'drawer' | 'page';
  /** Badge colours: the header accent and a readable text colour on it. */
  accent: string;
  onAccent: string;
  labels: { header: QuoteLabels['header']; drawer: QuoteLabels['drawer'] };
}

export function CatalogBasketButton(props: CatalogBasketButtonProps) {
  const app = useStoreApp('catalog_quote');
  if (!app) return null;
  return <BasketButton {...props} />;
}

function BasketButton({ storeSlug, locale, basketHref, action, accent, onAccent, labels }: CatalogBasketButtonProps) {
  const storeKey = useQuoteStoreKey(storeSlug);
  const { totalPieces } = useQuoteBasket(storeKey);
  const [open, setOpen] = useState(false);
  // The drawer is mounted on its first opening and then kept.
  const [mounted, setMounted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  const name = totalPieces > 0 ? fill(labels.header.basketCount, { count: totalPieces }) : labels.header.basket;
  const inner = (
    <>
      <ClipboardList className="size-5" aria-hidden="true" />
      <span className="hidden lg:inline text-sm font-medium" aria-hidden="true">
        {labels.header.basket}
      </span>
      {totalPieces > 0 ? (
        <span
          data-catalog-basket-count=""
          aria-hidden="true"
          dir="ltr"
          className="absolute -top-0.5 -end-0.5 min-w-[16px] h-[16px] px-1 flex items-center justify-center text-[9px] font-bold rounded-full leading-none"
          style={{ backgroundColor: accent, color: onAccent }}
        >
          {totalPieces > BASKET_COUNT_CAP ? `${BASKET_COUNT_CAP}+` : totalPieces}
        </span>
      ) : null}
    </>
  );
  const className = 'relative shrink-0 inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 hover:bg-black/5 transition';

  if (action === 'page') {
    return (
      <Link prefetch={false} href={basketHref} aria-label={name} className={className} data-catalog-basket="">
        {inner}
      </Link>
    );
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={name}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        className={className}
        data-catalog-basket=""
      >
        {inner}
      </button>
      {mounted ? (
        <RequestBasketDrawer
          open={open}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
          storeId={storeKey}
          storeSlug={storeSlug}
          locale={locale}
          basketHref={basketHref}
          labels={labels.drawer}
        />
      ) : null}
    </>
  );
}
