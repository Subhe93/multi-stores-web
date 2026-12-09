'use client';

// `catalog-tiers`: the quantity bands of the store with the unit price in
// each band (store app `catalog_quote`, PHASE7-DESIGN.md section 5.4). The
// prices come from the shared band module; the row of the band the grid of
// the same page is in is marked. No bands, or no app: nothing is rendered.

import { useMemo } from 'react';
import { useOptionalProductPageState, type ProductPageState } from '@/components/product/state/ProductPageState';
import { useStoreApp } from '@/hooks/useStoreApps';
import { useStoreTax } from '@/hooks/useStoreTax';
import { formatPrice } from '@/lib/format';
import { formatPct, tierRows } from '@/lib/quoteRequest/bands';
import { normalizeCatalogQuoteSettings } from '@/lib/quoteRequest/settings';
import { fill } from '@/lib/quoteRequest/text';
import type { StorefrontAppEntry } from '@/lib/storeApps';
import type { CatalogTiersProps } from './catalogProps';
import { CatalogPlaceholder, contentText, vatNoteOf } from './catalogShared';
import { useCatalogLiveBand } from './gridStore';
import './catalog.css';

interface PricedVariant {
  price: number;
  options?: Record<string, string> | null;
  is_active?: boolean;
}

/**
 * The listed price the table is built on: the price of the variants that
 * match the page selection (all active variants when nothing matches). The
 * lowest positive one, and `from: true` when they differ. Null without a
 * positive price.
 */
export function tierBasePrice(variants: readonly PricedVariant[], selections: Readonly<Record<string, string>>): { price: number; from: boolean } | null {
  const active = variants.filter((v) => v && v.is_active !== false);
  const picks = Object.entries(selections ?? {}).filter(([, value]) => typeof value === 'string' && value !== '');
  const matching = picks.length ? active.filter((v) => picks.every(([key, value]) => v.options?.[key] === value)) : active;
  const prices = (matching.length ? matching : active).map((v) => Number(v.price)).filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length === 0) return null;
  const lowest = Math.min(...prices);
  return { price: lowest, from: prices.some((p) => p !== lowest) };
}

export function CatalogTierTable(props: CatalogTiersProps) {
  const app = useStoreApp('catalog_quote');
  const state = useOptionalProductPageState();
  if (!app) return null;
  if (!state || !props.hasProduct) {
    return <CatalogPlaceholder preview={props.builderPreview ?? !props.hasProduct} label={props.labels.placeholder} />;
  }
  return <TierTableBody {...props} app={app} state={state} />;
}

function TierTableBody({ app, state, settings: blockSettings, content, locale, labels, vat }: CatalogTiersProps & { app: StorefrontAppEntry; state: ProductPageState }) {
  const settings = useMemo(() => normalizeCatalogQuoteSettings(app.settings), [app.settings]);
  const tax = useStoreTax();
  const active = useCatalogLiveBand(state.product.id);
  const base = useMemo(() => tierBasePrice(state.variants, state.optionSelections), [state.variants, state.optionSelections]);
  const rows = useMemo(() => tierRows(settings.tiers, base ? base.price : null, state.currency), [settings.tiers, base, state.currency]);
  if (rows.length === 0) return null;

  const money = (amount: number) => formatPrice(amount, state.currency, locale);
  const vatNote = vatNoteOf(tax, vat);
  const heading = contentText(content, 'heading', labels.title);
  const note = contentText(content, 'note', labels.note);
  const withPrice = base !== null;

  return (
    <div className="cq-tiers" data-catalog-tiers="">
      <table className="cq-tiers-table">
        <caption className={blockSettings.show_heading === false ? 'cq-sr' : 'cq-tiers-caption'}>{heading}</caption>
        <thead>
          <tr>
            <th scope="col">{labels.quantity}</th>
            <th scope="col">{labels.discount}</th>
            {withPrice && <th scope="col">{labels.unitPrice}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const current = row.index === active;
            return (
              <tr key={row.index} data-cq-tier={row.label} data-current={current ? '' : undefined} aria-current={current ? 'true' : undefined}>
                <th scope="row" dir="ltr">
                  <bdi>{row.label}</bdi>
                  {current && <span className="cq-tiers-current">{labels.current}</span>}
                </th>
                <td dir="ltr">{row.pct > 0 ? `-${formatPct(row.pct, locale)} %` : <span dir="auto">{labels.listPrice}</span>}</td>
                {withPrice && (
                  <td>{row.unitPrice === null ? '' : base.from ? fill(labels.priceFrom, { price: money(row.unitPrice) }) : money(row.unitPrice)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="cq-note">
        {note}
        {vatNote ? ` ${vatNote.charAt(0).toUpperCase()}${vatNote.slice(1)}.` : ''}
      </p>
    </div>
  );
}
