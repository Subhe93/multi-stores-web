'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { termsSegments } from '@multi-stores/core/terms-acceptance';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useLocalePath } from '@/hooks/useLocalePath';
import { resolveTermsLink } from '@/lib/checkoutSettings';

interface TermsCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The shopper tried to pay without ticking the box. */
  error?: boolean;
  className?: string;
}

const LINK_CLASS = 'font-medium underline underline-offset-2 hover:text-gray-900';

/**
 * Mandatory terms-acceptance checkbox at the pay button (M190). Opt-in
 * (`checkout_settings.terms_checkbox`): renders nothing without it, so every
 * other store's checkout is unchanged. Controlled and never pre-ticked by
 * itself; the sentence comes from the shared table the API stores on the
 * order, so the text shown and the text recorded cannot drift. The links
 * open in a new tab so the filled-in form is not lost.
 *
 * No native `required`: the page mounts one instance per layout (desktop /
 * mobile) and a hidden invalid control would block the form without a
 * visible reason. The submit handler checks the shared state instead.
 */
export function TermsCheckbox({ checked, onChange, error = false, className = '' }: TermsCheckboxProps) {
  const t = useTranslations();
  const locale = useLocale();
  const lp = useLocalePath();
  const id = useId();
  const settings = useCheckoutSettings();
  if (settings.terms_checkbox !== true || !settings.terms_url || !settings.privacy_url) return null;

  const text = termsSegments(locale);
  const errorId = `${id}-error`;
  const link = (url: string, label: string) => (
    <a href={resolveTermsLink(url, lp)} target="_blank" rel="noopener" className={LINK_CLASS}>
      {label}
    </a>
  );

  return (
    <div data-testid="checkout-terms" className={`text-start ${className}`}>
      <div className="flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          data-terms-checkbox=""
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-required="true"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded text-blue-600 focus:ring-2 focus:ring-blue-500 ${error ? 'border-red-500' : 'border-gray-400'}`}
        />
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="cursor-pointer text-sm leading-5 text-gray-700">
            {text.before}
            {link(settings.terms_url, text.terms)}
            {text.between}
            {link(settings.privacy_url, text.privacy)}
            {text.after}
          </label>
          {settings.refund_url && (
            <p className="mt-1 text-xs text-gray-500">
              {link(settings.refund_url, t('checkout.termsReturnsLink'))}
            </p>
          )}
          {error && (
            <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-600">
              {t('checkout.termsCheckboxRequired')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
