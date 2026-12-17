'use client';

// `product-shipping` block: the product's shipping zones and their methods
// as a table, with the same markup as ProductDetailClient's "Shipping &
// delivery". One row per method; a zone without methods falls back to its
// legacy single cost / days so old data still renders.

import { useTranslations } from 'next-intl';
import { ChevronDown, Globe, Package, Truck } from 'lucide-react';
import { useOptionalProductPageState } from '@/components/product/state/ProductPageState';
import { shippingRowsForZone } from '@/components/product/shippingRows';
import { useHandlingDays } from '@/hooks/useHandlingDays';
import { formatPrice } from '@/lib/format';
import { countryName } from '@/lib/marketSwitch';
import type { SectionRenderProps } from '../../../../types';
import { blockLabel, ProductBlockPlaceholder, ProductBlockScope } from './b2Shared';

// The rows live next to the built-in layout, which renders the same table.
export { shippingRowsForZone, type ShippingRow } from '@/components/product/shippingRows';

/**
 * The countries of a zone by name (`country_names`): up to three in one line,
 * a longer list opens on request, so every buyer can find their country. The
 * server and the browser may know a country by a slightly different name:
 * the server's text stays.
 */
function ZoneCountryNames({ countries, locale }: { countries: string[]; locale: string }) {
  const names = countries.map((code) => countryName(code, locale));
  const list = (items: string[]) => items.join(locale === 'ar' ? '، ' : ', ');
  if (names.length <= 3) {
    return <p className="mt-0.5 text-xs text-gray-500" suppressHydrationWarning>{list(names)}</p>;
  }
  return (
    <details className="group/countries text-xs text-gray-500">
      <summary className="flex min-h-6 w-fit cursor-pointer list-none flex-wrap items-center gap-x-1 [&::-webkit-details-marker]:hidden">
        <span suppressHydrationWarning>{list(names.slice(0, 3))}</span>
        <span dir="ltr">+{names.length - 3}</span>
        <ChevronDown className="size-3.5 shrink-0 transition-transform group-open/countries:rotate-180" aria-hidden="true" />
      </summary>
      <p className="pb-1 leading-relaxed" suppressHydrationWarning>{list(names.slice(3))}</p>
    </details>
  );
}

export function ProductShippingBlock({ settings, locale, product, builderPreview }: SectionRenderProps) {
  const t = useTranslations();
  const state = useOptionalProductPageState();
  // M178: the store's handling days are added to every row's days.
  const handling = useHandlingDays();
  const zones = state?.product.shipping_profile?.zones ?? [];
  if (!state || zones.length === 0) {
    return (
      <ProductBlockPlaceholder
        builderPreview={builderPreview ?? !product}
        label={blockLabel(locale, 'Shipping info', 'معلومات الشحن')}
        hint={state ? blockLabel(locale, 'This product has no shipping profile.', 'لا يوجد ملف شحن لهذا المنتج.') : undefined}
      />
    );
  }
  const { currency } = state;
  const lang = state.locale;
  const showHeading = settings.show_heading !== false;
  // Country names instead of codes, and no zone names: those are the owner's
  // internal, untranslated labels. Absent = codes and zone names.
  const countryNames = settings.country_names === true;

  return (
    <ProductBlockScope reveal>
      {showHeading && (
        <h2 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
          <Truck className="w-4 h-4" style={{ color: 'var(--store-primary, #2563eb)' }} />
          {t('product.shippingAndDelivery')}
        </h2>
      )}
      <div className="rounded-xl border border-gray-200 overflow-hidden divide-y divide-gray-100">
        {zones.flatMap((zone) => {
          const rows = shippingRowsForZone(zone, lang, handling);
          const countries =
            zone.countries.length > 0
              ? ` · ${zone.countries.slice(0, 3).join(', ')}${zone.countries.length > 3 ? ` +${zone.countries.length - 3}` : ''}`
              : '';
          return rows.map((row) => (
            <div key={row.key} className="px-4 py-3.5 flex items-center justify-between gap-4" data-shipping-row="">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-gray-50 flex items-center justify-center shrink-0">
                  {row.pickup ? <Package className="w-4 h-4 text-gray-400" /> : <Globe className="w-4 h-4 text-gray-400" />}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800">
                    {countryNames && !zone.methods?.length ? t('product.shippingHeading') : row.title}
                    {!countryNames && (rows.length > 1 || row.title !== zone.name) ? (
                      <span className="text-gray-400 font-normal"> · {zone.name}</span>
                    ) : null}
                  </p>
                  {countryNames ? (
                    <>
                      {!row.daysHidden && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          {row.pickup ? t('product.pickup') : t('product.estimatedDays', { min: row.daysMin, max: row.daysMax })}
                        </p>
                      )}
                      {zone.countries.length > 0 && <ZoneCountryNames countries={zone.countries} locale={lang} />}
                    </>
                  ) : row.daysHidden ? (
                    // The method's name already states a delivery time: no
                    // second figure, only the countries (no leading dot).
                    countries ? (
                      <p className="text-xs text-gray-500 mt-0.5">
                        <span className="text-gray-400">{countries.replace(/^ · /, '')}</span>
                      </p>
                    ) : null
                  ) : (
                    <p className="text-xs text-gray-500 mt-0.5">
                      {row.pickup ? t('product.pickup') : t('product.estimatedDays', { min: row.daysMin, max: row.daysMax })}
                      <span className="text-gray-400">{countries}</span>
                    </p>
                  )}
                </div>
              </div>
              <div className="text-end shrink-0">
                <p className="text-sm font-semibold text-gray-800">
                  {row.cost > 0 ? formatPrice(row.cost, currency, lang) : t('product.freeShipping')}
                </p>
                {row.freeOver != null && row.cost > 0 && (
                  <p className="text-xs text-green-600 font-medium mt-0.5 flex items-center gap-1 justify-end">
                    <Package className="w-3 h-3" />
                    {t('product.freeShippingOver', { amount: formatPrice(row.freeOver, currency, lang) })}
                  </p>
                )}
              </div>
            </div>
          ));
        })}
      </div>
    </ProductBlockScope>
  );
}
