'use client';

// Table of contents of a post (M185 5.3): the h2 / h3 of the body (ids from
// addHeadingIds, computed on the server). `inline` = a card with a
// <details> above the text; `sticky` = the same card below xl, a plain
// sticky side column at xl. Links are native anchors (headings carry
// scroll-margin-top); with the store's smooth scrolling on, the creative
// runtime already glides same-page anchors below the sticky header, so no
// scroll script lives here. The active item follows the reading position
// (one passive scroll listener, batched per frame) and carries aria-current.

import { useEffect, useState } from 'react';
import type { BlogTocItem } from '@/lib/blog/templateTypes';
import { cx, ui } from './ui';

function useActiveHeading(ids: readonly string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('\n');
  useEffect(() => {
    if (ids.length === 0) return;
    let frame = 0;
    // The active item is the last heading above the reading line (30% of
    // the viewport), in either scroll direction; at the end of the page the
    // last heading, so a short closing section is reached too.
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.3;
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= doc.scrollHeight - 2) {
        const last = [...ids].reverse().find((id) => document.getElementById(id));
        if (last) {
          setActive(last);
          return;
        }
      }
      let current: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= line) current = id;
        else break;
      }
      setActive(current);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
    // `key` stands for `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return active;
}

function TocList({ items, active }: { items: readonly BlogTocItem[]; active: string | null }) {
  return (
    <ol className="mt-3 flex flex-col">
      {items.map((item) => {
        const current = item.id === active;
        return (
          <li key={item.id} className={item.level === 3 ? 'ps-4' : undefined}>
            <a
              href={`#${item.id}`}
              aria-current={current ? 'true' : undefined}
              className={cx(
                'block border-s-2 py-1 ps-3 text-sm leading-snug motion-safe:transition-colors',
                current ? cx('border-[color:var(--theme-colors-primary,#111827)] font-medium', ui.text) : cx('border-transparent', ui.muted, ui.hoverText),
                ui.focus,
              )}
            >
              {item.text}
            </a>
          </li>
        );
      })}
    </ol>
  );
}

export function BlogToc({ items, label, variant }: { items: readonly BlogTocItem[]; label: string; variant: 'inline' | 'sticky' }) {
  const active = useActiveHeading(items.map((i) => i.id));
  const card = (
    <details open className={cx('border p-5', ui.rlg, ui.border, ui.surface)}>
      <summary className={cx('cursor-pointer text-sm font-semibold', ui.text, ui.focus)}>{label}</summary>
      <TocList items={items} active={active} />
    </details>
  );
  if (variant === 'inline') {
    return (
      <nav aria-label={label} data-blog-toc="inline" className="mb-10">
        {card}
      </nav>
    );
  }
  return (
    <nav aria-label={label} data-blog-toc="sticky" className="mb-10 xl:sticky xl:top-24 xl:mb-0 xl:self-start">
      <div className="xl:hidden">{card}</div>
      {/* Bounded to the viewport: every item stays reachable while sticky. */}
      <div className="hidden xl:block xl:max-h-[calc(100dvh-7rem)] xl:overflow-y-auto xl:overscroll-contain xl:pe-2">
        <p className={cx('text-xs font-semibold uppercase tracking-[0.12em]', ui.muted)}>{label}</p>
        <TocList items={items} active={active} />
      </div>
    </nav>
  );
}
