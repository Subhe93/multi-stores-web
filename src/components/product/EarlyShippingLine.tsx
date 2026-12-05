'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Truck } from 'lucide-react';
import { formatPrice } from '@/lib/format';
import { productRequiresShipping } from '@/lib/requiresShipping';
import { useCheckoutSettings } from '@/hooks/useCheckoutSettings';
import { useEarlyShippingCost } from '@/hooks/useEarlyShipping';
import { useDesignerSession } from '@/components/designer/DesignerSession';
import type { EarlyShippingScenario } from '@/lib/earlyShipping';
import type { ProductPageState } from '@/components/product/state/ProductPageState';

// ── Early shipping line (M177 step 2) ────────────────────────────────────────
// "+ shipping <amount>" or "Free shipping" for one priced scenario, on a
// variant card or under the buy button. Parents mount `EarlyShippingLine`
// only when the store switch (`checkout_settings.show_shipping_early`) is on:
// with it off no hook of this file runs, no request is sent and the page
// markup is unchanged.

export type EarlyShippingLineVariant = 'buy' | 'card-grid' | 'card-list';

interface EarlyShippingLineProps {
  productId: string;
  /** Null = nothing to price (shows `fallback`). */
  scenario: EarlyShippingScenario | null;
  needsShipping: boolean;
  currency: string;
  locale: string;
  variant: EarlyShippingLineVariant;
  /** Rendered while there is no figure (e.g. the card's own free-shipping badge). */
  fallback?: ReactNode;
  /** Colour of a paid amount on a card (the card's muted text colour). */
  mutedColor?: string;
  /** Pill colours of the list card (the card's neutral pill). */
  pillStyle?: CSSProperties;
}

export function EarlyShippingLine({
  productId,
  scenario,
  needsShipping,
  currency,
  locale,
  variant,
  fallback,
  mutedColor,
  pillStyle,
}: EarlyShippingLineProps) {
  const t = useTranslations('product');
  const { status, cost } = useEarlyShippingCost(productId, scenario, needsShipping);
  if (status !== 'ready' || cost === null) return <>{fallback ?? null}</>;
  const free = cost === 0;
  const text = free ? t('earlyShippingFree') : t('earlyShippingCost', { amount: formatPrice(cost, currency, locale) });
  const marks = { 'data-early-shipping': '', 'data-free': free ? '' : undefined };

  if (variant === 'card-list') {
    return (
      <span
        {...marks}
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium"
        style={pillStyle}
      >
        <Truck className="h-3 w-3" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (variant === 'card-grid') {
    return (
      <span
        {...marks}
        className={`mt-0.5 inline-flex items-center gap-1 text-xs font-medium ${free ? 'text-green-600' : ''}`}
        style={free ? undefined : { color: mutedColor }}
      >
        <Truck className="h-3 w-3" aria-hidden="true" />
        {text}
      </span>
    );
  }
  return (
    <p {...marks} className="flex items-center justify-center gap-1.5 text-center text-xs text-gray-500">
      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
      {text}
    </p>
  );
}

/**
 * The buy-area line of a product page: the current line total and quantity.
 * Nothing unless the store switch is on; nothing during a designer session
 * or until every option is picked (the line total is not final before that).
 */
export function StateEarlyShippingLine({ state }: { state: ProductPageState }) {
  const settings = useCheckoutSettings();
  if (settings.show_shipping_early !== true) return null;
  return <BuyEarlyShippingLine state={state} />;
}

function BuyEarlyShippingLine({ state }: { state: ProductPageState }) {
  const designer = useDesignerSession();
  if (designer) return null;
  const resolved = state.variants.length === 0 || Boolean(state.selectedVariant);
  // A sold-out or draft product cannot be bought: no shipping promise.
  const scenario = resolved && !state.isAddBlocked ? { itemCount: state.quantity, subtotal: state.displayPrice } : null;
  return (
    <EarlyShippingLine
      productId={state.product.id}
      scenario={scenario}
      needsShipping={productRequiresShipping(state.product)}
      currency={state.currency}
      locale={state.locale}
      variant="buy"
    />
  );
}
