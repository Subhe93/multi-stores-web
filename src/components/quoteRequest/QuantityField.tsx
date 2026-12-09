'use client';

// Quantity input of a request line. The typed text is local, so a field
// can be emptied while editing; the basket changes only for a valid whole
// number, and an invalid entry snaps back to the stored quantity on blur.

import { useState } from 'react';
import { cleanQuantity } from '@/lib/quoteRequest/basketStore';

export function QuantityField({
  value,
  max,
  label,
  onCommit,
  className,
  id,
}: {
  value: number;
  max: number;
  /** Accessible name (the line it belongs to). */
  label: string;
  onCommit: (quantity: number) => void;
  className?: string;
  id?: string;
}) {
  const [text, setText] = useState(String(value));
  // Follow a change made elsewhere (another tab, the drawer, the bar):
  // state adjusted during render, not in an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (cleanQuantity(text) !== value) setText(String(value));
  }

  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={1}
      max={max}
      step={1}
      value={text}
      aria-label={label}
      onChange={(event) => {
        setText(event.target.value);
        const quantity = cleanQuantity(event.target.value);
        if (quantity !== null) onCommit(quantity);
      }}
      onBlur={() => {
        const quantity = cleanQuantity(text);
        setText(String(quantity ?? value));
      }}
      className={className}
    />
  );
}
