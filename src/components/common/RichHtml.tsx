'use client';

// Editor-saved rich text on the storefront (M176): product descriptions.
//
// The HTML string comes from the pure `renderRichHtml` pass, so the server
// and the first client render print the same markup: /uploads URLs on the
// API origin, lazy images, native <video>, and NO iframe. Each YouTube /
// Vimeo embed is an inert placeholder inside that markup; after hydration
// the consent-aware player is mounted into the placeholders through portals
// (the HTML string is never split, so an embed nested in p / li / td /
// figure keeps its place). Nothing is requested from the provider before a
// click on the two-click facade, unless the visitor allowed external media
// for this store.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Play } from 'lucide-react';
import { API_ORIGIN } from '@/lib/api';
import { subscribeConsent } from '@/lib/consent';
import { embedAllowed, toEmbedUrl } from '@/lib/productVideo';
import { RTE_EMBED_ATTR, renderRichHtml, type RichEmbedSlot } from '@/lib/richHtml';
import { ExternalVideoFacade } from '@/components/product/video/ExternalVideoFacade';

export interface RichHtmlProps {
  /** Stored HTML, sanitized by the API on write. */
  html: string | null | undefined;
  /** Store whose external-media consent gates the embeds. */
  storeSlug: string | null | undefined;
  className?: string;
  style?: CSSProperties;
}

export function RichHtml({ html, storeSlug, className, style }: RichHtmlProps) {
  const rendered = useMemo(() => renderRichHtml(html, { apiOrigin: API_ORIGIN }), [html]);
  // Keyed by the markup: new HTML means new placeholder nodes, so the body
  // (its portals and their play state) starts over.
  return (
    <RichHtmlBody
      key={rendered.html}
      html={rendered.html}
      embeds={rendered.embeds}
      storeSlug={storeSlug ?? ''}
      className={className}
      style={style}
    />
  );
}

interface MountedEmbed {
  host: HTMLElement;
  embed: RichEmbedSlot;
}

function RichHtmlBody({
  html,
  embeds,
  storeSlug,
  className,
  style,
}: {
  html: string;
  embeds: RichEmbedSlot[];
  storeSlug: string;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<MountedEmbed[]>([]);
  // One object for the life of this markup: React sets innerHTML again when
  // the prop object changes identity, which would wipe the mounted players.
  const inner = useMemo(() => ({ __html: html }), [html]);

  // Runs after every commit on purpose (no dependency list): mounts the
  // players once, and again if the placeholder nodes were ever replaced
  // under them. It sets state only when the set of nodes changed, so it
  // settles after one extra render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const root = ref.current;
    if (!root || embeds.length === 0) return;
    if (mounted.length > 0 && mounted.every((m) => root.contains(m.host))) return;
    const found: MountedEmbed[] = [];
    const taken = new Set<number>();
    root.querySelectorAll<HTMLElement>(`[${RTE_EMBED_ATTR}]`).forEach((host) => {
      const index = Number(host.getAttribute(RTE_EMBED_ATTR));
      const embed = Number.isInteger(index) ? embeds[index] : undefined;
      // One player per slot; the data comes from the pass, not from the DOM.
      if (!embed || taken.has(index)) return;
      taken.add(index);
      // Hides the no-script link under the player (globals.css).
      host.setAttribute('data-rte-mounted', '');
      found.push({ host, embed });
    });
    if (found.length === 0 && mounted.length === 0) return;
    // The placeholders exist only after the markup is in the DOM.
    setMounted(found);
  });

  return (
    <>
      <div ref={ref} className={className ? `rte ${className}` : 'rte'} style={style} dangerouslySetInnerHTML={inner} />
      {mounted.map(({ host, embed }) =>
        createPortal(<RichEmbedPlayer embed={embed} storeSlug={storeSlug} host={host} />, host, `rte-embed-${embed.index}`),
      )}
    </>
  );
}

function RichEmbedPlayer({ embed, storeSlug, host }: { embed: RichEmbedSlot; storeSlug: string; host: HTMLElement }) {
  const t = useTranslations();
  // Server snapshot false; this component only ever mounts in the browser.
  const allowed = useSyncExternalStore(subscribeConsent, () => embedAllowed(storeSlug), () => false);
  const [playing, setPlaying] = useState(false);

  const provider = embed.kind === 'vimeo' ? 'Vimeo' : 'YouTube';
  const title = embed.title || provider;
  // After a click: the provider's player with autoplay (the visitor asked
  // for this clip). With the consent and no poster to show: the plain embed,
  // lazily. Otherwise nothing is requested from the provider.
  const src = playing
    ? toEmbedUrl({ kind: embed.kind, id: embed.id, hash: embed.hash })
    : allowed && !embed.poster
      ? embed.embedUrl
      : null;

  // A placeholder inside a link: a click on the player must not follow the
  // outer link (clicks on the player's own links still do).
  const guardOuterLink = (e: MouseEvent<HTMLDivElement>) => {
    if (!host.closest('a')) return;
    const link = (e.target as Element).closest?.('a');
    if (!link || !host.contains(link)) e.preventDefault();
  };

  return (
    <div className="absolute inset-0" onClickCapture={guardOuterLink} data-rte-embed-player="">
      {src ? (
        <iframe
          src={src}
          title={title}
          loading="lazy"
          className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : allowed ? (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={embed.title ? t('product.playVideoNamed', { alt: embed.title }) : t('product.playVideo')}
          className="group/play absolute inset-0 flex items-center justify-center focus-visible:outline-none"
        >
          {/* The Play triangle points right in every direction (not mirrored in RTL). */}
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/55 text-white shadow-lg transition-transform group-hover/play:scale-105 group-focus-visible/play:ring-4 group-focus-visible/play:ring-white/80">
            <Play className="h-7 w-7 translate-x-[2px] fill-current" aria-hidden="true" />
          </span>
        </button>
      ) : (
        <ExternalVideoFacade
          provider={embed.kind}
          watchUrl={embed.watchUrl}
          storeSlug={storeSlug}
          onPlayOnce={() => setPlaying(true)}
        />
      )}
    </div>
  );
}
