'use client';

// Reading progress bar of a post (M185 5.3): a 3px bar fixed at the top of
// the viewport, filled by the share of the article read (scaleX 0..1, from
// the reading start, so it mirrors in RTL). One passive scroll / resize
// listener batched with requestAnimationFrame; no CSS transition (it tracks
// the position, so reduced motion needs nothing extra). Hidden while the
// article fits in the viewport. Decorative: aria-hidden.

import { useEffect, useRef, type RefObject } from 'react';

export function BlogProgress({ target }: { target: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = target.current;
      const node = bar.current;
      if (!el || !node) return;
      const rect = el.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const span = rect.height - window.innerHeight;
      if (span <= 0) {
        node.style.visibility = 'hidden';
        return;
      }
      const p = Math.min(1, Math.max(0, (window.scrollY - top) / span));
      node.style.visibility = 'visible';
      node.style.transform = `scaleX(${p})`;
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [target]);
  return (
    <div
      ref={bar}
      aria-hidden="true"
      data-blog-progress=""
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] bg-[color:var(--theme-colors-primary,#111827)] ltr:origin-left rtl:origin-right"
      style={{ transform: 'scaleX(0)' }}
    />
  );
}
