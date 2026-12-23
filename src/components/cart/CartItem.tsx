'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { formatPrice } from '@/lib/format';
import { resolveMediaUrl } from '@/lib/api';
import { StoreImage } from '@/components/StoreImage';
import { isSvgSrc } from '@/lib/storeMedia';
import { useDisplayPrice } from '@/hooks/useDisplayPrice';
import { insufficientStockAvailable } from '@/lib/productQuantity';
import { UnavailableInMarketNotice } from './UnavailableInMarket';
// Direct module imports (not the barrel) keep the evaluator out of the cart chunk (M5 D24).
import { hasPersonalizationGroups } from '@multi-stores/core/personalization/display';
import { isFileRefPath } from '@multi-stores/core/personalization/rules';
import { PersonalizationSummary, type SummaryDisplayLine } from './PersonalizationSummary';
import type { CartLineDesign } from '@/hooks/useCart';
import { useCartDesign } from '@/components/designer/useCartDesign';
import { DesignLineExtras } from './DesignLineExtras';
import { collapseLine, flowMotionLive } from './FlowMotion';

export interface CartItemData {
  id: string;
  productId: string;
  title: string;
  price: number;
  quantity: number;
  imageUrl?: string;
  variant?: string;
  customFields?: Record<string, unknown>;
  /** Resolved "label: value" lines; preferred over the raw id-keyed map.
   *  Personalization app lines also carry group keys (grouped rendering). */
  customFieldDisplay?: SummaryDisplayLine[];
  currency?: string;
  /** b2b stores: estimated rate of the line, for the company net view. */
  taxRateBp?: number | null;
  /** Markets app: hidden in the request market — no price, remove only. */
  unavailableInMarket?: boolean;
  /** Personalization app: the server could not validate the line any more. */
  personalizationInvalid?: boolean;
  /** QShot hand-off: required values are missing (completed on the cart page). */
  personalizationIncomplete?: boolean;
  /** Designer app (M4.2): the line's design (passed by the drawer from the cart line). */
  design?: CartLineDesign;
}

// Turn a stored custom-field value into short display text: option labels
// win, files show their name, booleans a check mark, everything else as-is.
export function formatCartFieldValue(value: unknown, display?: string | null): string {
  if (display) return display;
  if (value === true) return '\u2713';
  if (value === false) return '\u2014';
  if (value && typeof value === 'object') {
    const obj = value as { name?: unknown; url?: unknown };
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.url === 'string') return obj.url.split('/').pop() || '';
    return '';
  }
  return String(value ?? '');
}

/** File references (customer uploads) inside a stored custom-field value. */
function fileRefsOf(value: unknown): string[] | null {
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0 || !list.every((v) => typeof v === 'string' && isFileRefPath(v))) return null;
  return list as string[];
}

/**
 * One custom-field value of a cart line: uploaded files as small thumbnails
 * (their public preview), everything else as text.
 */
export function CartFieldValue({ value, display }: { value: unknown; display?: string | null }) {
  const files = display ? null : fileRefsOf(value);
  if (!files) return <>{formatCartFieldValue(value, display)}</>;
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {files.map((url, i) => (
        <StoreImage key={`${url}-${i}`} src={resolveMediaUrl(url)} alt="" width={24} height={24} sizes="24px" unoptimized={isSvgSrc(url)} className="w-6 h-6 rounded object-cover border border-gray-200" />
      ))}
    </span>
  );
}

interface CartItemProps {
  item: CartItemData;
  onUpdateQuantity: (id: string, quantity: number) => void;
  onRemove: (id: string) => void;
  locale?: string;
  /** Highest quantity this line may take (product `max_per_order` minus the
   *  product's other lines, see `lineMaxQty`); null/absent = no limit. */
  maxQuantity?: number | null;
  /** The product's per-order limit, for the "max per order" hint. */
  maxPerOrder?: number;
  /** Set when stock is what bounds the line (`lineQuantityCap`): the hint
   *  then reads "Only N left". */
  stockLeft?: number | null;
}

export function CartItem({ item, onUpdateQuantity, onRemove, locale = 'en', maxQuantity = null, maxPerOrder, stockLeft = null }: CartItemProps) {
  const t = useTranslations();
  const [updating, setUpdating] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  // Set by the first quantity change while the store motion style runs: the new number then fades in.
  const [swap, setSwap] = useState(false);
  // Units the API said are left when it refused a raise (stock moved since
  // the cart was loaded).
  const [refusedLeft, setRefusedLeft] = useState<number | null>(null);
  const display = useDisplayPrice();
  const currency = item.currency || 'EUR';
  // Company view (b2b app) shows the net line total; persons the gross.
  const lineTotal = display(item.price, item.taxRateBp, currency).amount * item.quantity;
  // Per-order limit (B2): the + step stops at the line's share of it.
  const atLimit = typeof maxQuantity === 'number' && item.quantity + 1 > maxQuantity;
  // Designer lines: the proof replaces the product image once it exists.
  const design = item.design;
  const designInfo = useCartDesign(design, item.id.startsWith('local_'));
  const [proofFailed, setProofFailed] = useState(false);
  const proofImg = design && designInfo.proofUrl && !proofFailed ? resolveMediaUrl(designInfo.proofUrl) : '';
  const img = proofImg || resolveMediaUrl(item.imageUrl);
  // M5.6: a double-sided design shows its back proof as a second thumbnail.
  const [backFailed, setBackFailed] = useState(false);
  const backImg = design && designInfo.doubleSided && designInfo.proofBackUrl && !backFailed ? resolveMediaUrl(designInfo.proofBackUrl) : '';
  const unavailable = item.unavailableInMarket === true;
  // Designer app: the design's own message replaces the generic one.
  const designInvalid = design?.invalid === true;

  async function handleQuantity(qty: number) {
    if (qty < 1) return;
    if (flowMotionLive(rowRef.current)) setSwap(true);
    setUpdating(true);
    setRefusedLeft(null);
    try {
      await onUpdateQuantity(item.id, qty);
    } catch (err) {
      const left = insufficientStockAvailable(err);
      if (left === null) throw err;
      setRefusedLeft(left);
    } finally {
      setUpdating(false);
    }
  }
  const onlyLeft = refusedLeft ?? (atLimit ? stockLeft : null);

  // With the store motion style the line closes first (0.25 s), then leaves.
  async function handleRemove() {
    const leave = collapseLine(rowRef.current);
    if (!leave) return onRemove(item.id);
    await leave.done;
    // A failed removal opens the line again (it is still in the cart).
    try { await onRemove(item.id); } catch { leave.restore(); }
  }

  return (
    // data-clarity-mask: cart lines can carry personalization (names).
    <div ref={rowRef} data-clarity-mask="True" className={`flex gap-3 py-4 border-b border-gray-100 last:border-b-0 transition-opacity ${updating ? 'opacity-50' : ''}`}>
      {/* Thumbnail with quantity badge */}
      <div className="relative w-16 h-16 shrink-0">
        <div className={`w-full h-full rounded-lg overflow-hidden border border-gray-200 bg-gray-50 ${unavailable ? 'opacity-50 grayscale' : ''}`}>
          {img ? (
            proofImg ? (
              // Design proofs stay a raw <img>: the file may not exist yet and
              // the onError fallback swaps back to the catalog image.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={img}
                alt={item.title}
                width={64}
                height={64}
                decoding="async"
                className="w-full h-full object-contain bg-white"
                onError={() => setProofFailed(true)}
              />
            ) : (
              <StoreImage
                src={img}
                alt={item.title}
                width={64}
                height={64}
                sizes="64px"
                unoptimized={isSvgSrc(img)}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full bg-gray-100" />
          )}
        </div>
        <span className="absolute -top-1.5 -inset-e-1.5 w-4 h-4 rounded-full bg-gray-600 text-white text-[9px] font-bold flex items-center justify-center z-10">
          {item.quantity}
        </span>
        {design && designInfo.doubleSided && (
          <div
            className="mt-1 w-full h-16 rounded-lg overflow-hidden border border-gray-200 bg-gray-50"
            title={t('designer.backSide')}
            data-cart-back-proof
          >
            {backImg ? (
              // Back proof: raw <img> for the same onError fallback as the front proof.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={backImg} alt={t('designer.backSide')} decoding="async" className="w-full h-full object-contain bg-white" onError={() => setBackFailed(true)} />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[9px] text-gray-400">{t('designer.backSide')}</div>
            )}
          </div>
        )}
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className={`text-sm font-medium leading-snug line-clamp-2 ${unavailable ? 'text-gray-400' : 'text-gray-900'}`}>{item.title}</h3>
          {/* An unavailable line has no valid price in this market. */}
          {!unavailable && (
            <p className="text-sm font-semibold text-gray-900 shrink-0">{formatPrice(lineTotal, currency, locale)}</p>
          )}
        </div>

        {unavailable && <UnavailableInMarketNotice />}

        {item.variant && (
          <p className="text-xs text-gray-500">{item.variant}</p>
        )}
        {design && designInfo.doubleSided && (
          <p className="text-xs font-medium text-gray-600" data-cart-double-sided>{t('designer.doubleSided')}</p>
        )}

        {hasPersonalizationGroups(item.customFieldDisplay) ? (
          <PersonalizationSummary display={item.customFieldDisplay!} />
        ) : item.customFieldDisplay && item.customFieldDisplay.length > 0 ? (
          <div className="flex flex-wrap gap-x-2 gap-y-0.5">
            {item.customFieldDisplay.map((f) => (
              <span key={f.id} className="text-xs text-gray-400">
                {f.label}: <CartFieldValue value={f.value} display={f.display} />
              </span>
            ))}
          </div>
        ) : item.customFields && Object.keys(item.customFields).length > 0 ? (
          // Legacy items without resolved labels: show only the values so the
          // customer never sees a raw field id.
          <div className="flex flex-wrap gap-x-2 gap-y-0.5">
            {Object.entries(item.customFields).map(([k, v]) => (
              <span key={k} className="text-xs text-gray-400"><CartFieldValue value={v} /></span>
            ))}
          </div>
        ) : null}

        <DesignLineExtras design={design} info={designInfo} unavailable={unavailable} />

        {item.personalizationInvalid && !designInvalid && (
          <p className="text-xs text-red-600">{t('personalization.invalidLine')}</p>
        )}
        {item.personalizationIncomplete && (
          <p className="text-xs font-medium text-amber-700" data-testid="cart-line-incomplete">{t('cart.completeLine.missing')}</p>
        )}


        {/* Unavailable line: the API rejects quantity changes, so only Remove. */}
        {unavailable ? (
          <div className="flex items-center justify-end mt-auto pt-2">
            <button
              type="button"
              onClick={handleRemove}
              className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-3 min-h-11 text-xs font-medium text-gray-700 hover:text-red-600 hover:border-red-200 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('cart.remove')}
            </button>
          </div>
        ) : (
        /* Quantity controls + remove */
        <div className="flex items-center justify-between mt-auto pt-2">
          {/* 44px touch targets (M5 D18) */}
          <div className="flex items-center border border-gray-200 rounded-md overflow-hidden">
            <button
              onClick={() => handleQuantity(item.quantity - 1)}
              disabled={updating || item.quantity <= 1}
              className="size-11 flex items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label={t('common.decreaseQuantity')}
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="min-w-8 h-11 px-1 flex items-center justify-center text-xs font-medium text-gray-900 border-x border-gray-200">
              {swap ? <span key={item.quantity} data-cx-swap="">{item.quantity}</span> : item.quantity}
            </span>
            <button
              onClick={() => handleQuantity(item.quantity + 1)}
              disabled={updating || atLimit}
              className="size-11 flex items-center justify-center text-gray-500 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              aria-label={t('common.increaseQuantity')}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <button
            onClick={handleRemove}
            className="size-11 flex items-center justify-center text-gray-400 hover:text-red-500 transition-colors"
            aria-label={t('cart.remove')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
        )}
        {typeof onlyLeft === 'number' ? (
          <p role="status" className="mt-1 text-xs text-gray-500">{t('cart.onlyLeft', { count: onlyLeft })}</p>
        ) : atLimit && typeof maxPerOrder === 'number' && (
          <p className="mt-1 text-xs text-gray-500">{t('cart.maxPerOrder', { max: maxPerOrder })}</p>
        )}
      </div>
    </div>
  );
}
