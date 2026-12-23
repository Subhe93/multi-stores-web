'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatLocale } from '@/lib/storeLocales';

// Same zone as the order confirmation email, so both name the same moment.
const TERMS_TIME_ZONE = 'Europe/Stockholm';

/** Public projection of `Order.terms_acceptance` (no IP, user agent or hash). */
export interface TermsAcceptanceView {
  accepted_at: string;
  terms_url: string;
  privacy_url: string;
  terms_version: string;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
// Only http(s) targets are ever printed as a link.
const href = (value: unknown): string | null => (/^https?:\/\//i.test(text(value)) ? text(value) : null);

/** The fields the note needs, or null for anything that is not an acceptance. */
export function readTermsAcceptance(raw: unknown): TermsAcceptanceView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const acceptedAt = text(value.accepted_at);
  const version = text(value.terms_version);
  if (!acceptedAt || !version || Number.isNaN(new Date(acceptedAt).getTime())) return null;
  return {
    accepted_at: acceptedAt,
    terms_url: text(value.terms_url),
    privacy_url: text(value.privacy_url),
    terms_version: version,
  };
}

export function formatTermsAcceptedAt(acceptedAt: string, locale: string): string {
  const date = new Date(acceptedAt);
  try {
    return new Intl.DateTimeFormat(formatLocale(locale, 'date'), {
      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: TERMS_TIME_ZONE, timeZoneName: 'short',
    }).format(date);
  } catch {
    return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  }
}

/**
 * "You accepted the purchase terms (version X) on <date time>" with links to
 * the terms and the privacy policy (M190), from the order's own snapshot.
 * Renders nothing for an order without an acceptance.
 */
export function TermsAcceptanceNote({ acceptance, className = '' }: { acceptance: unknown; className?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const accepted = readTermsAcceptance(acceptance);
  if (!accepted) return null;
  const links = [
    { key: 'terms', label: t('checkout.termsLinkTerms'), url: href(accepted.terms_url) },
    { key: 'privacy', label: t('checkout.termsLinkPrivacy'), url: href(accepted.privacy_url) },
  ].filter((l): l is { key: string; label: string; url: string } => l.url !== null);

  return (
    <div data-testid="terms-acceptance-note" className={`text-center text-xs text-gray-500 ${className}`}>
      <p>
        {t('checkout.termsAcceptedLine', {
          version: accepted.terms_version,
          date: formatTermsAcceptedAt(accepted.accepted_at, locale),
        })}
      </p>
      {links.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          {links.map((l) => (
            <a key={l.key} href={l.url} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-gray-800">
              {l.label}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}
