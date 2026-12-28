'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Copy, Handshake } from 'lucide-react';
import { enter, useFlowMotion } from '@/components/cart/FlowMotion';
import { useAuth } from '@/hooks/useAuth';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useLocalePath } from '@/hooks/useLocalePath';
import { useStoreApp } from '@/hooks/useStoreApps';
import { affiliateApi, isNoAffiliateError } from '@/lib/affiliate/api';
import { buyerDiscount, formatAffiliateDay, formatAffiliateMoney, formatRatePercent, pageCount } from '@/lib/affiliate/format';
import { affiliateShareLink } from '@/lib/affiliate/shareLink';
import type {
  CustomerAffiliateCommissionsResponse,
  CustomerAffiliateStatus,
  CustomerAffiliateSummary,
} from '@/lib/affiliate/types';

// Affiliate tab of the customer account (plans/affiliate T11). Shows only
// what the customer routes return: the code, the share link, three balances
// in the store currency and one log row per purchase (day, amount, status).
// No buyer, order or line data ever reaches this page.

type SummaryState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error' }
  | { status: 'ready'; summary: CustomerAffiliateSummary };

type LogState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: CustomerAffiliateCommissionsResponse };

const STATUS_STYLE: Record<CustomerAffiliateStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700',
  APPROVED: 'bg-blue-50 text-blue-700',
  PAID: 'bg-green-50 text-green-700',
};

// The page origin, read after hydration (the share link is client-only).
const noSubscribe = () => () => {};
const readOrigin = () => window.location.origin;
const noOrigin = () => '';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CopyField({ label, value, copyLabel, testId }: { label: string; value: string; copyLabel: string; testId: string }) {
  const t = useTranslations('account.affiliate');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <div>
      <p className="text-xs font-medium text-gray-500 mb-1.5">{label}</p>
      <div className="flex items-stretch gap-2">
        <code
          dir="ltr"
          data-testid={testId}
          className="flex-1 min-w-0 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-900 text-start"
        >
          {value}
        </code>
        <button
          type="button"
          onClick={async () => setCopied(await copyText(value))}
          aria-label={copyLabel}
          data-testid={`${testId}-copy`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors min-h-11"
        >
          {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
          <span aria-live="polite">{copied ? t('copied') : t('copy')}</span>
        </button>
      </div>
    </div>
  );
}

export default function StoreAffiliatePage() {
  const motion = useFlowMotion();
  const t = useTranslations('account.affiliate');
  const locale = useLocale();
  const lp = useLocalePath();
  const params = useParams();
  const storeSlug = typeof params?.storeSlug === 'string' ? params.storeSlug : '';
  const { token } = useAuth();
  const appOn = useStoreApp('affiliates') !== null;
  const checkoutSettings = useCheckoutSettings();

  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const origin = useSyncExternalStore(noSubscribe, readOrigin, noOrigin);

  // Answers are kept with the request key they belong to: a stale answer
  // (other page, retry, session) reads as loading, so no effect has to
  // reset state synchronously.
  const summaryKey = appOn && token && storeSlug ? `${storeSlug}|${token}|${reload}` : null;
  const [summaryResult, setSummaryResult] = useState<{ key: string; state: SummaryState } | null>(null);
  useEffect(() => {
    if (!summaryKey || !token) return;
    let alive = true;
    affiliateApi
      .summary(storeSlug, token)
      .then((s) => alive && setSummaryResult({ key: summaryKey, state: { status: 'ready', summary: s } }))
      .catch((err) => alive && setSummaryResult({ key: summaryKey, state: { status: isNoAffiliateError(err) ? 'none' : 'error' } }));
    return () => {
      alive = false;
    };
  }, [summaryKey, storeSlug, token]);
  const summary: SummaryState = !appOn
    ? { status: 'none' }
    : summaryResult && summaryResult.key === summaryKey
      ? summaryResult.state
      : { status: 'loading' };

  const logKey = summary.status === 'ready' && summaryKey ? `${summaryKey}|${page}` : null;
  const [logResult, setLogResult] = useState<{ key: string; state: LogState } | null>(null);
  useEffect(() => {
    if (!logKey || !token) return;
    let alive = true;
    affiliateApi
      .commissions(storeSlug, page, token)
      .then((data) => alive && setLogResult({ key: logKey, state: { status: 'ready', data } }))
      .catch(() => alive && setLogResult({ key: logKey, state: { status: 'error' } }));
    return () => {
      alive = false;
    };
  }, [logKey, storeSlug, page, token]);
  const log: LogState = logResult && logResult.key === logKey ? logResult.state : { status: 'loading' };

  const retry = useCallback(() => setReload((n) => n + 1), []);

  if (summary.status === 'loading') {
    return (
      <div className="store-surface store-bd rounded-2xl border p-8">
        <div className="animate-pulse space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-16 bg-gray-100 rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (summary.status === 'none' || summary.status === 'error') {
    return (
      <div className="store-surface store-bd rounded-2xl border p-12 text-center" data-testid={`affiliate-${summary.status}`}>
        <Handshake className="w-10 h-10 text-gray-300 mx-auto mb-3" />
        {summary.status === 'none' ? (
          <p className="text-sm text-gray-500">{appOn ? t('notAffiliate') : ''}</p>
        ) : (
          <>
            <p className="text-sm text-gray-500 mb-4">{t('loadFailed')}</p>
            <button
              type="button"
              onClick={retry}
              className="inline-block rounded-xl px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
            >
              {t('retry')}
            </button>
          </>
        )}
      </div>
    );
  }

  const s = summary.summary;
  const currency = s.currency;
  const money = (amount: string) => formatAffiliateMoney(amount, currency, locale);
  const shareLink = s.code_active && origin
    ? affiliateShareLink({ origin, rootPath: lp('/'), code: s.code, settings: checkoutSettings })
    : null;
  const discount = buyerDiscount(s.discount_kind, s.discount_value);
  const cards = [
    { key: 'pending', label: t('pending'), hint: t('pendingHint'), amount: s.totals.pending },
    { key: 'available', label: t('available'), hint: t('availableHint'), amount: s.totals.available },
    { key: 'paid', label: t('paid'), hint: t('paidHint'), amount: s.totals.paid },
  ];

  return (
    <div className="space-y-6">
      <div className="store-surface store-bd rounded-2xl border overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-100">
          <h1 className="text-lg font-semibold text-gray-900" {...enter(motion)}>{t('title')}</h1>
          <p className="text-sm text-gray-500 mt-1">{t('intro')}</p>
        </div>
        <div className="p-6 space-y-4" {...enter(motion, 1)}>
          {!s.code_active && (
            <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="affiliate-inactive">
              {t('codeInactive')}
            </p>
          )}
          {s.code && <CopyField label={t('codeLabel')} value={s.code} copyLabel={t('copyCode')} testId="affiliate-code" />}
          {shareLink && (
            <div>
              <CopyField label={t('linkLabel')} value={shareLink} copyLabel={t('copyLink')} testId="affiliate-link" />
              <p className="text-xs text-gray-500 mt-1.5">{t('linkHint')}</p>
            </div>
          )}
          <ul className="text-sm text-gray-700 space-y-1">
            {discount && (
              <li data-testid="affiliate-discount">
                {discount.kind === 'percentage'
                  ? t('buyerDiscountPercent', { percent: formatRatePercent(Math.round(discount.value * 100), locale) })
                  : t('buyerDiscountAmount', { amount: formatAffiliateMoney(String(discount.value), currency, locale) })}
              </li>
            )}
            <li data-testid="affiliate-rate">{t('commissionRate', { rate: formatRatePercent(s.rate_bp, locale) })}</li>
          </ul>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {cards.map((card, i) => (
          <div
            key={card.key}
            className="store-surface store-bd rounded-2xl border p-5"
            data-testid={`affiliate-total-${card.key}`}
            {...enter(motion, i + 2)}
          >
            <p className="text-xs font-medium text-gray-500">{card.label}</p>
            <p className="text-xl font-semibold text-gray-900 mt-1 tabular-nums">{money(card.amount)}</p>
            <p className="text-xs text-gray-400 mt-1">{card.hint}</p>
          </div>
        ))}
      </div>

      <div className="store-surface store-bd rounded-2xl border overflow-hidden" {...enter(motion, 5)}>
        <div className="px-6 py-4 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-gray-900">{t('historyTitle')}</h2>
        </div>
        {log.status === 'loading' ? (
          <div className="p-6 animate-pulse space-y-2">
            {[1, 2, 3].map((i) => <div key={i} className="h-8 bg-gray-100 rounded-lg" />)}
          </div>
        ) : log.status === 'error' ? (
          <div className="p-6 text-center">
            <p className="text-sm text-gray-500 mb-3">{t('loadFailed')}</p>
            <button type="button" onClick={retry} className="text-sm font-medium text-gray-700 underline underline-offset-2 min-h-11">
              {t('retry')}
            </button>
          </div>
        ) : log.data.items.length === 0 ? (
          <p className="p-6 text-sm text-gray-500 text-center" data-testid="affiliate-log-empty">{t('emptyHistory')}</p>
        ) : (
          <>
            <table className="w-full text-sm" data-testid="affiliate-log">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th scope="col" className="px-6 py-2 text-start font-medium">{t('colDate')}</th>
                  <th scope="col" className="px-6 py-2 text-end font-medium">{t('colAmount')}</th>
                  <th scope="col" className="px-6 py-2 text-end font-medium">{t('colStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {log.data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="px-6 py-3 text-gray-700">{formatAffiliateDay(row.date, locale)}</td>
                    <td className="px-6 py-3 text-end font-medium text-gray-900 tabular-nums">{money(row.amount)}</td>
                    <td className="px-6 py-3 text-end">
                      <span className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${STATUS_STYLE[row.status] ?? 'bg-gray-100 text-gray-600'}`}>
                        {t(`status.${row.status}`)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pageCount(log.data.total, log.data.limit) > 1 && (
              <div className="flex items-center justify-between gap-3 px-6 py-3 border-t border-gray-100 text-sm">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-11 px-3 font-medium text-gray-700 disabled:text-gray-300"
                >
                  {t('prev')}
                </button>
                <span className="text-xs text-gray-500">
                  {t('pageOf', { page: log.data.page, pages: pageCount(log.data.total, log.data.limit) })}
                </span>
                <button
                  type="button"
                  disabled={page >= pageCount(log.data.total, log.data.limit)}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-11 px-3 font-medium text-gray-700 disabled:text-gray-300"
                >
                  {t('next')}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <p className="text-xs text-gray-500 px-1">{t('payoutNote')}</p>
    </div>
  );
}
