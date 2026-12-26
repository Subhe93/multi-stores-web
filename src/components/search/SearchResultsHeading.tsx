// Smart search (store app `smart_search`): the heading of a results page
// (/products?search=...) and its "nothing found" state. They replace the
// generic page banner and the thin "showing results for" line: the term,
// the count and what the search did with the text stand together on top.
//
// No hook and no state, so the server route and the filtered listing
// (client) render the same markup. Only rendered for a store with the app
// on; every other listing keeps today's markup.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, SearchX } from 'lucide-react';
import { searchMetaView, splitQuerySlot, type SearchMeta } from '@/lib/searchMeta';

/** Texts of the heading; the ones with a `{query}` slot are raw messages. */
export interface SearchHeadingLabels {
  eyebrow: string;
  /** "Search results for {query}" (the accessible reading of the title). */
  resultsFor: string;
  /** "You searched for {query}." */
  youSearched: string;
  /** "Showing results for {query}" */
  corrected: string;
  relaxed: string;
  /** "Did you mean {query}?" */
  didYouMean: string;
  /** "No product contains {query}. Showing related products." */
  nearOnly: string;
  clearSearch: string;
  /** "No results for {query}" */
  noResultsTitle: string;
  tipsTitle: string;
  tips: string[];
  browseAll: string;
}

/** The texts from a translator with `raw` (root translator: namespaces as given). */
export function searchHeadingLabels(
  t: { raw: (key: string) => unknown },
  ns: { search: string; listing: string } = { search: 'smartSearch.', listing: 'listing.' },
): SearchHeadingLabels {
  const text = (key: string) => {
    const value = t.raw(key);
    return typeof value === 'string' ? value : '';
  };
  return {
    eyebrow: text(`${ns.search}resultsEyebrow`),
    resultsFor: text(`${ns.search}resultsFor`),
    youSearched: text(`${ns.search}youSearched`),
    corrected: text(`${ns.listing}searchCorrected`),
    relaxed: text(`${ns.listing}searchRelaxed`),
    didYouMean: text(`${ns.listing}searchDidYouMean`),
    nearOnly: text(`${ns.search}nearOnly`),
    clearSearch: text(`${ns.search}clearSearch`),
    noResultsTitle: text(`${ns.search}noResultsTitle`),
    tipsTitle: text(`${ns.search}tipsTitle`),
    tips: [text(`${ns.search}tipSpelling`), text(`${ns.search}tipFewer`)].filter(Boolean),
    browseAll: text(`${ns.search}browseAll`),
  };
}

const MUTED = { color: 'color-mix(in srgb, currentColor 62%, transparent)' };
const PRIMARY = 'var(--theme-colors-primary, var(--store-primary, #2563eb))';
/** The theme's accent (the brand's highlight colour), else its primary. */
const ACCENT = `var(--theme-colors-accent, ${PRIMARY})`;

/** Look of a control beside the title (a button or a link). */
export const HEADING_ACTION_CLASS =
  'inline-flex min-h-11 items-center gap-2 border px-4 text-sm font-semibold transition-colors hover:border-current motion-reduce:transition-none';
export const HEADING_ACTION_STYLE = {
  borderColor: 'var(--theme-colors-border, #e5e7eb)',
  borderRadius: 'var(--theme-radius-button, var(--theme-radius-md, 0.5rem))',
};

function Slot({ text, children }: { text: string; children: ReactNode }) {
  const [before, after] = splitQuerySlot(text);
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}

/** Look of the quiet control beside it (clear search): a text link, so one button leads. */
export const HEADING_LINK_CLASS =
  'inline-flex min-h-11 items-center px-2 text-sm font-medium underline underline-offset-4 opacity-70 transition-opacity hover:opacity-100 motion-reduce:transition-none';

/** A suggested query: a link (server listing) or a button (filtered listing). */
function Suggestion({ query, hrefFor, onPick }: { query: string; hrefFor?: (q: string) => string; onPick?: (q: string) => void }) {
  const className = 'font-semibold underline underline-offset-4';
  if (onPick) {
    return (
      <button type="button" className={className} onClick={() => onPick(query)}>
        <bdi>{query}</bdi>
      </button>
    );
  }
  return hrefFor ? (
    <Link href={hrefFor(query)} className={className}>
      <bdi>{query}</bdi>
    </Link>
  ) : (
    <bdi className="font-semibold">{query}</bdi>
  );
}

export interface SearchResultsHeadingProps {
  /** The text the shopper searched for. */
  term: string;
  /** "57 products", already formatted; absent = no count (nothing found). */
  countText?: string;
  meta: SearchMeta | null | undefined;
  labels: SearchHeadingLabels;
  /** The listing shows no product. */
  empty?: boolean;
  /** A newer answer is on its way (filtered listing). */
  busy?: boolean;
  hrefFor?: (query: string) => string;
  onPick?: (query: string) => void;
  /** Controls beside the title (change search, clear search). */
  actions?: ReactNode;
}

export function SearchResultsHeading({ term, countText, meta, labels, empty, busy, hrefFor, onPick, actions }: SearchResultsHeadingProps) {
  const view = searchMetaView(meta, { empty });
  // The results are those of the corrected text: that is the title.
  const shown = view?.corrected || term;
  const [before, after] = splitQuerySlot(labels.resultsFor);
  return (
    <header className="mb-6 md:mb-8" data-search-heading="">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em]" style={MUTED} aria-hidden="true">
            {labels.eyebrow}
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1
              className="min-w-0 break-words text-3xl font-extrabold leading-tight tracking-tight md:text-4xl"
              style={{ fontFamily: 'var(--theme-font-heading, inherit)' }}
            >
              {/* The whole sentence is read out; the eye gets the term alone (the line above names the page). */}
              <span className="sr-only">{before}</span>
              <bdi data-search-term="">“{shown}”</bdi>
              <span className="sr-only">{after}</span>
            </h1>
            {countText ? (
              <p className="text-base tabular-nums transition-opacity motion-reduce:transition-none" style={{ ...MUTED, opacity: busy ? 0.5 : 1 }} data-search-count="">
                {countText}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{actions}</div> : null}
      </div>

      {view && (view.corrected || view.relaxed || view.suggestions || view.nearOnly) ? (
        <p
          // As wide as its sentence: a notice, not a bar that ends in the middle of the page.
          className="mt-5 w-fit max-w-full border-s-[3px] py-2.5 pe-5 ps-4 text-sm leading-relaxed md:text-base"
          style={{ borderColor: ACCENT, backgroundColor: `color-mix(in srgb, ${ACCENT} 18%, transparent)` }}
          data-search-meta={meta?.mode}
          {...(view.nearOnly ? { 'data-search-near-only': '' } : {})}
        >
          {view.nearOnly ? (
            <Slot text={labels.nearOnly}>
              <bdi className="font-semibold">{term}</bdi>
            </Slot>
          ) : null}
          {view.corrected ? (
            <>
              <Slot text={labels.youSearched}>
                <bdi className="font-semibold">{term}</bdi>
              </Slot>{' '}
              <Slot text={labels.corrected}>
                <bdi className="font-semibold">{view.corrected}</bdi>
              </Slot>
            </>
          ) : null}
          {view.relaxed ? labels.relaxed : null}
          {view.suggestions && (hrefFor || onPick) ? (
            <>
              {view.relaxed ? ' ' : null}
              <Slot text={labels.didYouMean}>
                {view.suggestions.map((query, i) => (
                  <span key={query}>
                    {i > 0 && ', '}
                    <Suggestion query={query} hrefFor={hrefFor} onPick={onPick} />
                  </span>
                ))}
              </Slot>
            </>
          ) : null}
        </p>
      ) : null}
    </header>
  );
}

/**
 * The results page found nothing: what to try next. `children` are the
 * listing's own controls (reset filters, clear search).
 */
export function SearchZeroState({
  term,
  labels,
  browseHref,
  children,
}: {
  term: string;
  labels: SearchHeadingLabels;
  /** The whole catalogue. */
  browseHref: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-xl justify-items-center gap-5 py-14 text-center md:py-20" data-search-zero="">
      <span
        className="grid size-16 place-items-center rounded-full"
        style={{ backgroundColor: `color-mix(in srgb, ${ACCENT} 30%, transparent)` }}
        aria-hidden="true"
      >
        <SearchX className="size-7" />
      </span>
      <h2 className="text-xl font-bold leading-snug md:text-2xl" style={{ fontFamily: 'var(--theme-font-heading, inherit)' }}>
        <Slot text={labels.noResultsTitle}>
          <bdi>“{term}”</bdi>
        </Slot>
      </h2>
      <div className="grid gap-2 text-sm" style={MUTED}>
        <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.1em]">{labels.tipsTitle}</p>
        <ul className="grid gap-1">
          {labels.tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-3">
        {children}
        <Link
          href={browseHref}
          className="inline-flex min-h-11 items-center gap-2 px-5 text-sm font-semibold"
          style={{
            backgroundColor: PRIMARY,
            color: 'var(--theme-colors-primaryContrast, var(--store-primary-contrast, #fff))',
            borderRadius: 'var(--theme-radius-button, var(--theme-radius-md, 0.5rem))',
          }}
        >
          {labels.browseAll}
          <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
