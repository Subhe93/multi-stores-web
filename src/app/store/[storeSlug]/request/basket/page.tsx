import type { Metadata } from 'next';
import { RequestBasketPage } from '@/components/quoteRequest/RequestBasketPage';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { loadQuotePage } from '@/lib/quoteRequest/page';
import { normalizeStoreTax } from '@/lib/tax';

// Request basket of the `catalog_quote` store app (plans/namez-business/
// PHASE6-DESIGN.md, section 6.1). The page exists only for a store with the
// app; for every other store this path answers "not found" as before the app
// existed. Per-visitor content: never indexable.
//
// There is deliberately no page at `/request` itself: that path stays with
// the store's own pages (`[pageSlug]`).

const robots: Metadata['robots'] = { index: false, follow: false };

interface RequestBasketProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ lang?: string | string[]; [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params, searchParams }: RequestBasketProps): Promise<Metadata> {
  try {
    const { storeSlug } = await params;
    const { lang } = await searchParams;
    const page = await loadQuotePage(storeSlug, lang);
    return { title: `${loadQuoteLabels(page.locale).basket.title} | ${page.storeName}`, robots };
  } catch {
    return { robots };
  }
}

export default async function RequestBasketRoute({ params, searchParams }: RequestBasketProps) {
  const { storeSlug } = await params;
  const { lang } = await searchParams;
  const page = await loadQuotePage(storeSlug, lang);
  const labels = loadQuoteLabels(page.locale);
  const tax = normalizeStoreTax(page.store.tax);
  const vatNote = tax ? (tax.pricing_mode === 'EXCLUSIVE' ? labels.basket.exclVat : labels.basket.inclVat) : null;

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8 lg:py-12" dir={page.locale === 'ar' ? 'rtl' : 'ltr'}>
      <RequestBasketPage
        storeId={page.storeId}
        storeSlug={storeSlug}
        locale={page.locale}
        settings={page.settings}
        labels={{ basket: labels.basket, form: labels.form, errors: labels.errors }}
        linkPrefix={page.linkPrefix}
        vatNote={vatNote}
      />
    </div>
  );
}
