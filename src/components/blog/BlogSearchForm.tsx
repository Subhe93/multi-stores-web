// Blog search (M184, D21, 6.3; restyled M185 5.2): a plain GET form to
// `<prefix>/blog?s=`, works without JavaScript. The field has a label for
// screen readers (sr-only) and the form is a search landmark. `size="lg"`
// is the large field of the search results header.

import { Search } from 'lucide-react';
import { cx, ui } from './ui';

export const BLOG_SEARCH_MAX = 100;

export function BlogSearchForm({
  lp,
  id,
  defaultValue = '',
  labels,
  size = 'md',
}: {
  lp: string;
  /** Unique per page (the sidebar and the empty-result box can both render one). */
  id: string;
  defaultValue?: string;
  labels: { searchLabel: string; searchPlaceholder: string; searchSubmit: string };
  size?: 'md' | 'lg';
}) {
  const inputId = `blog-search-${id}`;
  const lg = size === 'lg';
  return (
    <form role="search" method="get" action={`${lp}/blog`} className="flex items-stretch gap-2">
      <label htmlFor={inputId} className="sr-only">
        {labels.searchLabel}
      </label>
      <div className="relative min-w-0 flex-1">
        <Search className={cx('pointer-events-none absolute inset-s-3 top-1/2 h-4 w-4 -translate-y-1/2', ui.muted)} aria-hidden="true" />
        <input
          id={inputId}
          type="search"
          name="s"
          defaultValue={defaultValue}
          maxLength={BLOG_SEARCH_MAX}
          placeholder={labels.searchPlaceholder}
          className={cx(
            // 16px on phones: iOS Safari zooms the page into smaller fields.
            'w-full border pe-3 ps-10 placeholder:text-[color:var(--theme-colors-muted,#6b7280)]',
            lg ? 'h-12 text-base' : 'h-11 text-base sm:text-sm',
            ui.rmd,
            ui.border,
            ui.bg,
            ui.text,
            ui.focus,
          )}
        />
      </div>
      <button
        type="submit"
        className={cx('inline-flex shrink-0 items-center justify-center gap-1.5 px-4 text-sm font-semibold', lg ? 'h-12' : 'h-11', ui.rbtn, ui.primaryBg, ui.onPrimary, ui.focus)}
        data-on-primary=""
      >
        <span className={lg ? undefined : 'sr-only'}>{labels.searchSubmit}</span>
        {!lg && <Search className="h-4 w-4" aria-hidden="true" />}
      </button>
    </form>
  );
}
