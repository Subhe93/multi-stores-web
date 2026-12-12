// Page frame of the blog routes (M184, 6.1; the theme layout owns <main>):
// main column and, when the owner
// keeps any sidebar widget, the sidebar at the inline end on large screens
// (one column below `lg`, the sidebar after the main content in the DOM).

import type { ReactNode } from 'react';

export function BlogShell({ locale, children, sidebar }: { locale: string; children: ReactNode; sidebar?: ReactNode }) {
  return (
    <div className="container mx-auto px-4 py-8 lg:py-12" dir={locale === 'ar' ? 'rtl' : 'ltr'} lang={locale}>
      {sidebar ? (
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0">{children}</div>
          <div className="min-w-0">{sidebar}</div>
        </div>
      ) : (
        <div className="mx-auto max-w-4xl">{children}</div>
      )}
    </div>
  );
}
