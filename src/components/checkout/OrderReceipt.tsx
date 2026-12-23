'use client';

import Link from 'next/link';
import { orderLineOptionsLabel } from '@/lib/variantOptionLabels';
import { useTranslations, useLocale } from 'next-intl';
import { Package, ArrowRight } from 'lucide-react';
import { useLocalePath } from '@/hooks/useLocalePath';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { formatPrice } from '@/lib/format';
import { deriveNetTotals, taxLinesFromLegacy, type TaxPricingMode } from '@/lib/tax';
import { TaxLineRows, useTaxLineLabel } from '@/components/cart/TaxLineRows';
import { CompanyBlock, isCompanyOrder } from '@/components/checkout/CompanyBlock';
import { TermsAcceptanceNote } from '@/components/checkout/TermsAcceptanceNote';
import { OrderFieldValues } from '@/components/account/OrderFieldValues';
import { useStorePrimaryLocale } from '@/hooks/useStorePrimaryLocale';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { continueShoppingLink, externalSiteUrl } from '@/lib/externalReturn';
import { ExternalReturnPanel } from '@/components/checkout/ExternalReturnPanel';
import type { OrderFieldValueRow } from '@/lib/customFields';
import { orderRequiresShipping } from '@/lib/requiresShipping';
import { enter } from '@/components/cart/FlowMotion';
import { hover, type MotionProp } from '@/themes/creative/recipes';

// ── Minimal order shape needed to render the receipt ───────────────────────
// Mirrors the storefront's /orders/:id response (OrdersService.findById uses
// the itemsWithProduct include). Kept narrow so the type stays maintainable.

interface Translation { locale: string; title: string }

export interface OrderReceiptItem {
  id: string;
  /** Catalog product of the line (custom products: `custom_product_id`). */
  product_id?: string | null;
  custom_product_id?: string | null;
  quantity: number;
  unit_price: number | string;
  total_price?: number | string;
  /** Server-resolved display image for this line (see OrdersService). */
  image_url?: string | null;
  product?: {
    translations?: Translation[];
    images?: { url: string }[];
  } | null;
  variant?: { options?: Record<string, string> } | null;
  /** M159: the sold options in the buyer's language at purchase (null = none). */
  variant_options_display?: unknown;
  /** Personalization snapshot rows (M4.0 §6). */
  custom_field_values?: OrderFieldValueRow[];
  custom_product?: {
    translations?: Translation[];
    mockup_images?: { url: string }[];
    product?: { images?: { url: string }[] } | null;
  } | null;
}

export interface OrderReceiptOrder {
  id: string;
  order_number: string;
  /** "paid" once the payment is confirmed; COD orders are placed unpaid. */
  payment_status?: string | null;
  payment_method?: string | null;
  subtotal: number | string;
  shipping_cost: number | string;
  /** Display name of the shipping method chosen at checkout (phase C). */
  shipping_method_name?: string | null;
  /** DELIVERY vs in-store PICKUP; drives the label of the shipping row. */
  shipping_method_type?: 'DELIVERY' | 'PICKUP' | null;
  /** False when no line needed shipping at purchase time (snapshot); absent
   *  on an older API. Read through `lib/requiresShipping`. */
  requires_shipping?: boolean | null;
  discount_amount: number | string;
  total: number | string;
  currency?: string;
  /** Tax snapshot taken at order creation (API-CONTRACT-TAX): itemized lines
   *  + pricing mode. `tax_rate_bp` / `tax_amount` are the legacy single-rate
   *  compat fields (headline rate / tax total). */
  tax_lines?: unknown;
  tax_pricing_mode?: TaxPricingMode | null;
  tax_rate_bp?: number | null;
  tax_amount?: number | string | null;
  shipping_tax_amount?: number | string | null;
  /** b2b app snapshot (M2-DESIGN D4): how the order was bought. All null /
   *  absent for person orders and stores without the app. */
  customer_type?: 'PERSON' | 'COMPANY' | null;
  company_name?: string | null;
  org_number?: string | null;
  vat_number?: string | null;
  buyer_reference?: string | null;
  /** b2b app M2.5: why the order carries no VAT, and the VIES evidence. */
  tax_exempt_reason?: 'REVERSE_CHARGE' | 'CUSTOMER_EXEMPT' | null;
  vat_validation?: unknown;
  /** Terms acceptance of the order (M190, public projection); absent / null
   *  for an order placed without the checkbox. */
  terms_acceptance?: unknown;
  items: OrderReceiptItem[];
}

function pickTitle(translations: Translation[] | undefined, locale: string): string {
  if (!translations?.length) return '';
  return (
    translations.find((t) => t.locale === locale)?.title ||
    translations.find((t) => t.locale === 'en')?.title ||
    translations[0]?.title ||
    ''
  );
}

function variantLabel(options?: Record<string, string>): string {
  if (!options || typeof options !== 'object') return '';
  return Object.entries(options).map(([k, v]) => `${k}: ${v}`).join(' / ');
}

interface OrderReceiptProps {
  /** Full order; while null only the action buttons render. */
  order: OrderReceiptOrder | null;
  /** Order id for the "view order" link — may be known before the order loads. */
  orderId: string | null;
  /** Hide the "view order" link (guest-safe confirmation without a login). Defaults to shown. */
  showOrderLink?: boolean;
  /**
   * Final good state of the order (headless P3): when set and the store has
   * an external site, the "back to <site>" panel replaces the shopping link.
   * Ignored by stores without an external site.
   */
  externalReturn?: { orderNumber: string | null | undefined; orderId: string | null | undefined } | null;
  /** Store motion style (flow pages): the summary rises once. Unset = static. */
  motion?: MotionProp;
  /**
   * Terms acceptance from the confirmation answer (M190), used while there
   * is no order to read it from (a guest on the Kustom confirmation page).
   */
  termsAcceptance?: unknown;
}

// Shared receipt block for the checkout confirmation pages (Stripe/COD and
// Kustom): line items, totals and the post-purchase action buttons.
export function OrderReceipt({ order, orderId, showOrderLink = true, externalReturn = null, motion, termsAcceptance }: OrderReceiptProps) {
  const t = useTranslations();
  const locale = useLocale();
  // Label fallback of the snapshot rows (store primary locale).
  const primaryLocale = useStorePrimaryLocale();
  // Tax row labels; the 0 % row of an exempt order reads "VAT 0 % — Reverse charge".
  const taxLabel = useTaxLineLabel();
  const lp = useLocalePath();
  // Continue shopping goes to the store's external site when it has one (P3).
  const checkoutSettings = useCheckoutSettings();
  const shoppingLink = continueShoppingLink(checkoutSettings, lp('/products'));
  const showReturnPanel = Boolean(externalReturn) && externalSiteUrl(checkoutSettings) !== null;

  const currency = order?.currency || 'EUR';
  // Money in the storefront locale (M5 D4): `1 234,00 kr`, not `SEK 1,234.00`.
  const fmt = (v: number) => formatPrice(v, currency, locale);
  const taxLines = order ? taxLinesFromLegacy(order, t('cart.tax')) : [];
  const taxExclusive = order?.tax_pricing_mode === 'EXCLUSIVE';
  // An order of services / digital products only has no shipping row.
  const needsShipping = orderRequiresShipping(order);
  // Company order on an INCLUSIVE store: net rows derived from the snapshot
  // (M2-DESIGN D4), keyed on the order itself — never on the buyer cookie.
  const companyNet = Boolean(order) && isCompanyOrder(order) && !taxExclusive;
  const net = order && companyNet ? deriveNetTotals({ ...order, tax_amount: order.tax_amount ?? taxLines.reduce((s, l) => s + l.tax_amount, 0) }) : null;

  return (
    <>
      {/* Order items — only shown once we have the full order. While loading
          we keep just the success message so the page stays snappy. */}
      {order && order.items?.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 mb-6" {...enter(motion, 3)}>
          <h2 className="text-sm font-semibold text-gray-900 mb-4">
            {t('checkout.orderSummary')}
          </h2>
          <div className="divide-y divide-gray-100">
            {order.items.map((item) => {
              const title =
                pickTitle(item.custom_product?.translations, locale) ||
                pickTitle(item.product?.translations, locale) ||
                t('cart.productFallback');
              // Server-resolved per line (mockup → chosen option value's
              // image → product photo); the chain is a legacy fallback.
              const imgUrl =
                item.image_url ||
                item.custom_product?.mockup_images?.[0]?.url ||
                item.custom_product?.product?.images?.[0]?.url ||
                item.product?.images?.[0]?.url;
              // M159: the options as the buyer saw them, else canonical.
              const vLabel = item.variant?.options
                ? (orderLineOptionsLabel(item.variant_options_display) ?? variantLabel(item.variant.options))
                : '';
              const unit = Number(item.unit_price ?? 0);
              const lineTotal = unit * item.quantity;
              return (
                <div key={item.id} className="flex items-center gap-3 py-3">
                  {imgUrl ? (
                    <StoreImage
                      src={resolveMediaUrl(imgUrl)}
                      alt={title}
                      width={48}
                      height={48}
                      sizes="48px"
                      unoptimized={isSvgSrc(resolveMediaUrl(imgUrl))}
                      className="w-12 h-12 rounded-lg object-cover border border-gray-100"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-gray-100 flex items-center justify-center text-gray-300 text-[10px] text-center leading-tight">
                      {t('product.noImage')}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{title}</p>
                    {vLabel && <p className="text-xs text-gray-500">{vLabel}</p>}
                    <OrderFieldValues rows={item.custom_field_values} locale={locale} primaryLocale={primaryLocale} className="space-y-1 my-0.5" />
                    <p className="text-xs text-gray-400">{t('product.quantity')}: {item.quantity}</p>
                  </div>
                  <p className="text-sm font-semibold text-gray-900 shrink-0">
                    {fmt(lineTotal)}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Totals */}
          {net ? (
            // Company order, INCLUSIVE store: net subtotal / shipping, net total,
            // VAT as regular rows, then the gross "Total incl. VAT".
            <div className="border-t border-gray-100 mt-3 pt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">{t('b2b.subtotalExclVat')}</span>
                <span className="text-gray-900">{fmt(net.net_items)}</span>
              </div>
              {needsShipping && (
              <div className="flex justify-between">
                <span className="text-gray-500">
                  {order.shipping_method_type === 'PICKUP' ? t('checkout.pickUpInStore') : t('cart.shipping')}
                  {order.shipping_method_name ? ` (${order.shipping_method_name})` : ''}
                </span>
                <span className="text-gray-900">{fmt(net.net_shipping)}</span>
              </div>
              )}
              {Number(order.discount_amount) > 0 && (
                <p className="text-xs text-gray-500">{t('b2b.includesDiscount', { amount: fmt(Number(order.discount_amount)) })}</p>
              )}
              {/* Exempt order (M2.5): the net total equals the total — skipped. */}
              {!order.tax_exempt_reason && (
              <div className="flex justify-between font-medium border-t border-gray-100 pt-2">
                <span className="text-gray-700">{t('b2b.netTotal')}</span>
                <span className="text-gray-900">{fmt(net.net_total)}</span>
              </div>
              )}
              {taxLines.map((line, i) => (
                <div key={`${line.label}-${line.rate_bp}-${i}`} className="flex justify-between">
                  <span className="text-gray-500">{taxLabel(line)}</span>
                  <span className="text-gray-900">{fmt(line.tax_amount)}</span>
                </div>
              ))}
              <div className="flex justify-between font-semibold text-base border-t border-gray-100 pt-2">
                <span>{order.tax_exempt_reason ? t('cart.total') : t('b2b.totalInclVat')}</span>
                <span>{fmt(Number(order.total))}</span>
              </div>
            </div>
          ) : (
          <div className="border-t border-gray-100 mt-3 pt-3 space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">{t('cart.subtotal')}</span>
              <span className="text-gray-900">{fmt(Number(order.subtotal))}</span>
            </div>
            {needsShipping && (
            <div className="flex justify-between">
              <span className="text-gray-500">
                {order.shipping_method_type === 'PICKUP' ? t('checkout.pickUpInStore') : t('cart.shipping')}
                {order.shipping_method_name ? ` (${order.shipping_method_name})` : ''}
              </span>
              <span className="text-gray-900">{fmt(Number(order.shipping_cost))}</span>
            </div>
            )}
            {Number(order.discount_amount) > 0 && (
              <div className="flex justify-between">
                <span className="text-green-600">{t('cart.discount')}</span>
                <span className="text-green-600">-{fmt(Number(order.discount_amount))}</span>
              </div>
            )}
            {/* EXCLUSIVE: tax was added on top, so its rows precede the total. */}
            {taxExclusive && taxLines.map((line, i) => (
              <div key={`${line.label}-${line.rate_bp}-${i}`} className="flex justify-between">
                <span className="text-gray-500">{taxLabel(line)}</span>
                <span className="text-gray-900">{fmt(line.tax_amount)}</span>
              </div>
            ))}
            <div className="flex justify-between font-semibold text-base border-t border-gray-100 pt-2">
              <span>{t('cart.total')}</span>
              <span>{fmt(Number(order.total))}</span>
            </div>
            {/* INCLUSIVE: informational, the total already contains the tax. */}
            {!taxExclusive && (
              <TaxLineRows lines={taxLines} currency={currency} variant="muted" format={fmt} />
            )}
          </div>
          )}
        </div>
      )}

      {/* Company snapshot (b2b app) — rendered from the order, regardless of the app state. */}
      <CompanyBlock order={order} className="mb-6" />

      {/* Terms acceptance (M190): nothing for an order without one. */}
      <TermsAcceptanceNote acceptance={order?.terms_acceptance ?? termsAcceptance} className="mb-6" />

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        {/* A store without customer accounts shows no "view order" link. */}
        {orderId && showOrderLink && !checkoutSettings.no_customer_accounts && (
          <Link
            href={lp(`/account/orders/${orderId}`)}
            {...hover(motion, 'press')}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--store-primary, #2563eb)', color: 'var(--store-primary-contrast, #fff)' }}
          >
            <Package className="w-4 h-4" />
            {t('checkout.viewOrder')}
          </Link>
        )}
        {!showReturnPanel && (
        <Link
          {...shoppingLink}
          {...hover(motion, 'press')}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors"
        >
          {t('checkout.backToShopping')}
          <ArrowRight className="w-4 h-4 rtl:rotate-180" />
        </Link>
        )}
      </div>
      {showReturnPanel && externalReturn && (
        <ExternalReturnPanel orderNumber={externalReturn.orderNumber} orderId={externalReturn.orderId} />
      )}
    </>
  );
}
