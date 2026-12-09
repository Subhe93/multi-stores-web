// Texts of the `catalog_quote` store app on the storefront (plans/
// namez-business/PHASE6-DESIGN.md, sections 0 and 6.1).
//
// They live outside `src/i18n/messages/*.json` on purpose: that whole file is
// serialized into every store page, so a namespace there would change the
// page payload of every store. These files are read by the app's own server
// components only and reach its client components as a `labels` prop.
//
// SERVER SIDE ONLY: never import this file from a client component (it would
// put all six locale files into a client chunk). Client code imports the
// type and the `fill` helper from `./text`.

import en from '@/i18n/quoteRequest/en.json';
import ar from '@/i18n/quoteRequest/ar.json';
import tr from '@/i18n/quoteRequest/tr.json';
import de from '@/i18n/quoteRequest/de.json';
import fr from '@/i18n/quoteRequest/fr.json';
import sv from '@/i18n/quoteRequest/sv.json';
import type { QuoteLabels } from './text';

export const QUOTE_LABEL_LOCALES = ['en', 'ar', 'tr', 'de', 'fr', 'sv'] as const;

const TABLE: Record<(typeof QUOTE_LABEL_LOCALES)[number], QuoteLabels> = { en, ar, tr, de, fr, sv };

/**
 * The texts of a locale. A locale without its own file (`ku`, anything
 * unknown) gets English, the rule of `src/i18n/loadMessages.ts`. A regional
 * code uses its base language (`de-AT` -> `de`).
 */
export function loadQuoteLabels(locale: string | null | undefined): QuoteLabels {
  const code = (locale ?? '').toLowerCase();
  const base = code.split(/[-_]/)[0];
  if (Object.hasOwn(TABLE, code)) return TABLE[code as keyof typeof TABLE];
  if (Object.hasOwn(TABLE, base)) return TABLE[base as keyof typeof TABLE];
  return TABLE.en;
}
