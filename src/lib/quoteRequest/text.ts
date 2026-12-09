// Shape of the quote-request texts and the one helper the client components
// need. Type-only import of the English file: nothing of it is bundled.

import type en from '@/i18n/quoteRequest/en.json';

export type QuoteLabels = typeof en;

/** Replaces `{name}` placeholders; an unknown placeholder stays as written. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : whole));
}
