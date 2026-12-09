'use client';

// The minimal "add to request" bar of a product page (store app
// `catalog_quote`, phase 6). A variant select, a quantity and two buttons.
// It depends on no page state and no provider: the basket is a module store.
// The drawer's code is fetched on its first opening.

import { useId, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { cleanQuantity, QUOTE_BASKET_MAX_QTY, useQuoteBasket } from '@/lib/quoteRequest/basketStore';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';

const RequestBasketDrawer = dynamic(() => import('./RequestBasketDrawer').then((m) => m.RequestBasketDrawer), { ssr: false });

export interface RequestBarVariant {
  id: string;
  /** Option values and the listed price, already formatted on the server. */
  label: string;
}

const FIELD =
  'h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/30 focus:border-gray-500';

export function AddToRequestBar({
  storeId,
  storeSlug,
  productId,
  variants,
  locale,
  basketHref,
  labels,
}: {
  storeId: string;
  storeSlug: string;
  productId: string;
  variants: RequestBarVariant[];
  locale: string;
  basketHref: string;
  labels: Pick<QuoteLabels, 'bar' | 'drawer'>;
}) {
  const uid = useId();
  const basket = useQuoteBasket(storeId);
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Mounted on the first opening and kept, so closing can animate / refocus.
  const [drawerLoaded, setDrawerLoaded] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const t = labels.bar;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const count = cleanQuantity(quantity);
    if (count === null || !variantId) {
      setNotice({ kind: 'error', text: t.invalidQuantity });
      quantityInput.current?.focus();
      return;
    }
    const result = basket.add({ variant_id: variantId, product_id: productId, quantity: count });
    if (result.ok) setNotice({ kind: 'ok', text: t.added });
    else setNotice({ kind: 'error', text: result.reason === 'INVALID' ? t.invalidQuantity : t.linesLimit });
  };

  const openDrawer = () => {
    setDrawerLoaded(true);
    setDrawerOpen(true);
  };

  const invalid = notice?.kind === 'error';

  return (
    <section
      aria-label={t.title}
      data-quote-bar=""
      className="sticky bottom-0 z-30 mt-8 border-t border-gray-200 bg-white px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
    >
      <form onSubmit={submit} noValidate className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${uid}-variant`} className="mb-1 block text-xs font-medium text-gray-600">
            {t.variant}
          </label>
          <select id={`${uid}-variant`} value={variantId} onChange={(e) => setVariantId(e.target.value)} className={FIELD}>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:w-28">
          <label htmlFor={`${uid}-quantity`} className="mb-1 block text-xs font-medium text-gray-600">
            {t.quantity}
          </label>
          <input
            ref={quantityInput}
            id={`${uid}-quantity`}
            type="number"
            inputMode="numeric"
            min={1}
            max={QUOTE_BASKET_MAX_QTY}
            step={1}
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              if (notice) setNotice(null);
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={notice ? `${uid}-notice` : undefined}
            className={FIELD}
          />
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            data-on-primary=""
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-5 text-sm font-semibold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 focus-visible:ring-offset-2 sm:flex-none"
            style={{ backgroundColor: 'var(--store-primary, #111)', color: 'var(--store-primary-contrast, #fff)' }}
          >
            {t.add}
          </button>
          <button
            ref={openButton}
            type="button"
            onClick={openDrawer}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 focus-visible:ring-offset-2 sm:flex-none"
          >
            {fill(t.open, { count: basket.totalPieces })}
          </button>
        </div>
      </form>
      {/* Always in the DOM so a screen reader announces the change. */}
      <p
        id={`${uid}-notice`}
        role="status"
        aria-live="polite"
        className={`mx-auto max-w-5xl text-xs ${notice ? 'mt-2' : ''} ${invalid ? 'text-red-600' : 'text-gray-600'}`}
      >
        {notice?.text ?? ''}
      </p>
      {drawerLoaded && (
        <RequestBasketDrawer
          open={drawerOpen}
          onClose={() => {
            setDrawerOpen(false);
            openButton.current?.focus();
          }}
          storeId={storeId}
          storeSlug={storeSlug}
          locale={locale}
          basketHref={basketHref}
          labels={labels.drawer}
        />
      )}
    </section>
  );
}
