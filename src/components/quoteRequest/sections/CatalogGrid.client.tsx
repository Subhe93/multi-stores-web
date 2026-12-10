'use client';

// `catalog-grid`: the size x quantity grid of a catalog product page (store
// app `catalog_quote`, plans/namez-business/PHASE7-DESIGN.md, section 5.3).
// Colour tiles, one quantity field per size of the chosen colour, the active
// quantity band and the estimated total, and the button that adds everything
// typed to the request basket.
//
// - Prices and stock come from the product payload; the grid makes no
//   request of its own. With the supplier app on, the stock number is shown
//   only for a variant the supplier facts call known (PHASE4-DESIGN 3.7):
//   the payload says 999 for an unknown one. The band and every amount come from the shared band module
//   (lib/quoteRequest/bands.ts), the one the server prices the request with.
// - Only the rows of the chosen colour are in the DOM (8 rows for a model of
//   20 colours x 8 sizes); quantities of the other colours live in the
//   block's store and show as a count on their tile.
// - The basket is the phase 6 browser basket; the shopping cart is never
//   touched.
// - Without the app the block renders nothing at all.

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import { useOptionalProductPageState, type ProductPageState } from '@/components/product/state/ProductPageState';
import { useStoreApp } from '@/hooks/useStoreApps';
import { useStoreTax } from '@/hooks/useStoreTax';
import { resolveMediaUrl } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { linkPrefix } from '@/lib/localePaths';
import { activeBand, formatPct, fromPrice, gridSummary, otherPiecesOf, unitPriceAt } from '@/lib/quoteRequest/bands';
import { QUOTE_BASKET_MAX_LINES, QUOTE_BASKET_MAX_QTY, QUOTE_BASKET_MAX_TOTAL, useQuoteBasket } from '@/lib/quoteRequest/basketStore';
import { buildGridModel, supplierStockCell, type GridColour, type GridModel, type SupplierStockCell } from '@/lib/quoteRequest/gridModel';
import { normalizeCatalogQuoteSettings, STOCK_NOTE_LOCALES, type CatalogQuoteSettings, type StockNoteLocale } from '@/lib/quoteRequest/settings';
import { useQuoteStoreKey } from '@/lib/quoteRequest/storeKey';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';
import { useSupplierFacts } from '@/lib/supplierGo/useSupplierFacts';
import type { StorefrontAppEntry } from '@/lib/storeApps';
import type { CatalogGridProps } from './catalogProps';
import { CatalogPlaceholder, useSlowText, vatNoteOf } from './catalogShared';
import { CatalogGridRow } from './CatalogGridRow.client';
import { catalogLiveBand, createGridQuantityStore, useGridValue, type GridQuantityStore } from './gridStore';
import './catalog.css';

const RequestBasketDrawer = dynamic(() => import('../RequestBasketDrawer').then((m) => m.RequestBasketDrawer), { ssr: false });

/** Flag on <html> while a grid is mounted: the phase 6 bar hides itself (catalog.css). */
const PAGE_FLAG = 'catalogGrid';

export function CatalogGrid(props: CatalogGridProps) {
  const app = useStoreApp('catalog_quote');
  const state = useOptionalProductPageState();
  // Without the app: nothing, in every context.
  if (!app) return null;
  if (!state || !props.hasProduct) {
    return <CatalogPlaceholder preview={props.builderPreview ?? !props.hasProduct} label={props.labels.grid.placeholder} />;
  }
  return <GridBody {...props} app={app} state={state} />;
}

/** The store's stock note in the page locale: its own text, '' = hidden, absent = the built-in text. */
function stockNoteOf(settings: CatalogQuoteSettings, locale: string, fallback: string): string {
  const base = locale.toLowerCase().split(/[-_]/)[0] as StockNoteLocale;
  if ((STOCK_NOTE_LOCALES as readonly string[]).includes(base) && Object.hasOwn(settings.stock_note, base)) return settings.stock_note[base] ?? '';
  return fallback;
}

function GridBody({
  app,
  state,
  settings: blockSettings,
  locale,
  primaryLocale,
  pathPrefix,
  storeSlug,
  labels,
  vat,
}: CatalogGridProps & { app: StorefrontAppEntry; state: ProductPageState }) {
  const uid = useId();
  const t = labels.grid;
  const settings = useMemo(() => normalizeCatalogQuoteSettings(app.settings), [app.settings]);
  const storeKey = useQuoteStoreKey(storeSlug);
  const basket = useQuoteBasket(storeKey);
  const tax = useStoreTax();
  const { product, currency } = state;
  const productId = product.id;

  const model = useMemo(
    () =>
      buildGridModel({
        variants: state.variants,
        optionConfig: product.variant_option_config,
        labels: state.optionLabels,
        trackInventory: product.track_inventory === true,
      }),
    [state.variants, product.variant_option_config, state.optionLabels, product.track_inventory],
  );

  const [store] = useState(createGridQuantityStore);
  const showArticles = blockSettings.show_article_numbers === true;
  const supplierOn = Boolean(useStoreApp('supplier_sync'));
  const stockWanted = supplierOn && settings.stock_display !== 'hidden';
  const facts = useSupplierFacts(storeSlug, productId, locale, supplierOn && (showArticles || stockWanted));
  const articleOf = useMemo(() => new Map((facts?.variants ?? []).map((v) => [v.variant_id, v.article])), [facts]);
  // Supplier stores: one stable cell per variant (rows are memoized), built
  // from the facts' stock block. Null while the facts load or when none.
  const stockBlock = stockWanted ? facts?.stock : undefined;
  const supplierCells = useMemo(() => {
    if (!supplierOn) return null;
    const cells = new Map<string, SupplierStockCell | null>();
    for (const c of model.colours) {
      for (const row of c.rows) cells.set(row.variantId, supplierStockCell(row.variantId, row.stock, settings.stock_display, stockBlock));
    }
    return cells;
  }, [supplierOn, model, settings.stock_display, stockBlock]);
  const checkedAt = stockBlock && !stockBlock.stale ? stockBlock.checked_at : null;

  // The chosen colour: the page selection when it names one, else the first.
  const { colourKey } = model;
  const [picked, setPicked] = useState<string | null>(null);
  const fromPage = colourKey ? state.optionSelections[colourKey] : undefined;
  const colour: GridColour | undefined =
    model.colours.find((c) => c.value === picked) ?? model.colours.find((c) => c.value === fromPage) ?? model.colours[0];
  const { setOptionSelections } = state;
  const pickColour = useCallback(
    (value: string) => {
      setPicked(value);
      // The gallery of the page follows the colour.
      if (colourKey) setOptionSelections({ [colourKey]: value });
    },
    [colourKey, setOptionSelections],
  );
  // On load the grid ticks a colour the page has not picked (the first one):
  // hand it to the page once, so the gallery opens on that colour too. A
  // selection the page already has (URL, single variant) is left alone.
  const initialColour = colour?.value;
  const syncedRef = useRef(false);
  useEffect(() => {
    if (syncedRef.current) return;
    syncedRef.current = true;
    if (!colourKey || !initialColour || fromPage || picked !== null) return;
    setOptionSelections({ ...state.optionSelections, [colourKey]: initialColour });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, with the mount values
  }, []);

  // The band: what is typed now plus what the basket already holds.
  const typed = useGridValue(store, selectTotal);
  const other = useMemo(() => otherPiecesOf(basket.lines), [basket.lines]);
  const band = activeBand(settings, productId, typed, other);
  const { tiers } = settings;
  // Re-priced on every change of the quantities (`version`), never per row.
  const version = useGridValue(store, selectVersion);
  const summary = useMemo(
    () =>
      gridSummary(
        store.entries().map(([key, quantity]) => ({ key, group: productId, quantity, listPrice: model.priceOf[key] ?? 0 })),
        { tiers, scope: settings.tier_scope, currency, otherPieces: other },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the store content
    [store, version, productId, model, tiers, settings.tier_scope, currency, other],
  );

  // The tier table of the page highlights the band the grid is in.
  const liveIndex = band.counted > 0 ? band.tierIndex : -1;
  useEffect(() => {
    catalogLiveBand.set(productId, liveIndex >= 0 ? liveIndex : null);
    return () => catalogLiveBand.set(productId, null);
  }, [productId, liveIndex]);

  // Where a grid is on the page the phase 6 "add to request" bar hides itself.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset[PAGE_FLAG] = '';
    return () => {
      delete root.dataset[PAGE_FLAG];
    };
  }, []);

  // A notice belongs to the quantities it was said about (`at` = the store
  // version then): the next change of a quantity withdraws it.
  const [said, setNotice] = useState<{ kind: 'ok' | 'error'; text: string; at: number } | null>(null);
  const notice = said && said.at === version ? said : null;
  const [lineLimitHit, setLineLimitHit] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoaded, setDrawerLoaded] = useState(false);
  const rowsRef = useRef<HTMLFieldSetElement>(null);
  const showButton = useRef<HTMLButtonElement>(null);
  const onLimit = useCallback((hit: boolean) => setLineLimitHit(hit), []);

  const money = (amount: number) => formatPrice(amount, currency, locale);
  const vatNote = vatNoteOf(tax, vat);
  const prefix = linkPrefix({ locale, primaryLocale, pathPrefix });
  const isDraft = state.isDraftPreview;

  const add = () => {
    const entries = store.entries();
    if (isDraft) {
      setNotice({ kind: 'error', text: t.draft, at: version });
      return;
    }
    if (entries.length === 0) {
      setNotice({ kind: 'error', text: t.addHint, at: version });
      rowsRef.current?.querySelector<HTMLInputElement>('input[data-cq-quantity]')?.focus();
      return;
    }
    // Checked as a whole first, so a refused add leaves the basket as it was.
    const held = new Map(basket.lines.map((line) => [line.variant_id, line.quantity]));
    const newLines = entries.filter(([id]) => !held.has(id)).length;
    if (basket.lines.length + newLines > QUOTE_BASKET_MAX_LINES) {
      setNotice({ kind: 'error', text: t.linesLimit, at: version });
      return;
    }
    const pieces = entries.reduce((sum, [id, quantity]) => {
      const before = held.get(id) ?? 0;
      return sum + (Math.min(before + quantity, QUOTE_BASKET_MAX_QTY) - before);
    }, 0);
    if (basket.totalPieces + pieces > QUOTE_BASKET_MAX_TOTAL) {
      setNotice({ kind: 'error', text: fill(t.totalLimit, { max: QUOTE_BASKET_MAX_TOTAL.toLocaleString(locale) }), at: version });
      return;
    }
    for (const [variantId, quantity] of entries) {
      const result = basket.add({ variant_id: variantId, product_id: productId, quantity });
      if (!result.ok) {
        // Each refusal has its own text; a line the basket calls invalid is not a full basket.
        const text =
          result.reason === 'TOTAL_LIMIT'
            ? fill(t.totalLimit, { max: QUOTE_BASKET_MAX_TOTAL.toLocaleString(locale) })
            : result.reason === 'LINES_LIMIT'
              ? t.linesLimit
              : t.addFailed;
        setNotice({ kind: 'error', text, at: version });
        return;
      }
    }
    store.clear();
    setLineLimitHit(false);
    // Said about the emptied grid: read the version after the clear.
    setNotice({ kind: 'ok', text: fill(t.added, { count: pieces }), at: store.version() });
  };

  const liveText = useSlowText(typed > 0 ? fill(t.live, { count: typed, total: money(summary.total) }) : '', 400);

  // A request names variants: a product without an active one cannot be requested.
  if (model.variantCount === 0 || !colour) return null;

  const from = blockSettings.show_price_line === false ? null : fromPrice(Object.values(model.priceOf), settings, currency);
  const stockShown =
    settings.stock_display !== 'hidden' &&
    (supplierCells ? colour.rows.some((row) => supplierCells.get(row.variantId)) : colour.rows.some((row) => row.stock !== null));
  const stockNote = stockShown ? stockNoteOf(settings, locale, t.stockNote) : '';
  const stockStamp = stockShown && checkedAt ? fill(t.stockChecked, { when: stampText(checkedAt, locale) }) : '';
  const sticky = blockSettings.sticky_summary !== false && typed > 0;
  const countedNote =
    band.fromBasket > 0 && tiers.length > 0
      ? fill(settings.tier_scope === 'model' ? t.modelCounted : t.basketCounted, { count: band.fromBasket })
      : null;

  return (
    <section className="cq-grid" data-catalog-grid="" aria-label={t.title}>
      {from !== null && (
        <p className="cq-from" data-cq-from="">
          <span className="cq-from-price">{fill(t.priceFrom, { price: money(from) })}</span>
          {vatNote && <span className="cq-from-vat"> {vatNote}</span>}
        </p>
      )}

      {colourKey && (
        <ColourTiles
          uid={uid}
          colours={model.colours}
          colourOf={model.colourOf}
          selected={colour.value}
          onSelect={pickColour}
          store={store}
          heading={model.colourKeyLabel || t.colour}
          labels={t}
        />
      )}

      <fieldset ref={rowsRef} className="cq-rows" data-cq-rows="">
        <legend className="cq-sr">{colour.label ? fill(t.sizesOf, { name: colour.label }) : t.sizes}</legend>
        <div className="cq-head" aria-hidden="true">
          <span>{t.size}</span>
          <span>{t.unitPrice}</span>
          <span className="cq-head-end">{t.quantity}</span>
        </div>
        {colour.rows.map((row) => (
          <CatalogGridRow
            key={row.variantId}
            row={row}
            store={store}
            unitPrice={row.listPrice > 0 ? unitPriceAt(tiers, band.counted, row.listPrice, currency) : 0}
            currency={currency}
            locale={locale}
            stockMode={settings.stock_display}
            supplierStock={supplierCells ? (supplierCells.get(row.variantId) ?? null) : undefined}
            article={showArticles ? articleOf.get(row.variantId) : undefined}
            uid={uid}
            colourLabel={colour.label}
            labels={t}
            onLimit={onLimit}
          />
        ))}
      </fieldset>

      {lineLimitHit && (
        <p className="cq-note cq-note-warn" role="status">
          {fill(t.lineLimit, { max: QUOTE_BASKET_MAX_QTY.toLocaleString(locale) })}
        </p>
      )}
      {stockNote && (
        <p className="cq-note" data-cq-stock-note="">
          {stockNote}
        </p>
      )}
      {stockStamp && (
        <p className="cq-note" data-cq-stock-checked="">
          {stockStamp}
        </p>
      )}

      <div className="cq-summary" data-cq-summary="" data-sticky={sticky ? '' : undefined}>
        <dl className="cq-totals">
          <div className="cq-total-pieces">
            <dt className="cq-sr">{t.quantity}</dt>
            <dd data-cq-pieces="">{fill(t.pieces, { count: typed })}</dd>
          </div>
          {band.pct > 0 && band.label && (
            <div className="cq-total-band">
              <dt className="cq-sr">{t.bandLabel}</dt>
              <dd data-cq-band="">{fill(t.band, { label: band.label, pct: formatPct(band.pct, locale) })}</dd>
            </div>
          )}
          <div className="cq-total-sum">
            <dt>
              {t.total}
              {vatNote ? ` (${vatNote})` : ''}
            </dt>
            <dd data-cq-total="">{money(summary.total)}</dd>
          </div>
        </dl>
        {band.next && band.next.missing > 0 && (
          <p className="cq-hint" data-cq-next="">
            {fill(t.nextBand, { count: band.next.missing, pct: formatPct(band.next.pct, locale) })}
          </p>
        )}
        {countedNote && (
          <p className="cq-hint cq-hint-quiet" data-cq-counted="">
            {countedNote}
          </p>
        )}
        {summary.hasUnpriced && <p className="cq-hint cq-hint-quiet" data-cq-partial="">{t.partialTotal}</p>}
        <button
          type="button"
          className="cq-add"
          data-on-primary=""
          onClick={add}
          aria-disabled={typed === 0 || isDraft ? true : undefined}
          aria-describedby={typed === 0 ? `${uid}-add-hint` : undefined}
        >
          {t.add}
        </button>
        {typed === 0 && (
          <p id={`${uid}-add-hint`} className="cq-sr">
            {t.addHint}
          </p>
        )}
        <div className="cq-status" data-kind={notice?.kind}>
          {/* Always in the DOM so a screen reader announces the result; text only, the button stands beside it. */}
          <div role="status" className="cq-status-text">
            {notice && <span>{notice.text}</span>}
          </div>
          {notice?.kind === 'ok' && (
            <button
              ref={showButton}
              type="button"
              className="cq-show"
              aria-haspopup="dialog"
              aria-expanded={drawerOpen}
              onClick={() => {
                setDrawerLoaded(true);
                setDrawerOpen(true);
              }}
            >
              {t.show}
            </button>
          )}
        </div>
        <p className="cq-sr" aria-live="polite" data-cq-live="">
          {liveText}
        </p>
      </div>

      {drawerLoaded && (
        <RequestBasketDrawer
          open={drawerOpen}
          onClose={() => {
            setDrawerOpen(false);
            showButton.current?.focus();
          }}
          storeId={storeKey}
          storeSlug={storeSlug}
          locale={locale}
          basketHref={`${prefix}/request/basket`}
          labels={labels.drawer}
        />
      )}
    </section>
  );
}

/** "9 dec. 04:41" in the page locale and the reader's time zone (client only: facts load after mount). */
function stampText(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const selectTotal = (store: GridQuantityStore) => store.total();
const selectVersion = (store: GridQuantityStore) => store.version();

// ── Colour tiles ─────────────────────────────────────────────────────────────

interface ColourTilesProps {
  uid: string;
  colours: GridModel['colours'];
  colourOf: GridModel['colourOf'];
  selected: string;
  onSelect: (value: string) => void;
  store: GridQuantityStore;
  heading: string;
  labels: QuoteLabels['grid'];
}

/**
 * The colours as a radio group: one tab stop, arrow keys move and choose,
 * the chosen colour's name is printed as text, and a tile with typed pieces
 * shows their count (also in its accessible name). Colour is never the only
 * signal.
 */
const ColourTiles = memo(function ColourTiles({ uid, colours, colourOf, selected, onSelect, store, heading, labels }: ColourTilesProps) {
  // One string for all counts: the tiles re-render only when a count changes.
  const selectCounts = useCallback(
    (s: GridQuantityStore) => {
      const sums: Record<string, number> = {};
      for (const [variantId, quantity] of s.entries()) {
        const value = colourOf[variantId] ?? '';
        sums[value] = (sums[value] ?? 0) + quantity;
      }
      return colours.map((c) => sums[c.value] ?? 0).join(',');
    },
    [colours, colourOf],
  );
  const counts = useGridValue(store, selectCounts).split(',').map(Number);
  const group = useRef<HTMLDivElement>(null);
  const chosen = colours.find((c) => c.value === selected);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = colours.findIndex((c) => c.value === selected);
    const rtl = typeof window !== 'undefined' && group.current ? window.getComputedStyle(group.current).direction === 'rtl' : false;
    let next = at;
    if (event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = (at + 1) % colours.length;
    else if (event.key === 'ArrowUp' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = (at - 1 + colours.length) % colours.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = colours.length - 1;
    else return;
    event.preventDefault();
    if (next === at) return;
    onSelect(colours[next].value);
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className="cq-colours">
      <p className="cq-colours-head">
        <span id={`${uid}-colours`} className="cq-colours-name">
          {heading}
        </span>
        {chosen && (
          <span className="cq-colours-chosen" data-cq-colour-name="">
            {chosen.label || chosen.value}
          </span>
        )}
      </p>
      <div ref={group} role="radiogroup" aria-labelledby={`${uid}-colours`} className="cq-tiles" onKeyDown={onKeyDown}>
        {colours.map((c, index) => {
          const name = c.label || c.value;
          const count = counts[index] ?? 0;
          const active = c.value === selected;
          return (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={count > 0 ? fill(labels.tileLabel, { name, count }) : name}
              title={name}
              tabIndex={active ? 0 : -1}
              className="cq-tile"
              data-cq-tile={c.value}
              onClick={() => onSelect(c.value)}
            >
              <span className="cq-tile-face" style={!c.image && c.background ? { background: c.background } : undefined} aria-hidden="true">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a 44 px swatch from the store's own storage
                  <img src={resolveMediaUrl(c.image)} alt="" loading="lazy" decoding="async" width={44} height={44} />
                ) : !c.background ? (
                  <span className="cq-tile-letters">{c.initials}</span>
                ) : null}
              </span>
              {count > 0 && (
                <span className="cq-tile-count" aria-hidden="true">
                  {count > 999 ? '999+' : count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});
