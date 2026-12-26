// An answer of `GET /storefront/:slug/search/suggest` (smart search app),
// shaped like the contract. The product rows carry the full key set of the
// live paged products list (values are made up), so the tests read what the
// panel will really get.

function row(n: number, title: string, slug: string, price: number | string) {
  const id = `00000000-0000-4000-8000-00000000000${n}`;
  return {
    id,
    provider_id: null,
    creator_id: '11111111-0000-4000-8000-000000000001',
    category_id: '22222222-0000-4000-8000-000000000001',
    product_type: 'TRADITIONAL',
    customization_type: null,
    base_price: price,
    sku: null,
    track_inventory: true,
    stock_quantity: 30000,
    max_per_order: null,
    weight: null,
    weight_unit: 'kg',
    variant_option_config: [{ name: 'Färg', style: 'color', values: ['Svart'], colorMap: { Svart: '#000000' } }],
    shipping_profile_id: null,
    tax_class_id: null,
    tax_exempt: false,
    requires_shipping: true,
    status: 'PUBLISHED',
    is_featured: false,
    primary_creator_category_id: '33333333-0000-4000-8000-000000000001',
    created_at: '2026-12-10T09:28:50.115Z',
    updated_at: '2026-12-10T16:29:54.223Z',
    translations: [
      {
        id: `44444444-0000-4000-8000-00000000000${n}`,
        product_id: id,
        locale: 'sv',
        title,
        description: '<p>Lång beskrivning som panelen aldrig visar.</p>',
        slug,
        meta_title: null,
        meta_desc: null,
        short_description: null,
        variant_option_labels: null,
      },
    ],
    images: [
      { id: `55555555-0000-4000-8000-00000000000${n}`, product_id: id, variant_id: null, url: `/uploads/presized/p${n}_w600.webp`, alt_text: null, sort_order: 0, is_featured: true },
    ],
    variants: [{ id: `66666666-0000-4000-8000-00000000000${n}`, product_id: id, sku: null, price_adjustment: '0', stock_quantity: 30000, is_active: true, options: { Färg: 'Svart' }, mpn: null, price, stock: 30000 }],
    category: { id: '22222222-0000-4000-8000-000000000001', parent_id: null, slug: 'apparel', translations: [] },
    brand: 'Stamina',
    promotions: [],
  };
}

export function suggestFixture(over: Record<string, unknown> = {}) {
  return {
    query: 'penna',
    total: 116,
    products: [
      row(1, 'Besky Kulspetspenna', 'besky-bl8093', 6),
      row(2, 'Penna Touch Röd', 'penna-touch', '12.50'),
      row(3, 'Tröja med pennficka', 'troja-pennficka', 199),
    ],
    collections: [
      { title: 'Pennor', path: '/collections/kontor/pennor', count: 97 },
      { title: 'Pennset', path: '/collections/kontor/pennset' },
    ],
    completions: ['kulspetspenna', 'penna touch', 'pennset'],
    search_meta: { mode: 'exact' },
    ...over,
  };
}

/** The same answer inside the API envelope (`{ success, data }`). */
export const suggestEnvelope = (over: Record<string, unknown> = {}) => ({ success: true, data: suggestFixture(over) });
