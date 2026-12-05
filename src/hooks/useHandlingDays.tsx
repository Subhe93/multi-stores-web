'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { DayRange } from '@/lib/deliveryDays';

// ── Store handling days context (M178) ───────────────────────────────────────
// `storefront.getStore(...).handling_days` (normalized) made available to the
// client components that show a delivery-day figure (product shipping table,
// checkout). Provided by StoreProviders; null outside a provider tree or when
// the store set no handling time, i.e. the figures stay the method's own days.

const HandlingDaysContext = createContext<DayRange | null>(null);

export function HandlingDaysProvider({ value, children }: { value?: DayRange | null; children: ReactNode }) {
  return <HandlingDaysContext.Provider value={value ?? null}>{children}</HandlingDaysContext.Provider>;
}

/** The store's handling days, or null (unset store, or outside a StoreProviders tree). */
export function useHandlingDays(): DayRange | null {
  return useContext(HandlingDaysContext);
}
