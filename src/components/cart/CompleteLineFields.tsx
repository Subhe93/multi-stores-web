'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { AlertCircle, Loader2 } from 'lucide-react';
import { CustomFieldsForm } from '@/components/product/CustomFieldsForm';
import { useCart, type CartItem } from '@/hooks/useCart';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useStorePrimaryLocale } from '@/hooks/useStorePrimaryLocale';
import {
  completionApiErrors,
  completionDisplay,
  completionErrors,
  lineCompletion,
  mergeLineValues,
} from '@/lib/cartLineFields';
import type { LineFieldsState } from '@/hooks/useCartLineFields';

interface CompleteLineFieldsProps {
  item: CartItem;
  state: LineFieldsState | undefined;
  onRetry: () => void;
  /** Store slug (route param): app products are validated through it. */
  storeSlug?: string;
}

/**
 * "Complete your item" block of a cart line that arrived from an external
 * site without required personalization values (QShot hand-off). Renders
 * the product page's field form for the missing fields (and empty optional
 * uploads); Save validates, re-prices the line and clears the flag, after
 * which checkout opens. Rendered only for lines flagged
 * `personalizationIncomplete`.
 */
export function CompleteLineFields({ item, state, onRetry, storeSlug }: CompleteLineFieldsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const primaryLocale = useStorePrimaryLocale() ?? locale;
  const lp = useLocalePath();
  const { completeLineFields } = useCart();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const entry = state?.status === 'ready' ? state.entry : null;
  const completion = useMemo(
    () => (entry ? lineCompletion(entry, item, locale, primaryLocale) : null),
    [entry, item, locale, primaryLocale],
  );
  // Optional fields say so next to their label (required ones carry the star).
  const shownFields = useMemo(
    () =>
      (completion?.fields ?? []).map((f) =>
        f.required ? f : { ...f, label: `${f.label} (${t('cart.completeLine.optional')})` },
      ),
    [completion, t],
  );
  const headingId = `complete-line-${item.id}`;

  const onChange = (fieldId: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [fieldId]: value }));
    setErrors((prev) => {
      if (!(fieldId in prev)) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
    setFormError('');
  };

  async function save() {
    if (!entry || !completion || saving) return;
    const merged = mergeLineValues(item.customFields, values);
    const translate = (key: string, params?: Record<string, string | number>) => t(key, params);
    setShowAllErrors(true);
    setFormError('');
    if (!entry.personalizationEnabled) {
      const clientErrors = completionErrors(entry, merged, locale, primaryLocale, translate);
      if (Object.keys(clientErrors).length > 0) {
        setErrors(clientErrors);
        return;
      }
    }
    setSaving(true);
    try {
      await completeLineFields(item.id, {
        values: merged,
        display: completionDisplay(merged, completion.allFields),
        ...(entry.personalizationEnabled && storeSlug ? { appStoreSlug: storeSlug } : {}),
      });
    } catch (err) {
      const fieldErrors = completionApiErrors(err, entry, locale, primaryLocale, translate, (k) => t.has(k));
      if (fieldErrors && Object.keys(fieldErrors).some((k) => k !== '_form')) {
        setErrors(fieldErrors);
      } else {
        setFormError(fieldErrors?._form || t('cart.completeLine.saveFailed'));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="mt-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-start sm:p-4"
      data-testid="complete-line-fields"
    >
      <h3 id={headingId} className="flex items-start gap-1.5 text-sm font-semibold text-gray-900">
        <AlertCircle className="mt-px h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        <span>{t('cart.completeLine.title')}</span>
      </h3>
      <p className="mt-0.5 ps-5.5 text-xs text-gray-600">{t('cart.completeLine.intro')}</p>

      {!state || state.status === 'loading' ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-gray-500" aria-busy="true">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          {t('common.loading')}
        </p>
      ) : state.status === 'error' || !entry || !completion ? (
        <div className="mt-3 text-xs text-gray-700">
          <p role="alert">{t('cart.completeLine.loadFailed')}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 min-h-11 font-medium underline underline-offset-2 hover:opacity-80"
          >
            {t('cart.completeLine.retry')}
          </button>
        </div>
      ) : (
        <div className="mt-3">
          {shownFields.length > 0 && (
            <CustomFieldsForm
              layout="grid"
              idPrefix={`line-${item.id}-field-`}
              fields={shownFields}
              values={values}
              onChange={onChange}
              errors={errors}
              showAllErrors={showAllErrors}
            />
          )}
          {completion.needsProductPage && entry.slug && (
            <p className="mt-3 text-xs text-gray-700">
              <Link
                href={lp(`/products/${encodeURIComponent(entry.slug)}`)}
                className="font-medium underline underline-offset-2 hover:opacity-80"
              >
                {t('cart.completeLine.onProductPage')}
              </Link>
            </p>
          )}
          {formError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600">
              {formError}
            </p>
          )}
          {(shownFields.length > 0 || !completion.needsProductPage) && (
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 sm:w-auto"
              style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {saving ? t('cart.completeLine.saving') : t('cart.completeLine.save')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
