/**
 * Guest cart line helpers (M4.0 §1.2). Pure functions used by `useCart` so
 * the merge rules can be unit-tested without React.
 *
 * Lines merge only when product, variant, bundle offer AND personalization
 * match: `lineKey(customFields)` is '' without personalization, so carts of
 * products without custom fields merge exactly as before M4.0.
 */
// Imported from the rules module directly (not the barrel) so the cart chunk
// does not pull the M4.1 evaluator along (M5 D24).
import { lineKey, normalizeFieldValues } from '@multi-stores/core/personalization/rules';
import { isKnownRate } from '@/lib/b2bPrice';
import { lineRequiresShipping } from '@/lib/requiresShipping';
import type {
  CartCustomFieldDisplay,
  CartItem,
  CartItemMetadata,
  DesignLinePatch,
  DesignLineReplacement,
} from '@/hooks/useCart';

// ── Guest cart storage (localStorage) ────────────────────────────────────

export const GUEST_CART_KEY = 'guest_cart';
export const GUEST_COUPON_KEY = 'guest_coupon';

/** The subset of `Storage` the guest cart uses (injectable for tests). */
export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/** Parses a stored guest cart; anything unreadable is an empty cart. */
export function parseStoredGuestCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

/**
 * Writes a value to storage without ever throwing (M5 D1): a full or
 * disabled storage (Safari private mode, quota) keeps the in-memory cart and
 * returns false instead of blanking the page. `null` removes the key.
 */
export function safeStorageWrite(storage: KeyValueStorage | null | undefined, key: string, value: string | null): boolean {
  if (!storage) return false;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The guest cart carried by a cross-tab `storage` event (M5 D12): the new
 * lines when the event is about the cart key, null for any other key.
 */
export function guestCartFromStorageEvent(event: { key: string | null; newValue: string | null }): CartItem[] | null {
  if (event.key !== GUEST_CART_KEY) return null;
  return parseStoredGuestCart(event.newValue);
}

/** Merge identity of a guest line: personalization values + design id (M4.2). */
export function guestLineKey(item: Pick<CartItem, 'customFields' | 'designId'>): string {
  return lineKey(item.customFields, item.designId ?? null);
}

/** True when two lines are the same cart line (and their quantities add up). */
type LineIdentity = Pick<CartItem, 'productId' | 'variantId' | 'bundleOfferId' | 'customFields' | 'designId'>;

export function isSameGuestLine(a: LineIdentity, b: LineIdentity): boolean {
  return (
    a.productId === b.productId &&
    (a.variantId ?? undefined) === (b.variantId ?? undefined) &&
    (a.bundleOfferId ?? null) === (b.bundleOfferId ?? null) &&
    guestLineKey(a) === guestLineKey(b)
  );
}

/** Unique local line id; the random suffix keeps same-millisecond adds apart (W9). */
export function newGuestLineId(): string {
  return `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Values stored on a guest line: normalized like the server stores them, so
 * the guest key equals the server key after login. `undefined` stays
 * `undefined` (and `{}` stays `{}`) so lines without personalization keep the
 * exact stored shape (G0).
 */
export function storedGuestFields(
  customFields: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  return customFields === undefined ? undefined : normalizeFieldValues(customFields);
}

/**
 * Pricing a re-added line adopts from the add that merged into it: the
 * product page just read these values, so they replace the ones stored when
 * the line was first added (the owner may have changed the price since).
 * Only keys the add really carries are set; the line keeps its shape.
 */
function readdedLinePricing(item: CartItem, metadata: CartItemMetadata | undefined): Partial<CartItem> {
  if (typeof metadata?.price !== 'number' || !Number.isFinite(metadata.price)) return {};
  const out: Partial<CartItem> = { price: metadata.price };
  if (metadata.currency) out.currency = metadata.currency;
  if (isKnownRate(metadata.taxRateBp)) out.taxRateBp = metadata.taxRateBp;
  if (item.bundleOfferId && typeof metadata.bundleOriginalUnitPrice === 'number') {
    out.bundleOriginalUnitPrice = metadata.bundleOriginalUnitPrice;
  }
  // Designer lines: the add-on amount inside the adopted price (M5.5), so a
  // later design edit keeps moving the price by the right difference.
  if (item.designId && item.design && metadata.design?.id === item.designId) {
    const design = { ...item.design };
    delete design.addonsUnitPrice;
    const addons = metadata.design.addonsUnitPrice;
    out.design = addons ? { ...design, addonsUnitPrice: addons } : design;
  }
  return out;
}

/** Adds one line to a guest cart: merges into an identical line, else appends. */
export function addGuestLine(
  prev: CartItem[],
  productId: string,
  variantId: string | null,
  quantity: number,
  customFields: Record<string, unknown> | undefined,
  metadata: CartItemMetadata | undefined,
  makeId: () => string = newGuestLineId,
): CartItem[] {
  const bundleOfferId = metadata?.bundleOfferId || undefined;
  // Designer lines carry no field values (the server drops them, C29).
  const design = metadata?.design?.id ? metadata.design : undefined;
  const fields = design ? undefined : storedGuestFields(customFields);
  const idx = prev.findIndex((i) =>
    isSameGuestLine(i, {
      productId,
      variantId: variantId ?? undefined,
      bundleOfferId,
      customFields: fields,
      designId: design?.id,
    }),
  );
  if (idx >= 0) {
    // The line keeps its shape; a known stock number is refreshed to the one
    // the product page just read.
    const stock = typeof metadata?.stockOnHand === 'number' ? { stockOnHand: metadata.stockOnHand } : {};
    return prev.map((item, i) =>
      i === idx ? { ...item, quantity: item.quantity + quantity, ...stock, ...readdedLinePricing(item, metadata) } : item,
    );
  }
  const newItem: CartItem = {
    id: makeId(),
    productId,
    variantId: variantId ?? undefined,
    customProductId: metadata?.customProductId,
    title: metadata?.title,
    price: metadata?.price ?? 0,
    quantity,
    imageUrl: metadata?.imageUrl,
    variant: metadata?.variant,
    customerFile: metadata?.customerFile,
    currency: metadata?.currency,
    customFields: fields,
    customFieldDisplay: metadata?.customFieldDisplay,
    bundleOfferId: bundleOfferId ?? null,
    bundleOriginalUnitPrice: metadata?.bundleOriginalUnitPrice ?? null,
    bundleTitle: metadata?.bundleTitle ?? null,
    bundleLabel: metadata?.bundleLabel ?? null,
    bundleStickerText: metadata?.bundleStickerText ?? null,
    bundleCartQuantity: metadata?.bundleCartQuantity ?? null,
    // b2b stores: keep the product's estimated rate on the guest line (L8);
    // omitted (not null) elsewhere so the stored shape stays identical.
    ...(isKnownRate(metadata?.taxRateBp) ? { taxRateBp: metadata!.taxRateBp } : {}),
    // Per-order limit (B2): only on lines of a limited product.
    ...(typeof metadata?.maxPerOrder === 'number' ? { maxPerOrder: metadata.maxPerOrder } : {}),
    // Stock of the line's row (item 9): only on lines with a known number.
    ...(typeof metadata?.stockOnHand === 'number' ? { stockOnHand: metadata.stockOnHand } : {}),
    // No shipping (service / digital product): only on such lines.
    ...(lineRequiresShipping(metadata) ? {} : { requiresShipping: false as const }),
    // M160: locale of the stored title / variant; only when known.
    ...(metadata?.displayLocale ? { displayLocale: metadata.displayLocale } : {}),
    // Designer app (M4.2): only on designer lines, so other lines keep their shape.
    ...(design
      ? {
          designId: design.id,
          ...(design.token ? { designToken: design.token } : {}),
          design: {
            id: design.id,
            editable: true,
            proofUrl: design.proofUrl ?? null,
            // M5.5: only when add-ons were chosen (the line price includes them).
            ...(design.addonsUnitPrice ? { addonsUnitPrice: design.addonsUnitPrice } : {}),
            // M5.6: only on double-sided lines.
            ...(design.doubleSided ? { doubleSided: true, proofBackUrl: design.proofBackUrl ?? null } : {}),
          },
        }
      : {}),
  };
  return [...prev, newItem];
}

/**
 * Guest lines of a design after it was edited: the new text display and
 * proof (unchanged when omitted). Returns `prev` itself when no line matches.
 */
export function patchGuestDesignLine(prev: CartItem[], designId: string, patch: DesignLinePatch): CartItem[] {
  if (!prev.some((i) => i.designId === designId)) return prev;
  return prev.map((item) => {
    if (item.designId !== designId) return item;
    const base = item.design ?? { id: designId, editable: true, proofUrl: null };
    const withFront = patch.proofUrl !== undefined ? { ...base, proofUrl: patch.proofUrl } : base;
    // M5.6: a back proof marks the line double-sided.
    const withProof = patch.proofBackUrl !== undefined ? { ...withFront, doubleSided: true, proofBackUrl: patch.proofBackUrl } : withFront;
    // M5.5: a changed add-on choice moves the line price by the difference.
    if (patch.addonsUnitPrice === undefined) {
      return {
        ...item,
        ...(patch.display !== undefined ? { customFieldDisplay: patch.display } : {}),
        design: withProof,
      };
    }
    const old = base.addonsUnitPrice ?? 0;
    const next = patch.addonsUnitPrice;
    const rest = { ...withProof };
    delete rest.addonsUnitPrice;
    return {
      ...item,
      price: Math.round((item.price - old + next) * 100) / 100,
      ...(patch.display !== undefined ? { customFieldDisplay: patch.display } : {}),
      design: next > 0 ? { ...rest, addonsUnitPrice: next } : rest,
    };
  });
}

/**
 * Guest lines of a locked (ordered) design moved to its duplicate: same
 * product, variant, bundle and quantity, new design id / token / proof.
 * Returns `prev` itself when no line matches.
 */
export function replaceGuestDesignLine(
  prev: CartItem[],
  oldDesignId: string,
  next: DesignLineReplacement,
): CartItem[] {
  if (!prev.some((i) => i.designId === oldDesignId)) return prev;
  return prev.map((item) => {
    if (item.designId !== oldDesignId) return item;
    // The old token belongs to the ordered design: never carry it over.
    const rest: CartItem = { ...item };
    delete rest.designToken;
    return {
      ...rest,
      designId: next.id,
      ...(next.token ? { designToken: next.token } : {}),
      design: {
        id: next.id,
        editable: true,
        proofUrl: next.proofUrl ?? null,
        ...(next.productSlug ? { productSlug: next.productSlug } : {}),
      },
    };
  });
}

/**
 * Merges re-priced hand-off lines (cross-market `?c=`) into a guest cart:
 * an identical line gets the quantity added and the new price.
 */
export function mergeHandoffLines(prev: CartItem[], incoming: CartItem[]): CartItem[] {
  const next = [...prev];
  for (const item of incoming) {
    const idx = next.findIndex((i) => isSameGuestLine(i, item));
    // The incoming cart is the one the buyer was just using on the other
    // market; an older line of this host is replaced, not added to (adding
    // doubled the quantity when the same item sat in both carts).
    if (idx >= 0) {
      next[idx] = {
        ...next[idx]!,
        quantity: item.quantity,
        price: item.price,
        // QShot hand-off: the incoming line's missing-values flag wins.
        ...(item.personalizationIncomplete
          ? { personalizationIncomplete: true as const, missingFieldIds: item.missingFieldIds ?? [] }
          : {}),
      };
    }
    else next.push(item);
  }
  return next;
}

// ── Price refresh from the load probe (POST /orders/quote) ───────────────
// A guest line keeps the unit price stored when it was added. The cart /
// checkout load probe already asks the server to price the lines; its
// answer replaces stored values that no longer match, so the line prices
// shown equal the subtotal (and the amount charged).

/** One item of a POST /orders/quote answer, as far as the refresh reads it. */
export interface QuotedLinePrice {
  product_id?: unknown;
  custom_product_id?: unknown;
  variant_id?: unknown;
  bundle_offer_id?: unknown;
  quantity?: unknown;
  unit_price?: unknown;
  original_unit_price?: unknown;
  tax_rate_bp?: unknown;
  /** Designer add-ons priced into `unit_price` (per unit of the line). */
  designer_addons?: unknown;
}

export interface GuestPriceRefresh {
  /** The lines after the refresh; `prev` itself when nothing changed. */
  items: CartItem[];
  /** A shown amount changed: unit price, bundle "was" price or currency. */
  pricesChanged: boolean;
  /** A stored tax rate changed (moves the company net display only). */
  taxChanged: boolean;
}

/** Amount in hundredths: stored and quoted prices compare at two decimals. */
function hundredths(amount: number): number {
  return Math.round(amount * 100);
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const idOrNull = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** True when the quoted item is the answer to this probed line (the API echoes the line). */
function quoteAnswersLine(quoted: QuotedLinePrice | null | undefined, line: CartItem): quoted is QuotedLinePrice {
  if (!quoted || typeof quoted !== 'object' || !isAmount(quoted.unit_price)) return false;
  // Sent as `toKustomCartLines` sends it: the custom product id or the product id.
  const custom = line.customProductId || null;
  const product = custom ? null : line.productId || null;
  return (
    idOrNull(quoted.custom_product_id) === custom &&
    idOrNull(quoted.product_id) === product &&
    idOrNull(quoted.variant_id) === (line.variantId || null) &&
    idOrNull(quoted.bundle_offer_id) === (line.bundleOfferId || null) &&
    quoted.quantity === line.quantity
  );
}

/** Per-unit add-on amount of a quoted designer line (0 without add-ons). */
function quotedAddonsUnitPrice(quoted: QuotedLinePrice): number | null {
  if (quoted.designer_addons === undefined) return 0;
  if (!Array.isArray(quoted.designer_addons)) return null;
  let sum = 0;
  for (const addon of quoted.designer_addons as { amount?: unknown }[]) {
    if (!isAmount(addon?.amount)) return null;
    sum += addon.amount;
  }
  return hundredths(sum) / 100;
}

/**
 * The pricing values a mid-request change would have moved. Quantity is not
 * one of them: the server's unit price does not depend on the line quantity
 * (a bundle prices by its offer's quantity), so a line whose quantity changed
 * during the request still takes the quoted unit price and keeps its quantity.
 */
function samePricingSnapshot(now: CartItem, probed: CartItem): boolean {
  return (
    now.price === probed.price &&
    (now.currency ?? null) === (probed.currency ?? null) &&
    (now.taxRateBp ?? null) === (probed.taxRateBp ?? null) &&
    (now.bundleOriginalUnitPrice ?? null) === (probed.bundleOriginalUnitPrice ?? null) &&
    (now.design?.addonsUnitPrice ?? 0) === (probed.design?.addonsUnitPrice ?? 0)
  );
}

/**
 * Guest lines with the server's current pricing. `probed` are the lines the
 * quote was asked for, in request order (lines unavailable in the market are
 * not probed, so indexes refer to this list, never to the cart); `quote` is
 * the answer. The whole answer is ignored unless it carries exactly one item
 * per probed line and each item echoes its line. A line is patched only when
 * the cart still holds that same line (id, product, variant, bundle, values
 * and stored pricing unchanged since the request went out), and only
 * where a value differs: unit price, tax rate (lines that store one), bundle
 * original price (bundle lines), currency (lines that store one) and the
 * designer add-on amount inside the price. Quantities are never touched.
 */
export function refreshGuestLinePrices(
  prev: CartItem[],
  probed: readonly CartItem[],
  quote: { items?: unknown; currency?: unknown } | null | undefined,
): GuestPriceRefresh {
  const unchanged: GuestPriceRefresh = { items: prev, pricesChanged: false, taxChanged: false };
  const quoted = quote?.items;
  if (!Array.isArray(quoted) || probed.length === 0 || quoted.length !== probed.length) return unchanged;
  if (!probed.every((line, i) => quoteAnswersLine(quoted[i] as QuotedLinePrice, line))) return unchanged;
  const currency = typeof quote?.currency === 'string' && quote.currency ? quote.currency : null;

  let pricesChanged = false;
  let taxChanged = false;
  // Keyed by the line object, so a patch can only land on the line it was built for.
  const patches = new Map<CartItem, Partial<CartItem>>();
  probed.forEach((line, i) => {
    const now = prev.find((item) => item.id === line.id);
    if (!now || patches.has(now)) return;
    if (!isSameGuestLine(now, line) || !samePricingSnapshot(now, line)) return;
    const item = quoted[i] as QuotedLinePrice & { unit_price: number };
    const patch: Partial<CartItem> = {};
    let shown = false;
    if (hundredths(item.unit_price) !== hundredths(now.price)) {
      patch.price = item.unit_price;
      shown = true;
    }
    if (
      now.bundleOfferId &&
      isAmount(item.original_unit_price) &&
      (typeof now.bundleOriginalUnitPrice !== 'number' ||
        hundredths(item.original_unit_price) !== hundredths(now.bundleOriginalUnitPrice))
    ) {
      patch.bundleOriginalUnitPrice = item.original_unit_price;
      shown = true;
    }
    if (currency && now.currency && now.currency !== currency) {
      patch.currency = currency;
      shown = true;
    }
    let tax = false;
    if (isKnownRate(now.taxRateBp) && isKnownRate(item.tax_rate_bp) && item.tax_rate_bp !== now.taxRateBp) {
      patch.taxRateBp = item.tax_rate_bp;
      tax = true;
    }
    if (now.designId && now.design) {
      const addons = quotedAddonsUnitPrice(item);
      if (addons !== null && hundredths(addons) !== hundredths(now.design.addonsUnitPrice ?? 0)) {
        const design = { ...now.design };
        delete design.addonsUnitPrice;
        patch.design = addons > 0 ? { ...design, addonsUnitPrice: addons } : design;
      }
    }
    if (Object.keys(patch).length === 0) return;
    patches.set(now, patch);
    pricesChanged = pricesChanged || shown;
    taxChanged = taxChanged || tax;
  });
  if (patches.size === 0) return unchanged;
  return {
    items: prev.map((item) => {
      const patch = patches.get(item);
      return patch ? { ...item, ...patch } : item;
    }),
    pricesChanged,
    taxChanged,
  };
}

/** What completing a hand-off line's personalization in the cart sets. */
export interface LineFieldsPatch {
  /** The line's full values after completion (normalized when stored). */
  customFields: Record<string, unknown>;
  display?: CartCustomFieldDisplay[];
  /** Server unit price of the completed line (quote); kept when absent. */
  price?: number;
  currency?: string;
  taxRateBp?: number;
  /** Required fields still missing (normally none: the cart saves complete lines). */
  missingFieldIds?: string[];
}

/**
 * A guest line after the buyer completed its personalization in the cart
 * (QShot hand-off): new values, display and price; the incomplete flag is
 * kept only while required fields are still missing. When the completed
 * line now equals another line (same product, variant, bundle and values),
 * the two merge into one (quantities add up). Returns `prev` itself when no
 * line has `lineId`.
 */
export function patchGuestLineFields(prev: CartItem[], lineId: string, patch: LineFieldsPatch): CartItem[] {
  const idx = prev.findIndex((i) => i.id === lineId);
  if (idx < 0) return prev;
  const old = prev[idx]!;
  const rest: CartItem = { ...old };
  delete rest.personalizationIncomplete;
  delete rest.missingFieldIds;
  const missing = patch.missingFieldIds ?? [];
  const next: CartItem = {
    ...rest,
    customFields: storedGuestFields(patch.customFields),
    ...(patch.display !== undefined ? { customFieldDisplay: patch.display } : {}),
    ...(typeof patch.price === 'number' ? { price: patch.price } : {}),
    ...(patch.currency ? { currency: patch.currency } : {}),
    ...(isKnownRate(patch.taxRateBp) ? { taxRateBp: patch.taxRateBp } : {}),
    ...(missing.length > 0 ? { personalizationIncomplete: true as const, missingFieldIds: missing } : {}),
  };
  const twin = next.personalizationIncomplete
    ? -1
    : prev.findIndex((i, j) => j !== idx && !i.personalizationIncomplete && isSameGuestLine(i, next));
  if (twin < 0) return prev.map((item, j) => (j === idx ? next : item));
  // Merge into the identical line (it keeps its id and place).
  return prev
    .map((item, j) => (j === twin ? { ...item, quantity: item.quantity + next.quantity } : item))
    .filter((_, j) => j !== idx);
}

/** True when the cart holds a line that still lacks required personalization (QShot hand-off). */
export function hasIncompleteLines(items: readonly Pick<CartItem, 'personalizationIncomplete'>[]): boolean {
  return items.some((i) => i.personalizationIncomplete === true);
}

/** Body of `POST /cart/items` for a guest line moved to the server cart on login. */
export function guestLineToServerBody(item: CartItem) {
  const isCustom = Boolean(item.customProductId);
  return {
    product_id: isCustom ? null : item.productId,
    custom_product_id: isCustom ? item.productId : undefined,
    variant_id: item.variantId || null,
    bundle_offer_id: item.bundleOfferId || undefined,
    quantity: item.quantity,
    // Designer lines: the design (and the guest token that claims it) instead
    // of field values; the token travels only in this request body.
    ...(item.designId
      ? { design_id: item.designId, ...(item.designToken ? { design_token: item.designToken } : {}) }
      : { custom_fields: item.customFields }),
  };
}

/** Error code prefixes that make a guest line impossible to move (counted, shown in the cart). */
const MIGRATION_DROP_PREFIXES = ['CUSTOM_FIELD_', 'CUSTOMER_UPLOAD_', 'PERSONALIZATION_', 'DESIGNER_'];

/** The cart's stock refusal: the line would hold more than its stock row has. */
const MIGRATION_STOCK_CODE = 'CART_INSUFFICIENT_STOCK';

function migrationErrorParts(err: unknown): { status: number; code: string } {
  const e = err as { status?: unknown; code?: unknown } | null;
  return {
    status: typeof e?.status === 'number' ? e.status : 0,
    code: typeof e?.code === 'string' ? e.code : '',
  };
}

/** True when moving a guest line was refused for stock (400 `CART_INSUFFICIENT_STOCK`). */
export function isMigrationStockError(err: unknown): boolean {
  const { status, code } = migrationErrorParts(err);
  return status >= 400 && status < 500 && code === MIGRATION_STOCK_CODE;
}

/**
 * True when the server refused a guest line for a reason the buyer must see:
 * its personalization (a 4xx `CUSTOM_FIELD_*`, `CUSTOMER_UPLOAD_*`,
 * `PERSONALIZATION_*` or `DESIGNER_*` error) or its stock
 * (`CART_INSUFFICIENT_STOCK`). The checkout stops on these instead of placing
 * the order without the line. Other failures (network, 5xx, unrelated codes)
 * are not counted.
 */
export function isMigrationDropError(err: unknown): boolean {
  const { status, code } = migrationErrorParts(err);
  if (status < 400 || status >= 500) return false;
  return code === MIGRATION_STOCK_CODE || MIGRATION_DROP_PREFIXES.some((p) => code.startsWith(p));
}

/** Message key of the "lines not moved" notice for the first refusal's reason. */
export function migrationDropMessageKey(err: unknown): 'cart.linesNotMoved' | 'cart.linesNotMovedStock' {
  return isMigrationStockError(err) ? 'cart.linesNotMovedStock' : 'cart.linesNotMoved';
}

/** A guest line the server refused (personalization or stock), with the error. */
export interface DroppedGuestLine {
  item: CartItem;
  /** The coded API error (`code`, `params`, `field_name`…), for the message. */
  error: unknown;
}

/** Outcome of moving the guest cart to the server cart. */
export interface GuestMigrationResult {
  /** Lines the server accepted: these leave the local cart. */
  moved: CartItem[];
  /** Lines refused for their personalization or stock: kept locally and reported. */
  dropped: DroppedGuestLine[];
  /** Lines that failed for another reason (network, 5xx…): kept locally, silent. */
  failed: CartItem[];
}

/**
 * Posts every guest line to the server cart, one by one (the server merges by
 * line key) and sorts the lines into moved / dropped / failed.
 */
export async function migrateGuestLines(
  items: CartItem[],
  post: (body: ReturnType<typeof guestLineToServerBody>) => Promise<unknown>,
): Promise<GuestMigrationResult> {
  const result: GuestMigrationResult = { moved: [], dropped: [], failed: [] };
  for (const item of items) {
    try {
      await post(guestLineToServerBody(item));
      result.moved.push(item);
    } catch (err) {
      // Personalization and stock refusals are reported; other failures stay silent as before.
      if (isMigrationDropError(err)) result.dropped.push({ item, error: err });
      else result.failed.push(item);
    }
  }
  return result;
}

/**
 * The local cart after a migration: every line except the ones that moved
 * (matched by id), so rejected lines and lines added meanwhile stay.
 */
export function remainingGuestLines(current: CartItem[], moved: CartItem[]): CartItem[] {
  if (moved.length === 0) return current;
  const movedIds = new Set(moved.map((i) => i.id));
  return current.filter((i) => !movedIds.has(i.id));
}

/** Where the guest cart lives (localStorage in `useCart`). */
export interface GuestCartStore {
  load: () => CartItem[];
  save: (items: CartItem[]) => void;
}

/**
 * Moves the stored guest cart to the server cart, one run at a time: the
 * login effect and the checkout sync can fire for the same login, and a call
 * made while a run is in flight shares that run, so no line is posted twice.
 * Nothing is cleared up front; after the run only the moved lines leave the
 * store (re-read, so lines added meanwhile stay too).
 */
export function createGuestCartMover(store: GuestCartStore) {
  let inFlight: Promise<GuestMigrationResult> | null = null;
  return (post: (body: ReturnType<typeof guestLineToServerBody>) => Promise<unknown>): Promise<GuestMigrationResult> => {
    if (inFlight) return inFlight;
    const items = store.load();
    if (items.length === 0) return Promise.resolve({ moved: [], dropped: [], failed: [] });
    const run = migrateGuestLines(items, post)
      .then((result) => {
        store.save(remainingGuestLines(store.load(), result.moved));
        return result;
      })
      .finally(() => {
        inFlight = null;
      });
    inFlight = run;
    return run;
  };
}
