// Smart search: the divider between the products that match the search
// words and the "related" ones the search added after them (`search_meta`
// with `semantic`, see lib/searchMeta.ts). It sits inside the product grid
// as a full-width row, before the first related product.
//
// No hook and no state, so the server routes and the client listings render
// the same markup. Never rendered without related products.

import type { RelatedLabels } from '@/lib/searchMeta';

/** Marks the divider among the children of a product grid (it is not a card). */
export const RELATED_DIVIDER_ATTR = 'data-related-divider';

const MUTED = { color: 'color-mix(in srgb, currentColor 62%, transparent)' };

export function RelatedDivider({ labels, first }: { labels: Pick<RelatedLabels, 'heading' | 'hint'>; /** No product stands before it. */ first?: boolean }) {
  return (
    <div
      className={first ? 'col-span-full pb-1' : 'col-span-full mt-4 border-t pb-1 pt-6 md:mt-6 md:pt-8'}
      style={{ gridColumn: '1 / -1', borderColor: 'var(--theme-colors-border, #e5e7eb)' }}
      data-related-divider=""
    >
      <h2 className="text-lg font-bold leading-tight tracking-tight md:text-xl" style={{ fontFamily: 'var(--theme-font-heading, inherit)' }}>
        {labels.heading}
      </h2>
      {labels.hint ? (
        <p className="mt-1 max-w-prose text-sm leading-relaxed" style={MUTED}>
          {labels.hint}
        </p>
      ) : null}
    </div>
  );
}

/** The product cards of a grid, without the divider (child index = product index). */
export function gridCards(grid: Element | null | undefined): Element[] {
  return grid ? Array.from(grid.children).filter((el) => !el.hasAttribute(RELATED_DIVIDER_ATTR)) : [];
}
