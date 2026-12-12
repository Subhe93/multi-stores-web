// Blog search (M184, D21, 6.3): a plain GET form to `<prefix>/blog?s=`,
// works without JavaScript. The field has a visible label for screen
// readers (sr-only) and the form is a search landmark.

import { Search } from 'lucide-react';

export const BLOG_SEARCH_MAX = 100;

export function BlogSearchForm({
  lp,
  id,
  defaultValue = '',
  labels,
}: {
  lp: string;
  /** Unique per page (the sidebar and the empty-result box can both render one). */
  id: string;
  defaultValue?: string;
  labels: { searchLabel: string; searchPlaceholder: string; searchSubmit: string };
}) {
  const inputId = `blog-search-${id}`;
  return (
    <form role="search" method="get" action={`${lp}/blog`} className="flex items-stretch gap-2">
      <label htmlFor={inputId} className="sr-only">
        {labels.searchLabel}
      </label>
      <input
        id={inputId}
        type="search"
        name="s"
        defaultValue={defaultValue}
        maxLength={BLOG_SEARCH_MAX}
        placeholder={labels.searchPlaceholder}
        className="min-w-0 flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
      />
      <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-gray-900 px-3 py-2 text-sm font-medium text-white hover:bg-gray-800">
        <Search className="h-4 w-4" aria-hidden="true" />
        <span>{labels.searchSubmit}</span>
      </button>
    </form>
  );
}
