// Rows of the product page shipping table, shared by the built-in layout
// (ProductDetailClient) and the `product-shipping` block. Pure: no React.

import type { ProductData } from '@/components/product/ProductDetailClient';
import { totalDeliveryDays, type DayRange } from '@/lib/deliveryDays';
import { nameStatesDeliveryTime } from '@/lib/shippingDeliveryTime';

type Zone = NonNullable<ProductData['shipping_profile']>['zones'][number];

export interface ShippingRow {
  key: string;
  title: string;
  pickup: boolean;
  cost: number;
  freeOver: number | null;
  daysMin: number;
  daysMax: number;
  /** M178: the row shows no day figure because the store has handling days
   *  and the method's own name already states a delivery time (a second,
   *  different range next to it would confuse). Always false without handling. */
  daysHidden: boolean;
}

/** The rows of one zone: its methods, else the zone's legacy cost / days.
 *  `handling` (the store's handling days, M178) is added to the days of every
 *  row, so the customer sees one total; null / undefined = the rows' own days.
 *  A pickup row never shows its days, so its values do not matter. */
export function shippingRowsForZone(zone: Zone, locale: string, handling?: DayRange | null): ShippingRow[] {
  const row = (
    base: Omit<ShippingRow, 'daysMin' | 'daysMax' | 'daysHidden'>,
    min: number,
    max: number,
  ): ShippingRow => {
    const transit: DayRange = { min, max };
    const total = totalDeliveryDays(transit, handling) as DayRange;
    // The helper returns `transit` itself unless a valid handling range applied.
    const handlingApplied = total !== transit;
    return {
      ...base,
      daysMin: total.min,
      daysMax: total.max,
      daysHidden: handlingApplied && !base.pickup && nameStatesDeliveryTime(base.title),
    };
  };
  if (zone.methods?.length) {
    return zone.methods.map((m) =>
      row(
        {
          key: m.id,
          title: m.translations?.[locale] || m.name,
          pickup: m.type === 'PICKUP',
          cost: Number(m.base_cost),
          freeOver: m.free_threshold != null ? Number(m.free_threshold) : null,
        },
        m.estimated_days_min,
        m.estimated_days_max,
      ),
    );
  }
  return [
    row(
      {
        key: zone.id,
        title: zone.name,
        pickup: false,
        cost: Number(zone.base_cost),
        freeOver: zone.free_threshold ? Number(zone.free_threshold) : null,
      },
      zone.estimated_days_min,
      zone.estimated_days_max,
    ),
  ];
}
