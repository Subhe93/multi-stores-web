'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { normalizeFieldValues } from '@multi-stores/core/personalization/rules';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useLocalePath } from '@/hooks/useLocalePath';

interface LegalLineItem {
  customFields?: Record<string, unknown>;
  customFieldDisplay?: readonly unknown[];
}

/**
 * True when the cart line carries at least one filled-in field value. An
 * unticked checkbox (`false`) is not one. The display rows count only for a
 * line without values of its own (designer), and a variant option never does.
 */
function hasFieldValues(item: LegalLineItem): boolean {
  const values = Object.values(normalizeFieldValues(item.customFields));
  if (values.length > 0) return values.some((v) => v !== false);
  return (item.customFieldDisplay ?? []).some((row) => (row as { source?: string } | null)?.source !== 'OPTION');
}

/**
 * Terms / returns / privacy line at the pay button. Opt-in
 * (`checkout_settings.checkout_legal_links`): renders nothing without it, so
 * every other store's checkout is unchanged. The links open in a new tab so
 * the filled-in form is not lost.
 */
export function CheckoutLegalLine({ items, className = '' }: { items: readonly LegalLineItem[]; className?: string }) {
  const t = useTranslations();
  const lp = useLocalePath();
  const { checkout_legal_links: enabled } = useCheckoutSettings();
  if (enabled !== true) return null;

  const link = (key: string, slug: string, label: string) => (
    <a
      key={key}
      href={lp(`/legal/${slug}`)}
      target="_blank"
      rel="noopener"
      className="underline underline-offset-2 hover:text-gray-800"
    >
      {label}
    </a>
  );
  // next-intl types message arguments as strings, numbers and dates only;
  // elements pass through `t.rich` at run time.
  const values = {
    terms: link('terms', 'terms', t('checkout.legalTerms')),
    returns: link('returns', 'refund', t('checkout.legalReturns')),
    privacy: link('privacy', 'privacy', t('checkout.legalPrivacy')),
  } as unknown as Record<'terms' | 'returns' | 'privacy', string>;

  return (
    <div data-testid="checkout-legal" className={`space-y-1 text-center text-xs text-gray-500 ${className}`}>
      <p>{t.rich('checkout.legalLine', values) as ReactNode}</p>
      {items.some(hasFieldValues) && <p>{t('checkout.personalisedNotice')}</p>}
    </div>
  );
}
