'use client';

// The contact form of a quote request (store app `catalog_quote`, plans/
// namez-business/PHASE6-DESIGN.md, section 3). The body carries variant ids,
// quantities and the contact fields only; the server recomputes everything.
//
// Errors are friendly: each field gets its own translated message, the first
// invalid field receives the focus, and a refused submit is translated by its
// code (never a raw server message). The form is masked in session
// recordings (`data-clarity-mask`).

import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { CUSTOMER_CAPTCHA_ON, CustomerCaptcha } from '@/components/auth/CustomerCaptcha';
import { useMarket } from '@/hooks/useMarket';
import { QuoteApiError, submitQuote, type QuoteLineInput, type QuoteSubmitAnswer } from '@/lib/quoteRequest/api';
import {
  bodyFingerprint,
  contactBody,
  EMPTY_QUOTE_FORM,
  fieldErrorKey,
  fieldErrorsFromApi,
  firstInvalidField,
  neededByRange,
  newIdempotencyKey,
  PRINT_CHOICES,
  QUOTE_FIELD_MAX,
  submitErrorKey,
  validateQuoteForm,
  type QuoteFormErrors,
  type QuoteFormField,
  type QuoteFormValues,
} from '@/lib/quoteRequest/form';
import type { CatalogQuoteSettings } from '@/lib/quoteRequest/settings';
import type { QuoteLabels } from '@/lib/quoteRequest/text';

const INPUT =
  'w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-500 transition aria-[invalid=true]:border-red-500';

export function QuoteRequestForm({
  storeSlug,
  locale,
  settings,
  labels,
  privacyHref,
  lines,
  blocked,
  onUnavailable,
  onSent,
}: {
  storeSlug: string;
  locale: string;
  settings: CatalogQuoteSettings;
  labels: Pick<QuoteLabels, 'form' | 'errors'>;
  privacyHref: string;
  /** The basket lines to send. */
  lines: readonly QuoteLineInput[];
  /** Lines that cannot be requested are still in the basket. */
  blocked: boolean;
  /** The server refused these variant ids. */
  onUnavailable?: (variantIds: string[]) => void;
  onSent: (answer: QuoteSubmitAnswer) => void;
}) {
  const uid = useId();
  const market = useMarket();
  const t = labels.form;
  const [values, setValues] = useState<QuoteFormValues>(EMPTY_QUOTE_FORM);
  const [errors, setErrors] = useState<QuoteFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  // One key per form content: a retry of the same submit answers the first
  // result again; any change of the body gets a new key.
  const idempotency = useRef<{ key: string; fingerprint: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const formErrorBox = useRef<HTMLParagraphElement>(null);

  const fieldId = (field: QuoteFormField) => `${uid}-${field}`;
  const set = (field: QuoteFormField, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };
  const message = (field: QuoteFormField): string | undefined => {
    const reason = errors[field];
    if (!reason) return undefined;
    const key = fieldErrorKey(field, reason) as keyof typeof t.errors;
    return t.errors[key] ?? t.errors.invalid;
  };
  const focusField = (field: QuoteFormField | null) => {
    if (field) document.getElementById(fieldId(field))?.focus();
  };
  const fail = (text: string, focusBox = true) => {
    setFormError(text);
    // Announced by role="alert"; focused (and so scrolled into view) unless
    // a field already took the focus.
    if (focusBox) requestAnimationFrame(() => formErrorBox.current?.focus());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setFormError(null);

    const found = validateQuoteForm(values, settings, new Date());
    setErrors(found);
    const firstField = firstInvalidField(found);
    if (firstField) {
      focusField(firstField);
      return;
    }
    if (lines.length === 0) return fail(labels.errors.empty);
    if (blocked) return fail(labels.errors.unavailable);
    if (CUSTOMER_CAPTCHA_ON && !captchaToken) return fail(labels.errors.captchaMissing);

    const core = {
      lines: lines.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity })),
      contact: contactBody(values, settings),
      locale,
      ...(market?.key ? { market_key: market.key } : {}),
    };
    const fingerprint = bodyFingerprint(core);
    if (idempotency.current?.fingerprint !== fingerprint) {
      idempotency.current = { key: newIdempotencyKey(), fingerprint };
    }

    setBusy(true);
    try {
      const answer = await submitQuote(storeSlug, {
        ...core,
        idempotency_key: idempotency.current.key,
        ...(typeof window !== 'undefined' && window.location.hostname ? { hostname: window.location.hostname } : {}),
        ...(honeypot ? { website: honeypot } : {}),
        ...(captchaToken ? { turnstile_token: captchaToken } : {}),
      });
      onSent(answer);
    } catch (err) {
      // A captcha answer is single-use.
      if (CUSTOMER_CAPTCHA_ON) {
        setCaptchaToken(null);
        setCaptchaReset((n) => n + 1);
      }
      let fieldFocused = false;
      if (err instanceof QuoteApiError) {
        if (err.code === 'QUOTE_CONTACT_INVALID') {
          const fromApi = fieldErrorsFromApi(err.fields);
          const firstFromApi = firstInvalidField(fromApi);
          setErrors(fromApi);
          focusField(firstFromApi);
          fieldFocused = firstFromApi !== null;
        }
        if (err.code === 'QUOTE_LINES_UNAVAILABLE' && err.unavailable?.length) onUnavailable?.(err.unavailable);
        // The key was used for another body: the next attempt gets a new one.
        if (err.code === 'QUOTE_IDEMPOTENCY_CONFLICT') idempotency.current = null;
      }
      fail(labels.errors[submitErrorKey(err)] ?? labels.errors.generic, !fieldFocused);
    } finally {
      setBusy(false);
    }
  };

  const describedBy = (field: QuoteFormField, hint?: boolean) =>
    [errors[field] ? `${fieldId(field)}-error` : null, hint ? `${fieldId(field)}-hint` : null].filter(Boolean).join(' ') || undefined;

  const field = (
    name: QuoteFormField,
    label: string,
    required: boolean,
    control: (props: {
      id: string;
      name: string;
      value: string;
      required: boolean;
      maxLength: number | undefined;
      'aria-invalid': true | undefined;
      'aria-describedby': string | undefined;
      className: string;
    }) => ReactNode,
    hint?: string,
  ) => (
    <div>
      <label htmlFor={fieldId(name)} className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-red-600">
            {' *'}
          </span>
        ) : (
          <span className="font-normal text-gray-500">{` (${t.optional})`}</span>
        )}
      </label>
      {control({
        id: fieldId(name),
        name,
        value: values[name],
        required,
        // A date input and a select take no length limit.
        maxLength: name === 'needed_by' || name === 'print_choice' ? undefined : QUOTE_FIELD_MAX[name],
        'aria-invalid': errors[name] ? true : undefined,
        'aria-describedby': describedBy(name, Boolean(hint)),
        className: INPUT,
      })}
      {hint && (
        <p id={`${fieldId(name)}-hint`} className="mt-1.5 text-xs text-gray-500">
          {hint}
        </p>
      )}
      {errors[name] && (
        <p id={`${fieldId(name)}-error`} role="alert" className="mt-1.5 text-xs text-red-600">
          {message(name)}
        </p>
      )}
    </div>
  );

  const range = neededByRange(new Date());
  const [privacyBefore, privacyAfter = ''] = t.privacy.split('{link}');

  return (
    <form ref={form} onSubmit={submit} noValidate className="space-y-5" data-quote-form="" data-clarity-mask="True">
      <h2 className="text-lg font-semibold text-gray-900">{t.title}</h2>
      <p className="text-sm text-gray-600">{t.companiesOnly}</p>

      {formError && (
        <p
          ref={formErrorBox}
          role="alert"
          tabIndex={-1}
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 focus:outline-none focus:ring-2 focus:ring-red-300"
          data-quote-form-error=""
        >
          {formError}
        </p>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        {field('name', t.name, true, (p) => (
          <input {...p} type="text" autoComplete="name" onChange={(e) => set('name', e.target.value)} />
        ))}
        {field('company', t.company, true, (p) => (
          <input {...p} type="text" autoComplete="organization" onChange={(e) => set('company', e.target.value)} />
        ))}
        {field(
          'org_number',
          t.orgNumber,
          settings.org_number_required,
          (p) => <input {...p} type="text" inputMode="text" autoComplete="off" onChange={(e) => set('org_number', e.target.value)} />,
          t.orgNumberHint,
        )}
        {field('email', t.email, true, (p) => (
          <input {...p} type="email" inputMode="email" autoComplete="email" dir="ltr" onChange={(e) => set('email', e.target.value)} />
        ))}
        {settings.form.phone !== 'hidden' &&
          field('phone', t.phone, settings.form.phone === 'required', (p) => (
            <input {...p} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" onChange={(e) => set('phone', e.target.value)} />
          ))}
        {settings.form.needed_by &&
          field('needed_by', t.neededBy, false, (p) => (
            <input {...p} type="date" min={range.min} max={range.max} onChange={(e) => set('needed_by', e.target.value)} />
          ))}
        {settings.form.print_choice &&
          field('print_choice', t.printChoice, false, (p) => (
            <select {...p} onChange={(e) => set('print_choice', e.target.value)}>
              <option value="">{t.printChoiceNone}</option>
              {PRINT_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {t.printOptions[choice]}
                </option>
              ))}
            </select>
          ))}
      </div>

      {field(
        'message',
        t.message,
        false,
        (p) => <textarea {...p} rows={5} onChange={(e) => set('message', e.target.value)} className={`${INPUT} resize-y`} />,
        t.messageHint,
      )}

      {/* Honeypot: hidden from people and assistive technology. */}
      <div aria-hidden="true" className="sr-only">
        <label htmlFor={`${uid}-website`}>{t.website}</label>
        <input
          id={`${uid}-website`}
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      <CustomerCaptcha onToken={setCaptchaToken} resetSignal={captchaReset} />

      <p className="text-xs text-gray-500">
        {privacyBefore}
        <a href={privacyHref} className="underline hover:text-gray-900">
          {t.privacyLink}
        </a>
        {privacyAfter}
      </p>

      <button
        type="submit"
        disabled={busy}
        aria-busy={busy || undefined}
        data-on-primary=""
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/40 focus-visible:ring-offset-2 disabled:opacity-60 sm:w-auto"
        style={{ backgroundColor: 'var(--store-primary, #111)', color: 'var(--store-primary-contrast, #fff)' }}
      >
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
        {busy ? t.sending : t.submit}
      </button>
    </form>
  );
}
