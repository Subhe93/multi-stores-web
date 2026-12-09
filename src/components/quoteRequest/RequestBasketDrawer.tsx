'use client';

// Request basket drawer (store app `catalog_quote`, phase 6): the lines with
// their server prices (with the quantity band the server applied), quantity
// edit, remove, totals and the link to the basket page. Loaded on its first opening (next/dynamic in the bar).
//
// A modal dialog: focus moves in, Tab stays inside, Escape and the backdrop
// close it, and the opener gets the focus back (done by the caller). Rendered
// into <body> so no transformed ancestor of the page can clip it.

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useMarket } from '@/hooks/useMarket';
import { formatPrice } from '@/lib/format';
import { formatPct, isBanded, sharedBand } from '@/lib/quoteRequest/bands';
import { QUOTE_BASKET_MAX_QTY, useQuoteBasket } from '@/lib/quoteRequest/basketStore';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';
import { lineDetail } from './lineText';
import { QuantityField } from './QuantityField';
import { useQuotePreview } from './useQuotePreview';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

export function RequestBasketDrawer({
  open,
  onClose,
  storeId,
  storeSlug,
  locale,
  basketHref,
  labels,
}: {
  open: boolean;
  onClose: () => void;
  storeId: string;
  storeSlug: string;
  locale: string;
  basketHref: string;
  labels: QuoteLabels['drawer'];
}) {
  const uid = useId();
  const basket = useQuoteBasket(storeId);
  const market = useMarket();
  const preview = useQuotePreview(storeSlug, basket.lines, { locale, marketKey: market?.key, enabled: open });
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const rtl = locale === 'ar';
  const byVariant = new Map((preview.data?.lines ?? []).map((line) => [line.variant_id, line]));
  const unavailable = new Set(preview.data?.unavailable ?? []);
  const currency = preview.data?.currency;
  // Shown only when every line of the request is in the same band.
  const band = sharedBand((preview.data?.lines ?? []).filter((line) => !unavailable.has(line.variant_id)));

  return createPortal(
    <div className="fixed inset-0 z-[70]" dir={rtl ? 'rtl' : 'ltr'} lang={locale} data-quote-drawer="">
      <div className="absolute inset-0 bg-black/40" aria-hidden="true" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        className="absolute inset-y-0 end-0 flex w-full max-w-md flex-col bg-white text-gray-900 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <h2 id={`${uid}-title`} className="text-base font-semibold">
            {labels.title}
          </h2>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label={labels.close}
            className="inline-flex size-10 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {basket.lines.length === 0 ? (
            <p className="text-sm text-gray-600">{labels.empty}</p>
          ) : (
            <>
              {preview.failed && (
                <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {labels.previewError}
                </p>
              )}
              {!preview.data && preview.loading && (
                <p role="status" className="text-sm text-gray-600">
                  {labels.loading}
                </p>
              )}
              <ul className="divide-y divide-gray-100">
                {basket.lines.map((line) => {
                  const priced = byVariant.get(line.variant_id);
                  const gone = unavailable.has(line.variant_id);
                  // Until the first answer there is no name to show yet.
                  if (!priced && !gone) return null;
                  const title = priced?.title ?? labels.unavailable;
                  const detail = priced ? lineDetail(priced) : '';
                  return (
                    <li key={line.variant_id} className="flex gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{title}</p>
                        {detail && <p className="truncate text-xs text-gray-500">{detail}</p>}
                        {gone && priced && <p className="text-xs text-red-600">{labels.unavailable}</p>}
                        {priced && !gone && (
                          <p className="mt-1 text-xs text-gray-600 tabular-nums">
                            {isBanded(priced) && (
                              <>
                                <span data-quote-unit="">{formatPrice(priced.unit_price, currency, locale)}</span>
                                <span className="sr-only">{fill(labels.listPrice, { price: formatPrice(priced.list_unit_price, currency, locale) })}</span>
                                <s aria-hidden="true" className="mx-1.5 text-gray-400" data-quote-list="">
                                  {formatPrice(priced.list_unit_price, currency, locale)}
                                </s>
                              </>
                            )}
                            <span data-quote-line-total="">{formatPrice(priced.line_total, currency, locale)}</span>
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {!gone && (
                          <QuantityField
                            value={line.quantity}
                            max={QUOTE_BASKET_MAX_QTY}
                            label={fill(labels.quantityOf, { title })}
                            onCommit={(quantity) => basket.setQuantity(line.variant_id, quantity)}
                            className="h-9 w-20 rounded-lg border border-gray-300 px-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-gray-900/30"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => basket.remove(line.variant_id)}
                          aria-label={fill(labels.removeOf, { title })}
                          className="rounded text-xs text-gray-500 underline hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40"
                        >
                          {labels.remove}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <div className="border-t border-gray-200 px-5 py-4">
          <dl className="space-y-1 text-sm" aria-live="polite">
            <div className="flex justify-between">
              <dt className="text-gray-600">{labels.totalPieces}</dt>
              <dd className="font-medium tabular-nums">{basket.totalPieces}</dd>
            </div>
            {preview.data && band && (
              <div className="flex justify-between" data-quote-band="request">
                <dt className="sr-only">{labels.bandLabel}</dt>
                <dd className="font-medium">{fill(labels.band, { label: band.label, pct: formatPct(band.pct, locale) })}</dd>
              </div>
            )}
            {preview.data && (
              <div className="flex justify-between">
                <dt className="text-gray-600">{labels.estimatedTotal}</dt>
                <dd className="font-semibold tabular-nums">{formatPrice(preview.data.estimated_total, currency, locale)}</dd>
              </div>
            )}
          </dl>
          <p className="mt-2 text-xs text-gray-500">{labels.estimateNote}</p>
          {/* A plain link: the basket page reads the same stored basket. */}
          <a
            href={basketHref}
            data-on-primary=""
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-5 text-sm font-semibold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 focus-visible:ring-offset-2"
            style={{ backgroundColor: 'var(--store-primary, #111)', color: 'var(--store-primary-contrast, #fff)' }}
          >
            {labels.toBasket}
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
