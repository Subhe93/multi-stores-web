'use client';

// The request basket page (store app `catalog_quote`, phase 6): the lines
// grouped by model with the names and prices of the server preview, then the
// contact form. Nothing here is priced in the browser: a quantity band shows
// as the server applied it (unit price, listed price, band label).

import { useRouter } from 'next/navigation';
import { useMarket } from '@/hooks/useMarket';
import { useHydrated } from '@/hooks/useHydrated';
import { formatPrice } from '@/lib/format';
import type { QuoteSubmitAnswer } from '@/lib/quoteRequest/api';
import { formatPct, isBanded, sharedBand } from '@/lib/quoteRequest/bands';
import { QUOTE_BASKET_MAX_QTY, useQuoteBasket } from '@/lib/quoteRequest/basketStore';
import { cleanQuoteNumber } from '@/lib/quoteRequest/form';
import type { CatalogQuoteSettings } from '@/lib/quoteRequest/settings';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';
import { groupByProduct, lineDetail } from './lineText';
import { QuantityField } from './QuantityField';
import { QuoteRequestForm } from './QuoteRequestForm';
import { useQuotePreview } from './useQuotePreview';

export function RequestBasketPage({
  storeId,
  storeSlug,
  locale,
  settings,
  labels,
  linkPrefix,
  vatNote,
}: {
  storeId: string;
  storeSlug: string;
  locale: string;
  settings: CatalogQuoteSettings;
  labels: Pick<QuoteLabels, 'basket' | 'form' | 'errors'>;
  /** Locale / path prefix of the store's links. */
  linkPrefix: string;
  /** "excl. VAT" / "incl. VAT" after the store's tax setting; null = no note. */
  vatNote: string | null;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const market = useMarket();
  const basket = useQuoteBasket(storeId);
  const preview = useQuotePreview(storeSlug, basket.lines, { locale, marketKey: market?.key });
  const t = labels.basket;

  const sent = (answer: QuoteSubmitAnswer) => {
    const number = cleanQuoteNumber(answer.number);
    // An answer without a number is a post the server dropped as automated
    // (the hidden field was filled). Should a form filler of a real person
    // ever cause that, the lines are still there to send again.
    if (number) basket.clear();
    router.push(`${linkPrefix}/request/sent${number ? `?number=${encodeURIComponent(number)}` : ''}`);
  };

  const heading = (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold text-gray-900">{t.title}</h1>
      <p className="mt-2 text-sm text-gray-600">{t.intro}</p>
    </header>
  );

  // The basket lives in the browser: the server render and the hydration
  // render show the loading line, never a wrong "empty".
  if (!hydrated) {
    return (
      <div data-quote-basket="">
        {heading}
        <p role="status" className="text-sm text-gray-600">
          {t.loading}
        </p>
      </div>
    );
  }

  if (basket.lines.length === 0) {
    return (
      <div data-quote-basket="">
        {heading}
        <p className="text-sm text-gray-700">{t.empty}</p>
        <a
          href={`${linkPrefix}/products`}
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl border border-gray-300 px-5 text-sm font-medium text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40"
        >
          {t.browse}
        </a>
      </div>
    );
  }

  const data = preview.data;
  const currency = data?.currency;
  const quantityOf = new Map(basket.lines.map((l) => [l.variant_id, l.quantity]));
  // Only lines still in the basket (an answer may be one change behind).
  const priced = (data?.lines ?? []).filter((line) => quantityOf.has(line.variant_id));
  const groups = groupByProduct(priced);
  const unavailable = (data?.unavailable ?? []).filter((id) => quantityOf.has(id));
  const money = (amount: number) => formatPrice(amount, currency, locale);
  // One band for the whole request (scope `basket`), else one per model.
  const requestBand = sharedBand(priced);
  const bandText = (band: { label: string; pct: number }) => fill(t.band, { label: band.label, pct: formatPct(band.pct, locale) });

  return (
    <div data-quote-basket="">
      {heading}

      {preview.failed && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {/* "Too large" is not cured by a retry: say what to change instead. */}
          <span>{preview.tooLarge ? labels.errors.limit : t.previewError}</span>
          {!preview.tooLarge && (
            <button type="button" onClick={preview.retry} className="rounded font-medium underline focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
              {t.retry}
            </button>
          )}
        </div>
      )}

      {unavailable.length > 0 && (
        <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-quote-unavailable="">
          <p className="font-medium">{t.unavailableTitle}</p>
          <p className="mt-1">{t.unavailableText}</p>
          <button
            type="button"
            onClick={() => basket.remove(unavailable)}
            className="mt-2 rounded font-medium underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            {t.removeUnavailable}
          </button>
        </div>
      )}

      <section aria-label={t.items} className="mb-8">
        {!data && preview.loading && (
          <p role="status" className="text-sm text-gray-600">
            {t.loading}
          </p>
        )}
        <div className="space-y-6">
          {groups.map((group) => {
            const groupBand = requestBand ? null : sharedBand(group.lines);
            return (
              <div key={group.product_id} className="rounded-xl border border-gray-200" data-quote-group="">
                <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
                  {group.title}
                  {groupBand && (
                    <span className="mt-1 block text-xs font-medium text-gray-600" data-quote-band="group">
                      {bandText(groupBand)}
                    </span>
                  )}
                </h2>
                <ul className="divide-y divide-gray-100">
                  {group.lines.map((line) => {
                    const detail = lineDetail(line);
                    const name = detail ? `${line.title} – ${detail}` : line.title;
                    return (
                      <li key={line.variant_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-quote-line="">
                        <div className="min-w-0 flex-1 basis-48">
                          <p className="text-sm font-medium text-gray-900">{detail || line.title}</p>
                          {line.supplier_ref && <p className="text-xs text-gray-500">{fill(t.article, { ref: line.supplier_ref })}</p>}
                        </div>
                        <QuantityField
                          value={quantityOf.get(line.variant_id) ?? line.quantity}
                          max={QUOTE_BASKET_MAX_QTY}
                          label={fill(t.quantityOf, { title: name })}
                          onCommit={(quantity) => basket.setQuantity(line.variant_id, quantity)}
                          className="h-10 w-24 rounded-lg border border-gray-300 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-gray-900/30"
                        />
                        <dl className="flex gap-6 text-sm tabular-nums">
                          <div>
                            <dt className="text-xs text-gray-500">{t.unitPrice}</dt>
                            <dd className="text-gray-900">
                              <span data-quote-unit="">{money(line.unit_price)}</span>
                              {isBanded(line) && (
                                <>
                                  <span className="sr-only">{fill(t.listPrice, { price: money(line.list_unit_price) })}</span>
                                  <s aria-hidden="true" className="ms-1.5 text-xs text-gray-500" data-quote-list="">
                                    {money(line.list_unit_price)}
                                  </s>
                                </>
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-gray-500">{t.lineTotal}</dt>
                            <dd className="font-medium text-gray-900">{money(line.line_total)}</dd>
                          </div>
                        </dl>
                        <button
                          type="button"
                          onClick={() => basket.remove(line.variant_id)}
                          aria-label={fill(t.removeOf, { title: name })}
                          className="rounded text-sm text-gray-500 underline hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40"
                        >
                          {t.remove}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        <dl className="mt-6 space-y-1 text-sm" aria-live="polite" data-quote-totals="">
          <div className="flex justify-between">
            <dt className="text-gray-600">{t.totalPieces}</dt>
            <dd className="font-medium tabular-nums text-gray-900">{data ? data.total_pieces : basket.totalPieces}</dd>
          </div>
          {data && requestBand && (
            <div className="flex justify-between" data-quote-band="request">
              <dt className="sr-only">{t.bandLabel}</dt>
              <dd className="font-medium text-gray-900">{bandText(requestBand)}</dd>
            </div>
          )}
          {data && (
            <div className="flex justify-between">
              <dt className="text-gray-600">
                {t.estimatedTotal}
                {vatNote ? ` (${vatNote})` : ''}
              </dt>
              <dd className="text-base font-semibold tabular-nums text-gray-900">{money(data.estimated_total)}</dd>
            </div>
          )}
        </dl>
        <p className="mt-2 text-xs text-gray-500">{t.estimateNote}</p>
      </section>

      <QuoteRequestForm
        storeSlug={storeSlug}
        locale={locale}
        settings={settings}
        labels={{ form: labels.form, errors: labels.errors }}
        privacyHref={`${linkPrefix}${settings.privacy_path}`}
        lines={basket.lines}
        blocked={unavailable.length > 0}
        onUnavailable={preview.retry}
        onSent={sent}
      />
    </div>
  );
}
