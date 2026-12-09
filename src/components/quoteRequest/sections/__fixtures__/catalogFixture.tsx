// Shared fixture of the catalog block tests: a synthetic model of 20 colours
// x 8 sizes (160 variants) and the page state the blocks read. Not a test
// file itself, never imported by product code.

import type { ReactNode } from 'react';
import { StoreAppsProvider } from '@/hooks/useStoreApps';
import { StoreTaxProvider } from '@/hooks/useStoreTax';
import type { StorefrontApps } from '@/lib/storeApps';
import type { StoreTaxConfig } from '@/lib/tax';

export const STORE_ID = '7a1d3c4e-0000-4000-8000-00000000aaaa';
export const PRODUCT_ID = '3f0c1c1e-0b7e-4a57-9a53-0000000000aa';
export const OTHER_PRODUCT_ID = '3f0c1c1e-0b7e-4a57-9a53-0000000000bb';
export const COLOURS = ['Svart', 'Vit', 'Röd', 'Marin', 'Grå', 'Grön', 'Gul', 'Orange', 'Rosa', 'Lila', 'Brun', 'Beige', 'Turkos', 'Vinröd', 'Oliv', 'Kungsblå', 'Himmelsblå', 'Lime', 'Korall', 'Sand'];
export const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];

/** Variant id of a colour / size pair (a UUID, as the basket requires). */
export function vid(colour: string, size: string): string {
  const n = COLOURS.indexOf(colour) * SIZES.length + SIZES.indexOf(size) + 1;
  return `3f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;
}
export const otherVariant = (n: number) => `9f0c1c1e-0b7e-4a57-9a53-${String(n).padStart(12, '0')}`;

export interface FixtureVariant {
  id: string;
  sku?: string;
  price: number;
  stock: number;
  options: Record<string, string>;
  is_active?: boolean;
}

export function bigVariants(): FixtureVariant[] {
  return COLOURS.flatMap((colour) =>
    SIZES.map((size) => ({
      id: vid(colour, size),
      sku: `CA6502-${colour}-${size}`,
      price: size === '3XL' || size === '4XL' ? 79 : 70,
      stock: 1250,
      options: { Färg: colour, Storlek: size },
      is_active: true,
    })),
  );
}

export const OPTION_CONFIG = [
  { name: 'Färg', style: 'color', values: COLOURS, colorMap: { Svart: '#000000', Vit: '#ffffff', Röd: '#cc0000' } },
  { name: 'Storlek', style: 'pill', values: SIZES },
];

export interface FixtureState {
  product: Record<string, unknown> & { id: string };
  variants: FixtureVariant[];
  optionLabels: null;
  optionSelections: Record<string, string>;
  setOptionSelections: (next: Record<string, string>) => void;
  currency: string;
  isDraftPreview: boolean;
}

export function makeState(over: Partial<FixtureState> & { productOver?: Record<string, unknown> } = {}): FixtureState {
  const { productOver, ...rest } = over;
  const variants = rest.variants ?? bigVariants();
  return {
    product: { id: PRODUCT_ID, track_inventory: true, variant_option_config: OPTION_CONFIG, attributes: [], translations: [], ...productOver },
    variants,
    optionLabels: null,
    optionSelections: {},
    setOptionSelections: () => undefined,
    currency: 'SEK',
    isDraftPreview: false,
    ...rest,
  };
}

export const APPS_ON: StorefrontApps = { catalog_quote: { enabled: true, settings: { mode: 'catalog', price_visibility: 'public' } } };
export const appsWith = (settings: Record<string, unknown>, extra: StorefrontApps = {}): StorefrontApps => ({
  catalog_quote: { enabled: true, settings: { mode: 'catalog', price_visibility: 'public', ...settings } },
  ...extra,
});
export const TAX_EXCLUSIVE: StoreTaxConfig = { pricing_mode: 'EXCLUSIVE', display_prices_incl_tax: false, country: 'SE', registrant: 'STORE' };

export function Providers({ apps, tax = TAX_EXCLUSIVE, children }: { apps?: StorefrontApps | null; tax?: StoreTaxConfig | null; children: ReactNode }) {
  return (
    <StoreTaxProvider value={tax}>
      <StoreAppsProvider value={apps}>{children}</StoreAppsProvider>
    </StoreTaxProvider>
  );
}

/** Props every block gets from its server wrapper. */
export const baseProps = {
  settings: {} as Record<string, unknown>,
  content: {} as Record<string, unknown>,
  locale: 'sv',
  primaryLocale: 'sv',
  storeSlug: 'demo',
  hasProduct: true,
  builderPreview: false,
};

/** Intl puts no-break spaces into amounts: compare on plain spaces. */
export const plain = (text: string | null | undefined) => (text ?? '').replace(/[  ]/g, ' ');
