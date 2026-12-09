'use client';

// Small shared pieces of the catalog product blocks.

import { useEffect, useState } from 'react';
import type { StoreTaxConfig } from '@/lib/tax';
import type { VatWords } from './catalogProps';

/**
 * Dashed placeholder of a block that has nothing to show: only in the
 * builder preview. On the storefront such a block renders nothing.
 */
export function CatalogPlaceholder({ preview, label }: { preview: boolean; label: string }) {
  if (!preview) return null;
  return (
    <div className="cq-placeholder" data-product-block-placeholder="">
      {label}
    </div>
  );
}

/** "excl. VAT" / "incl. VAT" after the store's tax setting; null without one. */
export function vatNoteOf(tax: StoreTaxConfig | null, vat: VatWords): string | null {
  if (!tax) return null;
  return tax.pricing_mode === 'EXCLUSIVE' ? vat.excl : vat.incl;
}

/** A text that follows `value` at most once per `ms` (for a polite live region). */
export function useSlowText(value: string, ms: number): string {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return shown;
}

/** Text of a content field, else the fallback. */
export function contentText(content: Record<string, unknown>, key: string, fallback: string): string {
  const value = content?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}
