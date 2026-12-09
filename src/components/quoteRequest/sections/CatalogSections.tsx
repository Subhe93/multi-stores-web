// Server-safe wrappers of the catalog product blocks (store app
// `catalog_quote`). Each one loads the texts of the page locale and hands the
// one group its block needs to the lazy client component, so the six locale
// files never reach a client chunk of the storefront and a block's code is
// requested only where the block is placed.
//
// The product itself is NOT passed on: every block reads the page's shared
// product state. Only "is there a product" crosses the boundary.

import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import type { SectionRenderProps } from '@/themes/types';
import type { CatalogBlockBase } from './catalogProps';
import { CatalogFactsLazy, CatalogGridLazy, CatalogTiersLazy, CatalogVersionsLazy } from './lazyCatalog';

function base(props: SectionRenderProps): CatalogBlockBase {
  return {
    settings: props.settings ?? {},
    content: props.content ?? {},
    locale: props.locale,
    primaryLocale: props.primaryLocale,
    storeSlug: props.storeSlug,
    hasProduct: Boolean(props.product),
    // Passed only when the renderer passed them, like every other section.
    ...(props.pathPrefix !== undefined ? { pathPrefix: props.pathPrefix } : null),
    ...(props.builderPreview !== undefined ? { builderPreview: props.builderPreview } : null),
  };
}

export function CatalogGridSection(props: SectionRenderProps) {
  const labels = loadQuoteLabels(props.locale);
  return (
    <CatalogGridLazy
      {...base(props)}
      labels={{ grid: labels.grid, drawer: labels.drawer }}
      vat={{ excl: labels.basket.exclVat, incl: labels.basket.inclVat }}
    />
  );
}

export function CatalogTiersSection(props: SectionRenderProps) {
  const labels = loadQuoteLabels(props.locale);
  return <CatalogTiersLazy {...base(props)} labels={labels.tiers} vat={{ excl: labels.basket.exclVat, incl: labels.basket.inclVat }} />;
}

export function CatalogFactsSection(props: SectionRenderProps) {
  return <CatalogFactsLazy {...base(props)} labels={loadQuoteLabels(props.locale).facts} />;
}

export function CatalogVersionsSection(props: SectionRenderProps) {
  return <CatalogVersionsLazy {...base(props)} labels={loadQuoteLabels(props.locale).versions} />;
}
