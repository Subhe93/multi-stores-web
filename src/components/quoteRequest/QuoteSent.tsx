// "Request sent" confirmation (store app `catalog_quote`, phase 6). Plain
// markup, no client code. The number comes from the URL and is shown only
// when it has the format the API issues.

import { cleanQuoteNumber } from '@/lib/quoteRequest/form';
import { fill, type QuoteLabels } from '@/lib/quoteRequest/text';

export function QuoteSent({
  number,
  labels,
  linkPrefix,
}: {
  number: string | null | undefined;
  labels: QuoteLabels['sent'];
  linkPrefix: string;
}) {
  const clean = cleanQuoteNumber(number);
  return (
    <div data-quote-sent="" className="mx-auto max-w-xl py-6 text-center">
      <h1 className="text-2xl font-semibold text-gray-900">{labels.title}</h1>
      {clean && (
        <p className="mt-4 text-base font-medium text-gray-900" data-quote-number="">
          {fill(labels.number, { number: clean })}
        </p>
      )}
      <p className="mt-3 text-sm text-gray-600">{labels.text}</p>
      <p className="mt-1 text-sm text-gray-600">{labels.mail}</p>
      <a
        href={`${linkPrefix}/products`}
        className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl border border-gray-300 px-5 text-sm font-medium text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40"
      >
        {labels.back}
      </a>
    </div>
  );
}
