// Small formatting helpers of the blog components (M184). Pure: used by
// server components and by the client latest-posts section alike.

import { intlLocale } from '@/lib/intlLocale';

/** Long date in the page locale, fixed to UTC so server and client agree. */
export function formatBlogDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(intlLocale(locale, 'date'), { dateStyle: 'long', timeZone: 'UTC' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Text direction of a content locale. */
export function blogDir(locale: string): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
