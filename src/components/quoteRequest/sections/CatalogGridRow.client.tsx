'use client';

// One row of the size x quantity grid: size, unit price, stock and the
// quantity field. It subscribes to its own quantity only and keeps the typed
// text itself, so typing never waits for anything else on the page. Its
// props are primitives and stable objects: `memo` skips it unless the band
// changed its price.

import { memo, useCallback, useState, type KeyboardEvent } from 'react';
import { formatPrice } from '@/lib/format';
import { QUOTE_BASKET_MAX_QTY } from '@/lib/quoteRequest/basketStore';
import { leadingDigits, parseTypedQuantity, stockDisplay, type GridRow, type SupplierStockCell } from '@/lib/quoteRequest/gridModel';
import type { QuoteStockDisplay } from '@/lib/quoteRequest/settings';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';
import { useGridValue, type GridQuantityStore } from './gridStore';

export interface CatalogGridRowProps {
  row: GridRow;
  store: GridQuantityStore;
  /** Unit price in the active band; equal to the listed price without a band. */
  unitPrice: number;
  currency: string;
  locale: string;
  stockMode: QuoteStockDisplay;
  /**
   * On a store with the supplier app: the stock cell from the facts' stock
   * block (null = no cell). Undefined (no supplier app): the payload number
   * in `stockMode`, the phase 7 behaviour.
   */
  supplierStock?: SupplierStockCell | null;
  /** Article number of the variant, when the block shows them and one is known. */
  article?: string;
  /** Prefix of the element ids of this grid. */
  uid: string;
  /** Name of the colour the row belongs to ('' without a colour option). */
  colourLabel: string;
  labels: QuoteLabels['grid'];
  /** Told when a typed number was cut to the per-line limit. */
  onLimit: (hit: boolean) => void;
}

export function CatalogGridRowView({ row, store, unitPrice, currency, locale, stockMode, supplierStock, article, uid, colourLabel, labels, onLimit }: CatalogGridRowProps) {
  const select = useCallback((s: GridQuantityStore) => s.get(row.variantId), [row.variantId]);
  const stored = useGridValue(store, select);
  const [text, setText] = useState(stored > 0 ? String(stored) : '');
  // Follow a change made elsewhere (the fields are cleared after an add):
  // state adjusted during render, not in an effect.
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    if (parseTypedQuantity(text, QUOTE_BASKET_MAX_QTY) !== stored) setText(stored > 0 ? String(stored) : '');
  }

  const fieldId = `${uid}-q-${row.variantId}`;
  const infoId = `${uid}-i-${row.variantId}`;
  const priced = row.listPrice > 0;
  const banded = priced && unitPrice < row.listPrice;
  const stock = supplierStock === undefined ? stockDisplay(row.stock, stockMode) : supplierStock?.kind === 'count' ? supplierStock : null;
  const askUs = supplierStock?.kind === 'ask';
  const incoming = supplierStock?.kind === 'count' ? supplierStock.incoming : undefined;
  const name = colourLabel ? `${colourLabel} ${row.label}` : row.label;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter moves to the next size, like the "next" key of a phone keypad.
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const fields = Array.from(event.currentTarget.closest('[data-cq-rows]')?.querySelectorAll<HTMLInputElement>('input[data-cq-quantity]') ?? []);
    const next = fields[fields.indexOf(event.currentTarget) + 1];
    if (next) {
      next.focus();
      next.select();
    } else {
      event.currentTarget.blur();
    }
  };

  return (
    <div className="cq-row" data-cq-row={row.variantId} data-filled={stored > 0 ? '' : undefined}>
      {/* The size is the visible label; the field's full name adds "quantity" and the colour. */}
      <label htmlFor={fieldId} className="cq-row-size">
        {row.label}
      </label>
      <div id={infoId} className="cq-row-info">
        <span className="cq-row-price">
          {priced ? (
            <>
              <span className="cq-price" data-cq-unit="">
                {formatPrice(unitPrice, currency, locale)}
              </span>
              {banded && (
                <>
                  <span className="cq-sr">{fill(labels.listPrice, { price: formatPrice(row.listPrice, currency, locale) })}</span>
                  <s className="cq-list" aria-hidden="true">
                    {formatPrice(row.listPrice, currency, locale)}
                  </s>
                </>
              )}
            </>
          ) : (
            <span className="cq-on-request">{labels.priceOnRequest}</span>
          )}
        </span>
        {(stock || askUs || article) && (
          <span className="cq-row-meta">
            {stock && (
              <span className="cq-stock" data-cq-stock="" data-empty={stock.amount === 0 ? '' : undefined}>
                {fill(stock.plus ? labels.inStockPlus : labels.inStock, { count: stock.amount })}
              </span>
            )}
            {incoming && (
              <span className="cq-stock cq-stock-incoming" data-cq-incoming="">
                {fill(labels.stockIncoming, { date: dayText(incoming.date, locale), count: `${incoming.amount}${incoming.plus ? '+' : ''}` })}
              </span>
            )}
            {askUs && (
              <span className="cq-stock" data-cq-stock="" data-cq-stock-ask="">
                {labels.stockAsk}
              </span>
            )}
            {article && <span className="cq-article">{fill(labels.article, { ref: article })}</span>}
          </span>
        )}
      </div>
      <input
        id={fieldId}
        data-cq-quantity=""
        className="cq-field"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        enterKeyHint="next"
        autoComplete="off"
        maxLength={7}
        dir="ltr"
        placeholder="0"
        value={text}
        aria-label={fill(labels.quantityOf, { name })}
        aria-describedby={infoId}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          // "12.5" or "1,5" pasted is 12 or 1, never 125 or 15.
          const digits = leadingDigits(event.target.value);
          const over = digits !== '' && Number(digits) > QUOTE_BASKET_MAX_QTY;
          const quantity = parseTypedQuantity(digits, QUOTE_BASKET_MAX_QTY);
          setText(over ? String(QUOTE_BASKET_MAX_QTY) : digits);
          onLimit(over);
          store.set(row.variantId, quantity);
        }}
        onBlur={() => {
          const quantity = parseTypedQuantity(text, QUOTE_BASKET_MAX_QTY);
          setText(quantity > 0 ? String(quantity) : '');
        }}
      />
    </div>
  );
}

/** A calendar day (YYYY-MM-DD) as "20 dec" in the page locale; the raw day when the locale is unknown. */
function dayText(day: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  } catch {
    return day;
  }
}

export const CatalogGridRow = memo(CatalogGridRowView);
