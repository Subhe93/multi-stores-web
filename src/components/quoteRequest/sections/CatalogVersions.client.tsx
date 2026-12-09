'use client';

// `catalog-versions`: links to the same model for other target groups (store
// app `catalog_quote`, PHASE7-DESIGN.md section 5.6). The list comes from the
// public supplier facts read, so it exists only for a store with the supplier
// app and a model whose siblings are published. Empty list: nothing.

import { useOptionalProductPageState, type ProductPageState } from '@/components/product/state/ProductPageState';
import { useStoreApp } from '@/hooks/useStoreApps';
import { resolveMediaUrl } from '@/lib/api';
import { linkPrefix } from '@/lib/localePaths';
import type { QuoteLabels } from '@/lib/quoteRequest/text';
import { useSupplierFacts } from '@/lib/supplierGo/useSupplierFacts';
import type { CatalogVersionsProps } from './catalogProps';
import { CatalogPlaceholder } from './catalogShared';
import './catalog.css';

type Gender = 'men' | 'women' | 'kids' | 'unisex';

// How a supplier may name a target group (lower case). Tuned after the probe.
const GENDER_WORDS: Record<string, Gender> = {
  men: 'men', man: 'men', male: 'men', mens: 'men', herr: 'men', hombre: 'men', m: 'men',
  women: 'women', woman: 'women', female: 'women', womens: 'women', dam: 'women', mujer: 'women', lady: 'women', ladies: 'women', w: 'women', f: 'women',
  kids: 'kids', kid: 'kids', child: 'kids', children: 'kids', barn: 'kids', junior: 'kids', boy: 'kids', girl: 'kids', k: 'kids',
  unisex: 'unisex', u: 'unisex',
};

/** The label of a version: its target group in the page language, else its title. */
export function versionLabel(version: { gender: string | null; title: string }, labels: QuoteLabels['versions']): string {
  const key = (version.gender ?? '').trim().toLowerCase();
  const gender = Object.hasOwn(GENDER_WORDS, key) ? GENDER_WORDS[key] : null;
  return gender ? labels[gender] : version.title;
}

export function CatalogVersions(props: CatalogVersionsProps) {
  const app = useStoreApp('catalog_quote');
  const state = useOptionalProductPageState();
  if (!app) return null;
  if (!state || !props.hasProduct) {
    return <CatalogPlaceholder preview={props.builderPreview ?? !props.hasProduct} label={props.labels.placeholder} />;
  }
  return <VersionsBody {...props} state={state} />;
}

function VersionsBody({ state, settings, locale, primaryLocale, pathPrefix, storeSlug, labels, builderPreview }: CatalogVersionsProps & { state: ProductPageState }) {
  const supplierOn = Boolean(useStoreApp('supplier_sync'));
  const facts = useSupplierFacts(storeSlug, state.product.id, locale, supplierOn);
  const versions = facts?.versions ?? [];
  if (versions.length === 0) return <CatalogPlaceholder preview={builderPreview === true} label={labels.placeholder} />;
  const prefix = linkPrefix({ locale, primaryLocale, pathPrefix });
  const showImages = settings.show_images !== false;

  return (
    <nav className="cq-versions" data-catalog-versions="" aria-label={labels.title}>
      <p className="cq-versions-title">{labels.title}</p>
      <ul className="cq-versions-list">
        {versions.map((version) => {
          const label = versionLabel(version, labels);
          return (
            <li key={version.slug}>
              <a className="cq-version" href={`${prefix}/products/${encodeURIComponent(version.slug)}`} title={version.title}>
                {showImages && version.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element -- a 32 px thumbnail of a product of the same store
                  <img src={resolveMediaUrl(version.image_url)} alt="" loading="lazy" decoding="async" width={32} height={32} />
                )}
                <span>{label}</span>
                {label !== version.title && <span className="cq-sr">{version.title}</span>}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
