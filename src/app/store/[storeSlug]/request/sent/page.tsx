import type { Metadata } from 'next';
import { QuoteSent } from '@/components/quoteRequest/QuoteSent';
import { loadQuoteLabels } from '@/lib/quoteRequest/labels';
import { loadQuotePage } from '@/lib/quoteRequest/page';

// "Request sent" page of the `catalog_quote` store app (plans/namez-business/
// PHASE6-DESIGN.md, section 6.1). Exists only for a store with the app; never
// indexable. The request number travels in the query string (it is not
// personal data) and is shown only in the format the API issues.

const robots: Metadata['robots'] = { index: false, follow: false };

interface RequestSentProps {
  params: Promise<{ storeSlug: string }>;
  searchParams: Promise<{ lang?: string | string[]; number?: string | string[]; [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params, searchParams }: RequestSentProps): Promise<Metadata> {
  try {
    const { storeSlug } = await params;
    const { lang } = await searchParams;
    const page = await loadQuotePage(storeSlug, lang);
    return { title: `${loadQuoteLabels(page.locale).sent.title} | ${page.storeName}`, robots };
  } catch {
    return { robots };
  }
}

export default async function RequestSentRoute({ params, searchParams }: RequestSentProps) {
  const { storeSlug } = await params;
  const { lang, number } = await searchParams;
  const page = await loadQuotePage(storeSlug, lang);
  const labels = loadQuoteLabels(page.locale);

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8 lg:py-12" dir={page.locale === 'ar' ? 'rtl' : 'ltr'}>
      <QuoteSent number={typeof number === 'string' ? number : null} labels={labels.sent} linkPrefix={page.linkPrefix} />
    </div>
  );
}
