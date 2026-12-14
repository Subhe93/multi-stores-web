'use client';

// Table of contents of a post (M185 5.3): the h2 / h3 of the body (ids from
// addHeadingIds, computed on the server). `inline` = a card with a
// <details> above the text; `sticky` = the same card below xl, a plain
// sticky side column at xl. Links are native anchors (headings carry
// scroll-margin-top); with the store's smooth scrolling on, the creative
// runtime already glides same-page anchors below the sticky header, so no
// scroll script lives here. The active item follows the reading position
// (IntersectionObserver) and carries aria-current.

import { useEffect, useState } from 'react';
import type { BlogTocItem } from '@/lib/blog/templateTypes';
import { cx, ui } from './ui';

function useActiveHeading(ids: readonly string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('\n');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || ids.length === 0) return;
    const visible = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting);
        const first = ids.find((id) => visible.get(id));
        if (first) setActive(first);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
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
      <div className="hidden xl:block">
        <p className={cx('text-xs font-semibold uppercase tracking-[0.12em]', ui.muted)}>{label}</p>
        <TocList items={items} active={active} />
      </div>
    </nav>
  );
}
