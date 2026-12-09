// Section definitions of the store app `catalog_quote` (plans/namez-business/
// PHASE7-DESIGN.md, sections 4 and 5): the header and the product blocks of
// a catalog store.
// Definition file only, safe on the server. The components are server-safe
// wrappers (./CatalogSections.tsx) around one lazy client chunk
// (./lazyCatalog.tsx), so a store that has not placed one of these sections
// never requests that code.
//
// Every definition carries `requiresApp`: the builder offers the section only
// to a store with the app, and each component renders nothing without it.
// The theme registry imports this one map and nothing else of the app.

import type { SectionDefinition } from '@/themes/types';
import { CatalogHeaderSection } from './CatalogHeader';
import { CatalogFactsSection, CatalogGridSection, CatalogTiersSection, CatalogVersionsSection } from './CatalogSections';

const PRODUCT_ONLY: SectionDefinition['schema']['pageTypes'] = ['PRODUCT_TEMPLATE'];
const APP = 'catalog_quote' as const;

export const catalogGridSection: SectionDefinition = {
  schema: {
    id: 'catalog-grid',
    label: { en: 'Size and quantity grid', ar: 'جدول المقاسات والكميات' },
    icon: 'grid-3x3',
    category: 'product',
    description: {
      en: 'Colour tiles and one quantity field per size, with the quantity discount and the estimated total. Adds to the quote request.',
      ar: 'مربعات الألوان وحقل كمية لكل مقاس، مع خصم الكمية والإجمالي التقديري. يضيف إلى طلب عرض السعر.',
    },
    pageTypes: PRODUCT_ONLY,
    translatable: [],
    schema: [
      { key: 'show_price_line', type: 'boolean', label: { en: 'Show the "from" price line', ar: 'إظهار سطر السعر "ابتداءً من"' }, defaultValue: true },
      { key: 'show_article_numbers', type: 'boolean', label: { en: 'Show article numbers (supplier data)', ar: 'إظهار أرقام الأصناف (بيانات المورّد)' }, defaultValue: false },
      { key: 'sticky_summary', type: 'boolean', label: { en: 'Keep the summary in view on phones', ar: 'إبقاء الملخص ظاهراً على الجوال' }, defaultValue: true },
    ],
    requiresApp: APP,
  },
  Component: CatalogGridSection,
  defaultSettings: { show_price_line: true, show_article_numbers: false, sticky_summary: true },
};

export const catalogTiersSection: SectionDefinition = {
  schema: {
    id: 'catalog-tiers',
    label: { en: 'Quantity discount table', ar: 'جدول خصومات الكمية' },
    icon: 'table',
    category: 'product',
    description: {
      en: 'The quantity bands with the unit price in each band. Follows the grid of the same page.',
      ar: 'شرائح الكمية مع سعر القطعة في كل شريحة. يتبع جدول المقاسات في الصفحة نفسها.',
    },
    pageTypes: PRODUCT_ONLY,
    translatable: ['heading', 'note'],
    schema: [
      { key: 'show_heading', type: 'boolean', label: { en: 'Show heading', ar: 'إظهار العنوان' }, defaultValue: true },
      { key: 'heading', type: 'text', label: { en: 'Heading', ar: 'العنوان' } },
      { key: 'note', type: 'text', label: { en: 'Note under the table', ar: 'ملاحظة تحت الجدول' } },
    ],
    requiresApp: APP,
  },
  Component: CatalogTiersSection,
  defaultSettings: { show_heading: true },
};

export const catalogFactsSection: SectionDefinition = {
  schema: {
    id: 'catalog-facts',
    label: { en: 'Product facts', ar: 'بيانات المنتج' },
    icon: 'list',
    category: 'product',
    description: {
      en: 'Article number, brand, material, weight, pack size, standards and care, from the product and from the supplier data.',
      ar: 'رقم الصنف والعلامة والخامة والوزن وعدد القطع في العبوة والمعايير والعناية، من بيانات المنتج والمورّد.',
    },
    pageTypes: PRODUCT_ONLY,
    translatable: ['heading'],
    schema: [
      { key: 'show_heading', type: 'boolean', label: { en: 'Show heading', ar: 'إظهار العنوان' }, defaultValue: true },
      { key: 'heading', type: 'text', label: { en: 'Heading', ar: 'العنوان' } },
    ],
    requiresApp: APP,
  },
  Component: CatalogFactsSection,
  defaultSettings: { show_heading: true },
};

export const catalogVersionsSection: SectionDefinition = {
  schema: {
    id: 'catalog-versions',
    label: { en: 'Other versions', ar: 'نسخ أخرى' },
    icon: 'users',
    category: 'product',
    description: {
      en: 'Links to the same model for other target groups (men, women, kids). Shown only when the supplier data names them.',
      ar: 'روابط إلى الموديل نفسه لفئات أخرى (رجالي، نسائي، أطفال). تظهر فقط عند توفرها في بيانات المورّد.',
    },
    pageTypes: PRODUCT_ONLY,
    translatable: [],
    schema: [{ key: 'show_images', type: 'boolean', label: { en: 'Show product images', ar: 'إظهار صور المنتجات' }, defaultValue: true }],
    requiresApp: APP,
  },
  Component: CatalogVersionsSection,
  defaultSettings: { show_images: true },
};

export const catalogHeaderSection: SectionDefinition = {
  needsStoreContext: true,
  schema: {
    id: 'catalog-header',
    label: { en: 'Catalog header', ar: 'ترويسة الكتالوج' },
    icon: 'menu',
    category: 'header',
    description: {
      en: 'Header of a store that sells by quote request: centred logo, category menu, search (also by article number), and the quote request button with its piece count. It has no cart button.',
      ar: 'ترويسة متجر يبيع عبر طلب عرض سعر: شعار في الوسط وقائمة الفئات وبحث (برقم الصنف أيضاً) وزر طلب عرض السعر مع عدد القطع. لا تحتوي زر سلة.',
    },
    pageTypes: ['HEADER'],
    translatable: ['notice'],
    schema: [
      { key: 'notice', type: 'text', label: { en: 'Notice line above the bar (optional)', ar: 'سطر تنبيه أعلى الشريط (اختياري)' } },
      { key: 'menu_key', type: 'menuPicker', label: { en: 'Category menu', ar: 'قائمة الفئات' } },
      { key: 'show_search', type: 'boolean', label: { en: 'Show search', ar: 'إظهار البحث' }, defaultValue: true },
      { key: 'show_account', type: 'boolean', label: { en: 'Show account link', ar: 'إظهار رابط الحساب' }, defaultValue: false },
      {
        key: 'basket_action',
        type: 'select',
        label: { en: 'Quote request button', ar: 'زر طلب عرض السعر' },
        defaultValue: 'drawer',
        options: [
          { value: 'drawer', label: { en: 'Open the request panel', ar: 'فتح لوحة الطلب' } },
          { value: 'page', label: { en: 'Go to the request page', ar: 'الذهاب إلى صفحة الطلب' } },
        ],
      },
      {
        key: 'sticky_mode',
        type: 'select',
        label: { en: 'Sticky on scroll', ar: 'التثبيت عند التمرير' },
        defaultValue: 'always',
        options: [
          { value: 'always', label: { en: 'Always', ar: 'دائماً' } },
          { value: 'none', label: { en: 'Never', ar: 'أبداً' } },
        ],
      },
      {
        key: 'active_style',
        type: 'select',
        label: { en: 'Active menu item style', ar: 'نمط عنصر القائمة النشط' },
        defaultValue: 'pill',
        options: [
          { value: 'pill', label: { en: 'Filled pill', ar: 'كبسولة مملوءة' } },
          { value: 'text', label: { en: 'Accent text', ar: 'نص بلون التمييز' } },
        ],
      },
      { key: 'logo_url', type: 'image', label: { en: 'Logo override (optional)', ar: 'استبدال الشعار (اختياري)' } },
      { key: 'logo_size', type: 'number', label: { en: 'Logo size (px)', ar: 'حجم الشعار (px)' }, min: 16, max: 96, defaultValue: 40 },
      {
        key: 'logo_fit',
        type: 'select',
        label: { en: 'Logo fit', ar: 'ملاءمة الشعار' },
        defaultValue: 'height',
        options: [
          { value: 'height', label: { en: 'Keep proportions', ar: 'الحفاظ على النِّسب' } },
          { value: 'box', label: { en: 'Inside a square', ar: 'داخل مربع' } },
        ],
      },
      { key: 'bg_color', type: 'color', label: { en: 'Background colour', ar: 'لون الخلفية' } },
      { key: 'text_color', type: 'color', label: { en: 'Text colour', ar: 'لون النص' } },
      { key: 'accent_color', type: 'color', label: { en: 'Accent colour (notice line, count)', ar: 'لون التمييز (سطر التنبيه، العدّاد)' } },
      { key: 'menu_accent_color', type: 'color', label: { en: 'Menu accent colour (optional)', ar: 'لون تمييز القائمة (اختياري)' } },
      { key: 'border_color', type: 'color', label: { en: 'Border colour', ar: 'لون الحدود' } },
    ],
    requiresApp: APP,
  },
  Component: CatalogHeaderSection,
  defaultSettings: { show_search: true, show_account: false, basket_action: 'drawer', sticky_mode: 'always', active_style: 'pill', logo_size: 40, logo_fit: 'height' },
};

/** Every section of the app by section key. */
export const catalogQuoteSections: Record<string, SectionDefinition> = {
  'catalog-header': catalogHeaderSection,
  'catalog-grid': catalogGridSection,
  'catalog-tiers': catalogTiersSection,
  'catalog-facts': catalogFactsSection,
  'catalog-versions': catalogVersionsSection,
};
