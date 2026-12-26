'use client';

// Smart search panel (store app `smart_search`): what the shopper sees while
// searching from the header. One body, two frames:
//   - `SearchDropdown`: the wide panel under the header that belongs to an
//     inline search field (catalog header, from md);
//   - `SearchSheet`: a dialog with its own field. Full screen on phones, a
//     wide panel at the top of the page from md (the standard header's
//     search icon).
//
// The state lives in `useSearchPanel` (the host owns it, so the field keeps
// the keyboard focus); this module is markup only and is loaded on demand
// (./lazySearch.tsx), never with the header itself.
//
// Accessibility: the field is an ARIA combobox that controls the listbox
// rendered here. The options are never tab stops (`aria-activedescendant`
// carries the cursor); the controls that are not options (remove a recent
// search, clear, close) are ordinary buttons.
//
// Styling: utility classes and inline custom properties only (colours of
// the header that opened the panel, radius and fonts of the theme). Motion:
// a short fade and rise on opening, a short fade between the states and a
// height that follows the content; all off under `prefers-reduced-motion`.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight, ArrowUpLeft, Clock, CornerDownLeft, Search, SearchX, X } from 'lucide-react';
import { StoreImage } from '@/components/StoreImage';
import { PriceTaxSuffix } from '@/components/product/PriceTaxSuffix';
import { useCardPriceFormatter } from '@/hooks/useCardPriceFormatter';
import { useCart } from '@/hooks/useCart';
import { useProductCardSettings } from '@/hooks/useProductCard';
import { resolveMediaUrl } from '@/lib/api';
import { nearIdSet, searchMetaView, splitQuerySlot } from '@/lib/searchMeta';
import { highlightParts, highlightWords } from '@/lib/smartSearch/highlight';
import { listingSearchHref, type PanelOption } from '@/lib/smartSearch/options';
import { isSvgSrc } from '@/lib/storeMedia';
import type { SearchPanelState } from './useSearchPanel';

/** Colours of the header that opens the panel (CSS colours or `var(...)`). */
export interface SearchPanelLook {
  bg?: string;
  fg?: string;
  borderColor?: string;
  accent?: string;
  onAccent?: string;
}

function lookVars(look: SearchPanelLook | undefined): CSSProperties {
  return {
    '--sp-bg': look?.bg || 'var(--theme-colors-background, #fff)',
    '--sp-fg': look?.fg || 'var(--theme-colors-text, #111827)',
    '--sp-border': look?.borderColor || 'var(--theme-colors-border, #e5e7eb)',
    '--sp-accent': look?.accent || 'var(--theme-colors-primary, var(--store-primary, #2563eb))',
    '--sp-on-accent': look?.onAccent || 'var(--theme-colors-primaryContrast, var(--store-primary-contrast, #fff))',
    backgroundColor: 'var(--sp-bg)',
    color: 'var(--sp-fg)',
    fontFamily: 'var(--theme-font-body, inherit)',
  } as CSSProperties;
}

const RADIUS = 'rounded-[var(--theme-radius-md,0.5rem)]';
const BUTTON_RADIUS = { borderRadius: 'var(--theme-radius-button, var(--theme-radius-md, 0.5rem))' };
const MUTED = 'text-[color-mix(in_srgb,var(--sp-fg)_62%,transparent)]';
/** A quiet tint of the panel colour (count badges). */
const SURFACE = 'bg-[color-mix(in_srgb,var(--sp-fg)_6%,var(--sp-bg))]';
/** The chosen entry (arrow keys, pointer) wears the brand colour. */
const ACTIVE_BG = 'bg-[color-mix(in_srgb,var(--sp-accent)_22%,var(--sp-bg))]';
const ROW_ACTIVE = 'data-[active=true]:bg-[color-mix(in_srgb,var(--sp-accent)_22%,var(--sp-bg))]';
const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sp-fg)]';
/** One column on phones; from md the narrow column of words beside the wide one of products. */
const COLUMNS = 'grid gap-6 md:grid-cols-[minmax(13rem,18rem)_minmax(0,1fr)] md:gap-x-12 md:gap-y-6';
const COLUMNS_WIDE_START = 'grid gap-7 md:grid-cols-[minmax(13rem,24rem)_minmax(0,1fr)] md:gap-x-12 md:gap-y-6';
/** Products: a list on phones and tablets, picture cards from lg. */
const PRODUCT_GRID = 'grid gap-x-3 lg:gap-3';
const PRODUCT_COLS = 'lg:grid-cols-3';
/** Without the column of words the cards take the whole width. */
const PRODUCT_COLS_WIDE = 'lg:grid-cols-6';
const PRODUCT_CARD = `flex min-h-[4.75rem] items-center gap-3 p-2 ${RADIUS} lg:flex-col lg:items-stretch lg:gap-2.5`;
const PRODUCT_PICTURE = `relative size-14 shrink-0 overflow-hidden ${RADIUS} lg:h-32 lg:w-full xl:h-36`;
/** Section titles. Arabic script has no capitals and reads badly when tracked out. */
const LABEL = `text-[0.6875rem] font-semibold uppercase tracking-[0.08em] rtl:text-[0.8125rem] rtl:normal-case rtl:tracking-normal ${MUTED}`;
const SKELETON = 'bg-[color-mix(in_srgb,var(--sp-fg)_8%,transparent)] motion-safe:animate-pulse';
/** A row of chips that scrolls sideways on phones (bleeding to the screen edge). */
const CHIP_SCROLLER =
  '-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-6 sm:px-6 md:mx-0 md:px-0 md:pb-0';

/** A text with its `{query}` slot filled by the emphasised query. */
function WithQuery({ text, query }: { text: string; query: string }) {
  const [before, after] = splitQuerySlot(text);
  return (
    <>
      {before}
      {/* <bdi>: a Latin query inside an RTL sentence keeps its own direction. */}
      <bdi className="font-semibold text-[var(--sp-fg)]">{query}</bdi>
      {after}
    </>
  );
}

function Highlighted({ title, words }: { title: string; words: string[] }) {
  return (
    <>
      {highlightParts(title, words).map((part, i) =>
        part.match ? (
          <mark
            key={i}
            className="rounded-[2px] font-semibold text-inherit"
            style={{ backgroundColor: 'color-mix(in srgb, var(--sp-accent) 38%, transparent)' }}
          >
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

function GroupLabel({ id, children, action }: { id: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-6 items-center justify-between gap-3" role="presentation">
      <h3 id={id} className={LABEL}>
        {children}
      </h3>
      {action}
    </div>
  );
}

/** One short entrance (fade and a few pixels of rise); none under reduced motion. */
function useEntered(): boolean {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return entered;
}

const ENTER = 'transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none';

/** The content of one state: fades in when the state changes (keyed by the caller). */
function StateView({ children }: { children: ReactNode }) {
  const entered = useEntered();
  return (
    <div className={`transition-opacity duration-200 ease-out motion-reduce:transition-none ${entered ? 'opacity-100' : 'opacity-0'}`}>
      {children}
    </div>
  );
}

// ── Body ─────────────────────────────────────────────────────────────────

export function SearchPanelBody({ panel }: { panel: SearchPanelState }) {
  const t = useTranslations('smartSearch');
  const tList = useTranslations('listing');
  const cardSettings = useProductCardSettings();
  const price = useCardPriceFormatter();
  const { currency } = useCart();
  const { options, activeIndex, view, data, query, stale } = panel;
  const typed = query.trim();
  const ids = `${panel.listId}-g`;

  // The cursor stays in view while the arrow keys move it.
  useEffect(() => {
    if (activeIndex < 0) return;
    document.getElementById(panel.optionId(activeIndex))?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeIndex, panel]);

  const indexed = options.map((option, index) => ({ option, index }));
  const of = <K extends PanelOption['kind']>(kind: K) =>
    indexed.filter((entry): entry is { option: Extract<PanelOption, { kind: K }>; index: number } => entry.option.kind === kind);
  const recents = of('recent');
  const shortcuts = of('shortcut');
  const completions = of('completion');
  const collections = of('collection');
  const products = of('product');
  const all = of('all')[0];

  const optionProps = (index: number) => ({
    id: panel.optionId(index),
    role: 'option' as const,
    'aria-selected': index === activeIndex,
    'data-active': index === activeIndex ? ('true' as const) : undefined,
    tabIndex: -1,
    onMouseMove: () => {
      if (index !== activeIndex) panel.setActiveIndex(index);
    },
  });
  // A press on a chip must not take the focus away from the field.
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  const meta = data ? searchMetaView(data.searchMeta, { empty: data.products.length === 0 }) : null;
  const words = highlightWords(typed, meta?.corrected);

  const chip = (entry: { option: { text: string }; index: number }, icon: ReactNode) => (
    <button
      key={entry.option.text}
      type="button"
      {...optionProps(entry.index)}
      onMouseDown={keepFocus}
      onClick={() => panel.activate(options[entry.index])}
      className={`inline-flex min-h-11 max-w-full items-center gap-2 border px-3.5 text-sm ${RADIUS} border-[var(--sp-border)] ${ROW_ACTIVE} data-[active=true]:border-[var(--sp-fg)] transition-colors motion-reduce:transition-none`}
    >
      {icon}
      <bdi className="truncate">{entry.option.text}</bdi>
    </button>
  );

  // The store's main categories as tiles (before typing, and when nothing matches).
  const shortcutTiles = (wide: boolean) =>
    shortcuts.length > 0 && (
      <div role="group" aria-labelledby={`${ids}-shortcuts`}>
        <GroupLabel id={`${ids}-shortcuts`}>{t('shortcuts')}</GroupLabel>
        <div className={`grid grid-cols-2 gap-2 ${wide ? 'md:grid-cols-4' : 'md:grid-cols-2 lg:grid-cols-3'}`}>
          {shortcuts.map(({ option, index }) => (
            <Link
              key={`${option.href}-${index}`}
              href={option.href}
              prefetch={false}
              {...optionProps(index)}
              onClick={panel.close}
              className={`group flex min-h-14 items-center justify-between gap-2 border border-[var(--sp-border)] px-3.5 py-2 text-sm font-medium leading-snug ${RADIUS} ${ROW_ACTIVE} data-[active=true]:border-[var(--sp-fg)] transition-colors motion-reduce:transition-none`}
            >
              <span className="line-clamp-2 min-w-0">{option.label}</span>
              <ArrowRight
                className="size-4 shrink-0 opacity-35 transition-opacity group-data-[active=true]:opacity-100 rtl:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      </div>
    );

  // ── Before typing: recent searches and the store's main categories ────
  const start =
    recents.length > 0 ? (
      <div className={COLUMNS}>
        <div role="group" aria-labelledby={`${ids}-recent`}>
          <GroupLabel
            id={`${ids}-recent`}
            action={
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={panel.clearRecents}
                className={`-me-2 inline-flex min-h-11 items-center px-2 text-xs font-medium md:min-h-6 underline-offset-4 hover:underline ${MUTED} ${FOCUS_RING}`}
              >
                {t('clearRecent')}
              </button>
            }
          >
            {t('recent')}
          </GroupLabel>
          <ul className="grid" role="presentation">
            {recents.map(({ option, index }) => (
              <li key={option.text} role="presentation" className={`flex items-center ${RADIUS} ${index === activeIndex ? ACTIVE_BG : ''}`}>
                <button
                  type="button"
                  {...optionProps(index)}
                  onMouseDown={keepFocus}
                  onClick={() => panel.activate(option)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2.5 text-start text-sm"
                >
                  <Clock className={`size-4 shrink-0 ${MUTED}`} aria-hidden="true" />
                  <bdi className="truncate">{option.text}</bdi>
                </button>
                <button
                  type="button"
                  aria-label={t('removeRecent', { query: option.text })}
                  onMouseDown={keepFocus}
                  onClick={() => panel.removeRecent(option.text)}
                  className={`inline-flex size-11 shrink-0 items-center justify-center ${RADIUS} ${MUTED} hover:text-[var(--sp-fg)] ${FOCUS_RING}`}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        {shortcutTiles(false) || null}
      </div>
    ) : (
      <div className="grid gap-6">
        <p className="flex items-center gap-3 text-sm leading-relaxed md:text-base" role="presentation">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-full"
            style={{ backgroundColor: 'color-mix(in srgb, var(--sp-accent) 35%, transparent)' }}
            aria-hidden="true"
          >
            <Search className="size-4" />
          </span>
          <span className={MUTED}>{t('startHint')}</span>
        </p>
        {shortcutTiles(true) || null}
      </div>
    );

  // ── Loading: placeholders with the measures of the real results ───────
  const skeleton = (
    <div className={COLUMNS} aria-hidden="true" data-search-skeleton="">
      <div className="grid content-start gap-6">
        <div>
          <div className={`mb-3.5 mt-1.5 h-3 w-20 rounded ${SKELETON}`} />
          <div className="flex flex-wrap gap-2">
            {[5.5, 8].map((w, i) => (
              <div key={i} className={`h-11 ${RADIUS} ${SKELETON}`} style={{ inlineSize: `${w}rem` }} />
            ))}
          </div>
        </div>
        <div>
          <div className={`mb-3.5 mt-1.5 h-3 w-24 rounded ${SKELETON}`} />
          <div className="flex gap-2 overflow-hidden pb-1 md:grid md:gap-0.5 md:pb-0">
            {[9, 7.5, 6, 10, 7].map((w, i) => (
              <div key={i} className="flex h-11 shrink-0 items-center md:px-2.5">
                <div className={`h-11 rounded md:h-3.5 ${SKELETON}`} style={{ inlineSize: `${w}rem` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div>
        <div className={`mb-3.5 mt-1.5 h-3 w-24 rounded ${SKELETON}`} />
        <div className={`${PRODUCT_GRID} ${PRODUCT_COLS}`}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`${PRODUCT_CARD} ${i > 3 ? 'max-md:hidden' : ''}`}>
              <div className={`${PRODUCT_PICTURE} ${SKELETON}`} />
              <div className="grid flex-1 gap-2 lg:flex-none lg:px-0.5 lg:pb-2">
                <div className={`h-3.5 w-3/4 rounded ${SKELETON}`} />
                <div className={`h-3.5 w-1/3 rounded ${SKELETON}`} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const completionGroup = completions.length > 0 && (
    <div role="group" aria-labelledby={`${ids}-completions`}>
      <GroupLabel id={`${ids}-completions`}>{t('suggestions')}</GroupLabel>
      <div className="flex flex-wrap gap-2">
        {completions.map((entry) => chip(entry, <ArrowUpLeft className={`size-3.5 shrink-0 rtl:-scale-x-100 ${MUTED}`} aria-hidden="true" />))}
      </div>
    </div>
  );

  // ── Results ───────────────────────────────────────────────────────────
  const withWords = completions.length > 0 || collections.length > 0;
  // The products of an answer. Smart search may add "related" products after
  // the ones that match the words (`search_meta.near_ids`): they get their
  // own group, in the same keyboard order. Without them: one group, as before.
  const near = nearIdSet(data?.searchMeta);
  const related = near ? products.filter(({ option }) => near.has(option.product.id)) : [];
  const matching = related.length > 0 ? products.filter(({ option }) => !near!.has(option.product.id)) : products;
  const productGroup = (list: typeof products, key: 'products' | 'related', className: string) => (
    <div role="group" aria-labelledby={`${ids}-${key}`} className={className} {...(key === 'related' ? { 'data-search-related': '' } : {})}>
      <GroupLabel id={`${ids}-${key}`}>{t(key === 'related' ? 'relatedHeading' : 'products')}</GroupLabel>
        <div className={`${PRODUCT_GRID} ${withWords ? PRODUCT_COLS : PRODUCT_COLS_WIDE}`}>
          {list.map(({ option, index }) => {
            const image = option.product.images[0]?.url ? resolveMediaUrl(option.product.images[0].url) : '';
            const amount = Number(option.product.base_price);
            return (
              <Link
                key={option.product.id}
                href={option.href}
                prefetch={false}
                {...optionProps(index)}
                onClick={panel.followed}
                className={`group ${PRODUCT_CARD} ${ROW_ACTIVE}`}
                data-search-product=""
              >
                {/* The picture keeps its own white ground: it does not change with the row behind it. */}
                <span
                  className={`${PRODUCT_PICTURE} border border-[var(--sp-border)] bg-white transition-colors group-data-[active=true]:border-[var(--sp-fg)] motion-reduce:transition-none`}
                >
                  {image ? (
                    <StoreImage
                      src={image}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 300px, 56px"
                      loading="eager"
                      unoptimized={isSvgSrc(image)}
                      className="object-contain p-0.5 lg:p-2"
                    />
                  ) : null}
                </span>
                <span className="grid min-w-0 flex-1 content-start gap-0.5 lg:flex-none lg:gap-1 lg:px-0.5 lg:pb-1">
                  <span className="line-clamp-2 text-sm leading-snug">
                    <Highlighted title={option.title} words={words} />
                  </span>
                  {Number.isFinite(amount) && amount > 0 && currency ? (
                    <span className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
                      {cardSettings?.price_prefix === 'from' ? <span className={`text-xs ${MUTED}`}>{tList('priceFrom')}</span> : null}
                      <span className="font-semibold tabular-nums">{price(amount, currency, option.product.tax_rate_bp)}</span>
                      <PriceTaxSuffix className={`text-[0.6875rem] ${MUTED}`} taxRateBp={option.product.tax_rate_bp} />
                    </span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </div>
    </div>
  );
  const productsClass = withWords ? 'min-w-0' : 'min-w-0 md:col-span-2';
  const results = (
    <div
      className={`${COLUMNS} transition-opacity motion-reduce:transition-none ${stale ? 'opacity-60' : ''}`}
      aria-busy={stale || undefined}
    >
      {withWords && (
        <div className="grid min-w-0 content-start gap-6">
          {completionGroup || null}
          {collections.length > 0 && (
            <div role="group" aria-labelledby={`${ids}-collections`} className="min-w-0">
              <GroupLabel id={`${ids}-collections`}>{t('collections')}</GroupLabel>
              {/* Phones: one row of chips that scrolls sideways, so the products follow at once. From md: a list. */}
              <div className={`${CHIP_SCROLLER} md:grid md:gap-0.5 md:overflow-visible`}>
                {collections.map(({ option, index }) => (
                  <Link
                    key={option.href}
                    href={option.href}
                    prefetch={false}
                    {...optionProps(index)}
                    onClick={panel.followed}
                    className={`flex min-h-11 max-w-[80vw] shrink-0 items-center gap-2 border border-[var(--sp-border)] px-3.5 text-sm ${RADIUS} ${ROW_ACTIVE} data-[active=true]:border-[var(--sp-fg)] md:max-w-none md:rounded-s-none md:border-0 md:border-s-[3px] md:border-transparent md:px-2.5 md:data-[active=true]:border-[var(--sp-accent)]`}
                  >
                    <span className="min-w-0 truncate font-medium">
                      <Highlighted title={option.title} words={words} />
                    </span>
                    {typeof option.count === 'number' && (
                      <span className={`shrink-0 rounded-full px-2 py-1 text-[0.6875rem] font-medium leading-none tabular-nums ${SURFACE} ${MUTED}`}>
                        {option.count}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {products.length > 0 &&
        (related.length === 0 ? (
          productGroup(products, 'products', productsClass)
        ) : (
          <div className={`grid content-start gap-6 ${productsClass}`}>
            {matching.length > 0 && productGroup(matching, 'products', 'min-w-0')}
            {productGroup(related, 'related', 'min-w-0')}
          </div>
        ))}
    </div>
  );

  // ── Nothing found ─────────────────────────────────────────────────────
  const empty = (
    <div className={COLUMNS_WIDE_START}>
      <div className="grid content-start gap-6">
        <div className="flex items-start gap-4" role="presentation">
          <span
            className="grid size-12 shrink-0 place-items-center rounded-full"
            style={{ backgroundColor: 'color-mix(in srgb, var(--sp-accent) 35%, transparent)' }}
            aria-hidden="true"
          >
            <SearchX className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-snug md:text-xl" style={{ fontFamily: 'var(--theme-font-heading, inherit)' }}>
              <WithQuery text={t.raw('noResultsTitle') as string} query={typed} />
            </p>
            <p className={`mt-4 ${LABEL}`}>{t('tipsTitle')}</p>
            <ul className={`mt-2 grid gap-1.5 text-sm ${MUTED}`}>
              {[t('tipSpelling'), t('tipFewer'), ...(shortcuts.length > 0 ? [t('tipBrowse')] : [])].map((tip) => (
                <li key={tip} className="flex gap-2.5">
                  <span className="mt-[0.55em] size-1 shrink-0 rounded-full bg-current" aria-hidden="true" />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        {completionGroup || null}
      </div>
      <div className="grid content-start gap-6">
        {shortcutTiles(false) || null}
        <Link
          href={panel.config.action}
          prefetch={false}
          onClick={panel.close}
          className={`inline-flex min-h-12 w-full items-center justify-center gap-2.5 px-6 text-sm font-semibold bg-[var(--sp-accent)] text-[var(--sp-on-accent)] ring-offset-2 ring-offset-[var(--sp-bg)] transition-shadow hover:ring-2 hover:ring-[var(--sp-fg)] motion-reduce:transition-none md:w-auto md:justify-self-start ${FOCUS_RING}`}
          style={BUTTON_RADIUS}
        >
          {t('browseAll')}
          <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );

  // ── The endpoint failed: the plain search still works ─────────────────
  const failed = (
    <div className="grid justify-items-start gap-4" role="alert">
      <p className={`text-sm ${MUTED}`}>{t('error')}</p>
      <button
        type="button"
        onClick={panel.submit}
        className={`inline-flex min-h-11 items-center gap-2 px-5 text-sm font-semibold ${RADIUS} bg-[var(--sp-accent)] text-[var(--sp-on-accent)] ${FOCUS_RING}`}
        style={BUTTON_RADIUS}
      >
        <Search className="size-4" aria-hidden="true" />
        <span>
          <WithQuery text={t.raw('searchFor') as string} query={typed} />
        </span>
      </button>
    </div>
  );

  const announce =
    view === 'loading' ? t('loading') : view === 'results' || view === 'empty' ? t('announce', { count: data?.total ?? 0 }) : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-search-panel={view}>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      {/* The related-only notice names the typed text: it is held back while the answer on screen is still the one of an earlier text. */}
      {view === 'results' && meta && (meta.corrected || meta.relaxed || (meta.nearOnly && !stale)) ? (
        <p
          className={`mb-5 flex items-start gap-2.5 border-s-[3px] border-[var(--sp-accent)] ps-3 text-sm ${MUTED}`}
          data-search-meta={data?.searchMeta?.mode}
        >
          <span>
            {meta.nearOnly ? (
              <WithQuery text={t.raw('nearOnly') as string} query={typed} />
            ) : meta.corrected ? (
              <WithQuery text={tList.raw('searchCorrected') as string} query={meta.corrected} />
            ) : (
              tList('searchRelaxed')
            )}
          </span>
        </p>
      ) : null}
      <div id={panel.listId} role="listbox" aria-label={t('dialogLabel')} className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 md:flex-none">
          <StateView key={view}>
            {view === 'start' ? start : view === 'loading' ? skeleton : view === 'error' ? failed : view === 'empty' ? empty : results}
          </StateView>
        </div>
        {(view === 'results' || view === 'loading') && (
          <div
            role="presentation"
            // Phones: the bar stays at the bottom of the sheet, the list fades out under it.
            className="sticky bottom-0 -mx-4 mt-6 flex items-center justify-between gap-6 bg-[var(--sp-bg)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-8 before:bg-gradient-to-t before:from-[var(--sp-bg)] before:to-transparent sm:-mx-6 sm:px-6 md:static md:mx-0 md:mt-6 md:border-t md:border-[var(--sp-border)] md:px-0 md:pb-0 md:pt-4 md:before:hidden"
          >
            <p className={`hidden items-center gap-4 text-xs lg:flex ${MUTED}`} aria-hidden="true">
              <KeyHint keys={['↑', '↓']} label={t('keyNavigate')} />
              <KeyHint keys={[<CornerDownLeft key="enter" className="size-3" />]} label={t('keySelect')} />
              <KeyHint keys={['esc']} label={t('keyClose')} />
            </p>
            {all ? (
              <Link
                href={all.option.href}
                prefetch={false}
                {...optionProps(all.index)}
                onClick={panel.followed}
                className={`ms-auto inline-flex min-h-12 items-center justify-center gap-2.5 px-6 text-sm font-semibold bg-[var(--sp-accent)] text-[var(--sp-on-accent)] ring-offset-2 ring-offset-[var(--sp-bg)] transition-shadow data-[active=true]:ring-2 data-[active=true]:ring-[var(--sp-fg)] hover:ring-2 hover:ring-[var(--sp-fg)] motion-reduce:transition-none w-full md:w-auto`}
                style={BUTTON_RADIUS}
                data-search-all=""
              >
                <span>{t('showAll', { count: all.option.total })}</span>
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Link>
            ) : (
              // Same measures as the button, so the panel does not move when the answer arrives.
              <span className={`ms-auto block h-12 w-full md:w-56 ${SKELETON}`} style={BUTTON_RADIUS} aria-hidden="true" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function KeyHint({ keys, label }: { keys: ReactNode[]; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {keys.map((key, i) => (
        <kbd
          key={i}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-[var(--sp-border)] px-1 font-sans text-[0.6875rem] font-medium"
        >
          {key}
        </kbd>
      ))}
      <span>{label}</span>
    </span>
  );
}

// ── Frame 1: the panel of an inline field ────────────────────────────────

/**
 * The wide panel under the header. Rendered next to the search form, so it
 * is positioned against the header (the nearest positioned ancestor) and
 * spans its full width. `formRef` is the field's form: a press or a focus
 * outside of both closes the panel.
 */
export function SearchDropdown({
  panel,
  look,
  formRef,
  dir,
}: {
  panel: SearchPanelState;
  look?: SearchPanelLook;
  formRef: RefObject<HTMLElement | null>;
  dir: 'ltr' | 'rtl';
}) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const entered = useEntered();
  const { close } = panel;

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (!target || root.current?.contains(target) || formRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside, { passive: true });
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [close, formRef]);

  // The panel opens right under the row of the field, over whatever the
  // header shows below it (the menu row): nothing stands between the typed
  // text and its results. Without a measurable row it opens under the header.
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const form = formRef.current;
      const host = root.current?.offsetParent;
      if (!form || !host) return;
      const field = form.getBoundingClientRect();
      // The row: the nearest ancestor that is taller than the field itself.
      let row: Element | null = form.parentElement;
      while (row && row !== host && row.getBoundingClientRect().height <= field.height + 1) row = row.parentElement;
      if (!row || row === host || field.height === 0) {
        setTop(null);
        return;
      }
      setTop(Math.round(row.getBoundingClientRect().bottom - host.getBoundingClientRect().top));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [formRef]);

  // The height follows the content with a short transition instead of a jump.
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={root}
      dir={dir}
      className="absolute inset-x-0 top-full z-40 hidden md:block"
      style={top === null ? undefined : { top }}
      data-search-dropdown=""
      // Escape from a control inside the panel closes it too (the field handles its own keys).
      onKeyDown={(event) => {
        if (event.key === 'Escape') panel.onKeyDown(event);
      }}
    >
      {/* The page under the panel is dimmed; a press there closes it. */}
      <div
        className={`absolute inset-x-0 top-0 h-screen bg-black/30 ${ENTER} ${entered ? 'opacity-100' : 'opacity-0'}`}
        aria-hidden="true"
        onMouseDown={close}
      />
      <div
        className={`relative border-y border-[var(--sp-border)] shadow-[0_24px_48px_-24px_rgba(0,0,0,0.35)] ${ENTER} ${entered ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'}`}
        style={lookVars(look)}
      >
        <div
          className="overflow-hidden transition-[height] duration-200 ease-out motion-reduce:transition-none"
          style={height === null ? undefined : { height }}
        >
          <div
            ref={scroller}
            className="mx-auto flex max-h-[min(calc(100dvh-8rem),44rem)] w-full flex-col overflow-y-auto overscroll-contain px-4 py-6 sm:px-6 lg:px-8"
            style={{ maxWidth: 'var(--theme-container-max)' }}
          >
            <SearchPanelBody panel={panel} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Frame 2: the dialog with its own field ───────────────────────────────

export interface SearchSheetProps {
  panel: SearchPanelState;
  look?: SearchPanelLook;
  inputRef: RefObject<HTMLInputElement | null>;
  /** The listing: the form posts there without the panel's script. */
  action: string;
  placeholder: string;
  inputLabel: string;
  dir: 'ltr' | 'rtl';
  /** Gets the focus back when the dialog closes. */
  returnFocus?: RefObject<HTMLElement | null>;
}

export function SearchSheet({ panel, look, inputRef, action, placeholder, inputLabel, dir, returnFocus }: SearchSheetProps) {
  const t = useTranslations('smartSearch');
  const tCommon = useTranslations('common');
  const dialog = useRef<HTMLDivElement>(null);
  const entered = useEntered();
  const { close } = panel;
  // Theme variables are scoped to `.store-root`; the header's backdrop
  // filter would also confine a fixed element, so the dialog is portaled.
  // (The dialog only ever renders in the browser, after a press.)
  const [target] = useState<Element | null>(() =>
    typeof document === 'undefined' ? null : (document.querySelector('.store-root') ?? document.body),
  );

  // While open: the page behind does not scroll, the focus sits in the
  // field and goes back to the opener afterwards.
  useEffect(() => {
    if (!target) return;
    const opener = returnFocus?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      if (opener?.isConnected) opener.focus();
    };
  }, [target, inputRef, returnFocus]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // The arrow keys and Enter belong to the field; Escape closes from anywhere.
    if (event.target === inputRef.current || event.key === 'Escape') panel.onKeyDown(event);
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    // Tab stays inside the dialog.
    const stops = [...(dialog.current?.querySelectorAll<HTMLElement>('input, button, a[href]') ?? [])].filter(
      (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled') && el.getClientRects().length > 0,
    );
    if (stops.length === 0) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const current = document.activeElement;
    if (event.shiftKey && (current === first || !dialog.current?.contains(current))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!target) return null;
  const typed = panel.query.trim();

  return createPortal(
    <div dir={dir} className="fixed inset-0 z-[70]" data-search-sheet="">
      <div
        className={`absolute inset-0 hidden bg-black/40 md:block ${ENTER} ${entered ? 'opacity-100' : 'opacity-0'}`}
        aria-hidden="true"
        onMouseDown={close}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t('dialogLabel')}
        onKeyDown={onKeyDown}
        className={`absolute inset-0 flex flex-col md:bottom-auto md:max-h-[min(88dvh,46rem)] md:border-b md:border-[var(--sp-border)] md:shadow-[0_24px_48px_-24px_rgba(0,0,0,0.4)] ${ENTER} ${entered ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0 md:-translate-y-2'}`}
        style={lookVars(look)}
      >
        <div className="border-b border-[var(--sp-border)]">
          <div
            className="mx-auto flex w-full items-center gap-2 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 md:py-5 lg:px-8"
            style={{ maxWidth: 'var(--theme-container-max)' }}
          >
            <form
              role="search"
              method="get"
              action={action}
              onSubmit={panel.onSubmit}
              className={`flex h-12 min-w-0 flex-1 items-center border border-[var(--sp-border)] ${RADIUS} focus-within:border-[var(--sp-fg)] md:h-14`}
            >
              <Search className={`ms-3.5 size-5 shrink-0 md:ms-4 ${MUTED}`} aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                name="search"
                value={panel.query}
                onChange={(event) => panel.setQuery(event.target.value)}
                maxLength={100}
                placeholder={placeholder}
                aria-label={inputLabel}
                role="combobox"
                aria-expanded="true"
                aria-controls={panel.listId}
                aria-autocomplete="list"
                aria-activedescendant={panel.activeIndex >= 0 ? panel.optionId(panel.activeIndex) : undefined}
                enterKeyHint="search"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                // 16 px: a smaller field makes iOS zoom the page on focus.
                className="h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none md:text-lg [&::-webkit-search-cancel-button]:hidden"
              />
              {typed ? (
                <button
                  type="button"
                  aria-label={t('clearInput')}
                  onClick={() => {
                    panel.setQuery('');
                    inputRef.current?.focus();
                  }}
                  className={`inline-flex size-11 shrink-0 items-center justify-center ${RADIUS} ${MUTED} hover:text-[var(--sp-fg)] ${FOCUS_RING}`}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </form>
            <button
              type="button"
              onClick={close}
              aria-label={t('close')}
              className={`inline-flex min-h-11 shrink-0 items-center px-2 text-sm font-medium ${RADIUS} ${FOCUS_RING}`}
            >
              {tCommon('close')}
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <div
            className="mx-auto flex w-full flex-1 flex-col px-4 pt-5 sm:px-6 md:pb-6 lg:px-8"
            style={{ maxWidth: 'var(--theme-container-max)' }}
          >
            <SearchPanelBody panel={panel} />
            {/* Results end with their own bar; the other states keep a little air. */}
            <div className="h-5 shrink-0 md:hidden" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>,
    target,
  );
}

/** Listing URL of the typed text (the "show all" target), for hosts that need it. */
export { listingSearchHref };
