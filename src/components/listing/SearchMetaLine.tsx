// Smart search: the "Showing results for …" / "Did you mean …" line of a
// product listing (see lib/searchMeta.ts). No hook and no state, so the
// server routes and the client listings render the same markup.
//
// Renders nothing without a `search_meta` worth telling (absent block,
// mode `exact`), so a store without the app keeps today's markup.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { searchMetaView, splitQuerySlot, type SearchMeta, type SearchMetaLabels } from '@/lib/searchMeta';

const LINK_STYLE = { color: 'var(--theme-colors-link, var(--theme-colors-price, var(--store-primary, #2563eb)))' };

function withSlot(text: string, slot: ReactNode, key: string): ReactNode {
  const [before, after] = splitQuerySlot(text);
  return (
    <span key={key}>
      {before}
      {slot}
      {after}
    </span>
  );
}

export function SearchMetaLine({
  meta,
  labels,
  empty,
  term,
  hrefFor,
  onPick,
  className = 'text-sm text-gray-500 mb-4',
}: {
  meta: SearchMeta | null | undefined;
  /** Read only when there is a line to show (`searchMetaLabels`). */
  labels: () => SearchMetaLabels;
  /** The listing shows no product. */
  empty?: boolean;
  /** The text searched for: named by the "related products only" sentence. */
  term?: string;
  /** Listing URL of a suggested query (server-rendered listings). */
  hrefFor?: (query: string) => string;
  /** In-page search of a suggested query (the filtered listing). */
  onPick?: (query: string) => void;
  className?: string;
}) {
  const view = searchMetaView(meta, { empty });
  if (!view) return null;
  const text = labels();

  const parts: ReactNode[] = [];
  if (view.corrected) {
    // <bdi>: a Latin query inside an RTL sentence keeps its own direction.
    parts.push(withSlot(text.corrected, <bdi className="font-semibold">{view.corrected}</bdi>, 'corrected'));
  }
  if (view.nearOnly && text.nearOnly) {
    parts.push(term ? withSlot(text.nearOnly, <bdi className="font-semibold">{term}</bdi>, 'near-only') : <span key="near-only">{text.nearOnly.replace('{query}', '')}</span>);
  }
  if (view.relaxed && text.relaxed) parts.push(<span key="relaxed">{text.relaxed}</span>);
  if (view.suggestions && (hrefFor || onPick)) {
    const links = view.suggestions.map((query, i) => (
      <span key={query}>
        {i > 0 && ', '}
        {onPick ? (
          <button type="button" className="font-semibold hover:underline" style={LINK_STYLE} onClick={() => onPick(query)}>
            <bdi>{query}</bdi>
          </button>
        ) : (
          <Link href={hrefFor!(query)} className="font-semibold hover:underline" style={LINK_STYLE}>
            <bdi>{query}</bdi>
          </Link>
        )}
      </span>
    ));
    parts.push(withSlot(text.didYouMean, links, 'suggestions'));
  }
  if (parts.length === 0) return null;

  return (
    <p className={className} data-search-meta={meta!.mode} {...(view.nearOnly ? { 'data-search-near-only': '' } : {})}>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && ' '}
          {part}
        </span>
      ))}
    </p>
  );
}
