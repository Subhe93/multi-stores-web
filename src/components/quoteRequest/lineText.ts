// Display helpers of a priced request line. Pure.

import type { QuotePreviewLine } from '@/lib/quoteRequest/api';

/**
 * The variant of a line in one string: its option values as the server
 * labelled them, else colour and size.
 */
export function lineDetail(line: Pick<QuotePreviewLine, 'options' | 'colour' | 'size'>): string {
  const fromOptions = (line.options ?? [])
    .map((o) => o?.value_label || o?.value)
    .filter((v): v is string => typeof v === 'string' && v !== '');
  if (fromOptions.length) return fromOptions.join(' / ');
  return [line.colour, line.size].filter((v): v is string => typeof v === 'string' && v !== '').join(' / ');
}

export interface QuoteLineGroup<T> {
  product_id: string;
  title: string;
  lines: T[];
}

/** Lines grouped by product (the model), in the order of their first line. */
export function groupByProduct<T extends { product_id: string; title: string }>(lines: readonly T[]): QuoteLineGroup<T>[] {
  const groups = new Map<string, QuoteLineGroup<T>>();
  for (const line of lines) {
    let group = groups.get(line.product_id);
    if (!group) {
      group = { product_id: line.product_id, title: line.title, lines: [] };
      groups.set(line.product_id, group);
    }
    group.lines.push(line);
  }
  return [...groups.values()];
}
