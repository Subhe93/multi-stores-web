// Slot of per-product page content (M180) in the product template.
//
// The slot marks WHERE a product's own content sections are rendered. It
// draws nothing itself: the product route replaces it with the content
// sections (lib/productContent.ts) and the section renderer skips the key on
// the live store. Only the builder preview of the template shows it, as a
// labelled placeholder, so the owner can see and move it.
//
// Server component, no settings. Definition and component share this file:
// nothing here needs the client.

import { PRODUCT_CONTENT_SLOT_KEY } from '@multi-stores/core/product-content';
import type { LocalizedString, SectionDefinition, SectionRenderProps } from '../../../types';

// Rendered by the web app inside the builder preview, so the texts follow
// the seven storefront locales (the preview locale is the store's).
const SLOT_LABEL: LocalizedString = {
  en: 'Product page content',
  ar: 'محتوى صفحة المنتج',
  de: 'Inhalt der Produktseite',
  fr: 'Contenu de la page produit',
  sv: 'Produktsidans innehåll',
  tr: 'Ürün sayfası içeriği',
  ku: 'Naveroka rûpela berhemê',
};

const SLOT_HINT: LocalizedString = {
  en: 'The content you build for a single product appears here. Products without their own content show nothing in this place.',
  ar: 'يظهر هنا المحتوى الذي تبنيه لمنتج بعينه. المنتجات التي ليس لها محتوى خاص لا تعرض شيئاً في هذا الموضع.',
  de: 'Hier erscheint der Inhalt, den du für ein einzelnes Produkt erstellst. Produkte ohne eigenen Inhalt zeigen an dieser Stelle nichts.',
  fr: 'Le contenu que vous créez pour un produit précis apparaît ici. Les produits sans contenu propre n’affichent rien à cet endroit.',
  sv: 'Här visas innehållet du bygger för en enskild produkt. Produkter utan eget innehåll visar ingenting på den här platsen.',
  tr: 'Tek bir ürün için oluşturduğunuz içerik burada görünür. Kendi içeriği olmayan ürünler bu alanda hiçbir şey göstermez.',
  ku: 'Naveroka ku tu ji bo berhemekê tenê ava dikî li vir xuya dibe. Berhemên bê naveroka xwe li vê derê tiştekî nîşan nadin.',
};

function ProductContentSlot({ locale, builderPreview }: SectionRenderProps) {
  if (!builderPreview) return null;
  return (
    <div
      data-product-content-slot=""
      style={{
        minHeight: 96,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        margin: '16px auto',
        padding: 16,
        maxWidth: 'var(--theme-container-max, 1200px)',
        border: '2px dashed var(--theme-colors-border)',
        borderRadius: 'var(--theme-radius-md)',
        color: 'var(--theme-colors-muted)',
        fontSize: 14,
        textAlign: 'center',
      }}
    >
      <strong style={{ color: 'var(--theme-colors-text)' }}>{SLOT_LABEL[locale] ?? SLOT_LABEL.en}</strong>
      <span>{SLOT_HINT[locale] ?? SLOT_HINT.en}</span>
    </div>
  );
}

export const productContentSlotSection: SectionDefinition = {
  schema: {
    id: PRODUCT_CONTENT_SLOT_KEY,
    label: SLOT_LABEL,
    icon: 'layout',
    category: 'commerce',
    description: {
      en: 'Marks where a product’s own page content is shown. Keep it below the product area.',
      ar: 'يحدّد موضع ظهور المحتوى الخاص بكل منتج. أبقِه أسفل منطقة المنتج.',
      de: 'Legt fest, wo der eigene Seiteninhalt eines Produkts erscheint. Unterhalb des Produktbereichs platzieren.',
      fr: 'Indique où s’affiche le contenu propre à chaque produit. À placer sous la zone produit.',
      sv: 'Anger var en produkts eget sidinnehåll visas. Placera den nedanför produktområdet.',
      tr: 'Bir ürünün kendi sayfa içeriğinin nerede gösterileceğini belirler. Ürün alanının altında tutun.',
      ku: 'Diyar dike ku naveroka rûpela taybet a berhemekê li ku tê nîşandan. Wê li binê qada berhemê bihêle.',
    },
    pageTypes: ['PRODUCT_TEMPLATE'],
    translatable: [],
    schema: [],
  },
  Component: ProductContentSlot,
  // The placeholder shows in the builder preview only.
  needsBuilderPreview: true,
};
