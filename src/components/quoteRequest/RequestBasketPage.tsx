'use client';

// The request basket page (store app `catalog_quote`, phase 6): the lines
// grouped by model with the names and prices of the server preview, then the
// contact form. Nothing here is priced in the browser: a quantity band shows
// as the server applied it (unit price, listed price, band label).
//
// Colours come from the store theme (`--theme-colors-*`, with neutral
// fallbacks), mapped once onto local `--qb-*` variables on the root element.

import type { CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { useMarket } from '@/hooks/useMarket';
import { useHydrated } from '@/hooks/useHydrated';
import { resolveMediaUrl } from '@/lib/api';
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

/** Theme tokens of the page, with the neutral defaults of a store without a theme. */
const THEME_VARS = {
  '--qb-ink': 'var(--theme-colors-text, #111827)',
  '--qb-muted': 'var(--theme-colors-muted, #4b5563)',
  '--qb-line': 'var(--theme-colors-border, #e5e7eb)',
  '--qb-surface': 'var(--theme-colors-surface, #f9fafb)',
  '--qb-paper': 'var(--theme-colors-background, #fff)',
  '--qb-accent': 'var(--theme-colors-primary, var(--store-primary, #111827))',
  '--qb-radius': 'var(--theme-radius-md, 0.75rem)',
} as CSSProperties;

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-(--qb-accent)';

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
      <h1 className="text-2xl font-semibold text-(--qb-ink)">{t.title}</h1>
      <p className="mt-2 text-sm text-(--qb-muted)">{t.intro}</p>
    </header>
  );

  // The basket lives in the browser: the server render and the hydration
  // render show the loading line, never a wrong "empty".
  if (!hydrated) {
    return (
      <div data-quote-basket="" style={THEME_VARS}>
        {heading}
        <p role="status" className="text-sm text-(--qb-muted)">
          {t.loading}
        </p>
      </div>
    );
  }

  if (basket.lines.length === 0) {
    return (
      <div data-quote-basket="" style={THEME_VARS}>
        {heading}
        <p className="text-sm text-(--qb-ink)">{t.empty}</p>
        <a
          href={`${linkPrefix}/products`}
          className={`mt-4 inline-flex min-h-11 items-center justify-center rounded-(--qb-radius) border border-(--qb-line) px-5 text-sm font-medium text-(--qb-ink) hover:bg-(--qb-surface) ${FOCUS_RING}`}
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
  // A failed price read must not hide the visitor's lines: those without a
  // (stale) server answer are listed by position with quantity and remove.
  const pricedIds = new Set(priced.map((line) => line.variant_id));
  const unavailableIds = new Set(unavailable);
  const unpriced = preview.failed
    ? basket.lines.flatMap((line, index) =>
        pricedIds.has(line.variant_id) || unavailableIds.has(line.variant_id) ? [] : [{ line, n: index + 1 }],
      )
    : [];
  const productHref = (slug: string | null) => (slug ? `${linkPrefix}/products/${encodeURIComponent(slug)}` : null);
  const quantityClass = 'h-10 w-24 rounded-lg border border-(--qb-line) bg-(--qb-paper) px-3 text-sm tabular-nums text-(--qb-ink) focus:outline-none focus:ring-2 focus:ring-(--qb-accent)';
  const removeClass = `rounded text-sm text-(--qb-muted) underline hover:text-(--qb-ink) ${FOCUS_RING}`;
  const howItWorks = (
    <aside aria-labelledby="quote-how-title" className="mb-8 rounded-(--qb-radius) border border-(--qb-line) bg-(--qb-surface) px-4 py-4" data-quote-how="">
      <h2 id="quote-how-title" className="text-base font-semibold text-(--qb-ink)">
        {t.howTitle}
      </h2>
      <ol className="mt-3 grid gap-3 text-sm text-(--qb-ink) sm:grid-cols-3">
        {[t.howStep1, t.howStep2, t.howStep3].map((step, index) => (
          <li key={index} className="flex gap-3">
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-full border border-(--qb-accent) text-xs font-semibold text-(--qb-accent)"
            >
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </aside>
  );

  return (
    <div data-quote-basket="" style={THEME_VARS}>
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
          <p role="status" className="text-sm text-(--qb-muted)">
            {t.loading}
          </p>
        )}
        <div className="space-y-6">
          {groups.map((group) => {
            const groupBand = requestBand ? null : sharedBand(group.lines);
            const image = group.lines.find((line) => line.image_url)?.image_url ?? null;
            const href = productHref(group.lines.find((line) => line.product_slug)?.product_slug ?? null);
            return (
              <div key={group.product_id} className="rounded-(--qb-radius) border border-(--qb-line) bg-(--qb-paper)" data-quote-group="">
                <div className="flex items-center gap-3 border-b border-(--qb-line) px-4 py-3">
                  {image && (
                    <img
                      src={resolveMediaUrl(image)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      width={56}
                      height={56}
                      className="size-14 shrink-0 rounded-lg border border-(--qb-line) bg-(--qb-surface) object-contain"
                      data-quote-thumb=""
                    />
                  )}
                  <h2 className="min-w-0 text-base font-semibold text-(--qb-ink)">
                    {href ? (
                      <a href={href} className={`rounded underline-offset-2 hover:underline ${FOCUS_RING}`} data-quote-product-link="">
                        {group.title}
                      </a>
                    ) : (
                      group.title
                    )}
                    {groupBand && (
                      <span className="mt-1 block text-xs font-medium text-(--qb-muted)" data-quote-band="group">
                        {bandText(groupBand)}
                      </span>
                    )}
                  </h2>
                </div>
                <ul className="divide-y divide-(--qb-line)">
                  {group.lines.map((line) => {
                    const detail = lineDetail(line);
                    const name = detail ? `${line.title} – ${detail}` : line.title;
                    return (
                      <li key={line.variant_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-quote-line="">
                        <div className="min-w-0 flex-1 basis-48">
                          <p className="text-sm font-medium text-(--qb-ink)">{detail || line.title}</p>
                          {line.supplier_ref && <p className="text-xs text-(--qb-muted)">{fill(t.article, { ref: line.supplier_ref })}</p>}
                        </div>
                        <QuantityField
                          value={quantityOf.get(line.variant_id) ?? line.quantity}
                          max={QUOTE_BASKET_MAX_QTY}
                          label={fill(t.quantityOf, { title: name })}
                          onCommit={(quantity) => basket.setQuantity(line.variant_id, quantity)}
                          className={quantityClass}
                        />
                        <dl className="flex gap-6 text-sm tabular-nums">
                          <div>
                            <dt className="text-xs text-(--qb-muted)">{t.unitPrice}</dt>
                            <dd className="text-(--qb-ink)">
                              <span data-quote-unit="">{money(line.unit_price)}</span>
                              {isBanded(line) && (
                                <>
                                  <span className="sr-only">{fill(t.listPrice, { price: money(line.list_unit_price) })}</span>
                                  <s aria-hidden="true" className="ms-1.5 text-xs text-(--qb-muted)" data-quote-list="">
                                    {money(line.list_unit_price)}
                                  </s>
                                </>
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-(--qb-muted)">{t.lineTotal}</dt>
                            <dd className="font-medium text-(--qb-ink)">{money(line.line_total)}</dd>
                          </div>
                        </dl>
                        <button
                          type="button"
                          onClick={() => basket.remove(line.variant_id)}
                          aria-label={fill(t.removeOf, { title: name })}
                          className={removeClass}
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
          {unpriced.length > 0 && (
            <div className="rounded-(--qb-radius) border border-(--qb-line) bg-(--qb-paper)" data-quote-unpriced="">
              <h2 className="border-b border-(--qb-line) px-4 py-3 text-base font-semibold text-(--qb-ink)">{t.unpricedTitle}</h2>
              <ul className="divide-y divide-(--qb-line)">
                {unpriced.map(({ line, n }) => {
                  const name = fill(t.unpricedItem, { n });
                  return (
                    <li key={line.variant_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-quote-line="">
                      <p className="min-w-0 flex-1 basis-48 text-sm font-medium text-(--qb-ink)">{name}</p>
                      <QuantityField
                        value={line.quantity}
                        max={QUOTE_BASKET_MAX_QTY}
                        label={fill(t.quantityOf, { title: name })}
                        onCommit={(quantity) => basket.setQuantity(line.variant_id, quantity)}
                        className={quantityClass}
                      />
                      <button type="button" onClick={() => basket.remove(line.variant_id)} aria-label={fill(t.removeOf, { title: name })} className={removeClass}>
                        {t.remove}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <dl className="mt-6 space-y-1 text-sm" aria-live="polite" data-quote-totals="">
          <div className="flex justify-between">
            <dt className="text-(--qb-muted)">{t.totalPieces}</dt>
            <dd className="font-medium tabular-nums text-(--qb-ink)">{data ? data.total_pieces : basket.totalPieces}</dd>
          </div>
          {data && requestBand && (
            <div className="flex justify-between" data-quote-band="request">
              <dt className="sr-only">{t.bandLabel}</dt>
              <dd className="font-medium text-(--qb-ink)">{bandText(requestBand)}</dd>
            </div>
          )}
          {data && (
            <div className="flex justify-between">
              <dt className="text-(--qb-muted)">
                {t.estimatedTotal}
                {vatNote ? ` (${vatNote})` : ''}
              </dt>
              <dd className="text-base font-semibold tabular-nums text-(--qb-ink)">{money(data.estimated_total)}</dd>
            </div>
          )}
        </dl>
        <p className="mt-2 text-xs text-(--qb-muted)">{t.estimateNote}</p>
      </section>

      {howItWorks}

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
