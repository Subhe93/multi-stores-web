// Props of the catalog product blocks. Types only.

import type { QuoteLabels } from '@/lib/quoteRequest/text';

export interface CatalogBlockBase {
  settings: Record<string, unknown>;
  content: Record<string, unknown>;
  locale: string;
  primaryLocale: string;
  pathPrefix?: string;
  storeSlug: string;
  /** Whether the section was rendered with a product in context. */
  hasProduct: boolean;
  builderPreview?: boolean;
}

/** The two tax notes ("excl. VAT" / "incl. VAT"); which one shows follows the store's tax setting. */
export interface VatWords {
  excl: string;
  incl: string;
}

export interface CatalogGridProps extends CatalogBlockBase {
  labels: Pick<QuoteLabels, 'grid' | 'drawer'>;
  vat: VatWords;
}

export interface CatalogTiersProps extends CatalogBlockBase {
  labels: QuoteLabels['tiers'];
  vat: VatWords;
}

export interface CatalogFactsProps extends CatalogBlockBase {
  labels: QuoteLabels['facts'];
}

export interface CatalogVersionsProps extends CatalogBlockBase {
  labels: QuoteLabels['versions'];
}
