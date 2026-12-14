'use client';

// Share links of a post (M184, 6.3, 7.2, 7.7; round icon buttons M185
// 5.3): plain links only, no
// third-party script and no tracking. Built from the canonical URL only (no
// user-controlled host). "Copy link" uses the Clipboard API; the system
// share sheet is offered only where the browser has one (after mount, so
// the server markup is the same everywhere).

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Link2, Share2 } from 'lucide-react';
import { SocialIconSvg, type SocialPlatform } from '@/themes/minimal/sections/_shared/socialIcons';
import { cx, ui } from './ui';

/** Share targets of a post: network name -> URL. */
export function blogShareLinks(input: { url: string; title: string; image?: string | null }): { key: string; name: string; href: string }[] {
  const u = encodeURIComponent(input.url);
  const t = encodeURIComponent(input.title);
  return [
    { key: 'whatsapp', name: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${input.title} ${input.url}`)}` },
    { key: 'facebook', name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { key: 'x', name: 'X', href: `https://x.com/intent/tweet?url=${u}&text=${t}` },
    {
      key: 'pinterest',
      name: 'Pinterest',
      href: `https://pinterest.com/pin/create/button/?url=${u}&description=${t}${input.image ? `&media=${encodeURIComponent(input.image)}` : ''}`,
    },
    { key: 'linkedin', name: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
  ];
}

const PLATFORM: Record<string, SocialPlatform> = {
  whatsapp: 'whatsapp',
  facebook: 'facebook',
  x: 'twitter',
  pinterest: 'pinterest',
  linkedin: 'linkedin',
};

const ITEM = cx(
  'inline-flex h-10 w-10 items-center justify-center border motion-safe:transition-colors',
  ui.rfull,
  ui.border,
  ui.text,
  ui.hoverSurface,
  ui.focus,
);

export function BlogShare({ url, title, image }: { url: string; title: string; image?: string | null }) {
  const t = useTranslations('blog');
  const labels = {
    share: t('share'),
    copyLink: t('copyLink'),
    linkCopied: t('linkCopied'),
    shareOn: (network: string) => t('shareOn', { network }),
    shareByEmail: t('shareByEmail'),
    shareNative: t('shareNative'),
  };
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    // Feature detection after mount: the server never offers the button.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard unavailable: nothing to do */
    }
  };
  return (
    <section aria-labelledby="blog-share-heading" className="mt-10" data-blog-share="">
      <h2 id="blog-share-heading" className={cx('mb-3 text-xs font-semibold uppercase tracking-[0.12em]', ui.muted)}>
        {labels.share}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {blogShareLinks({ url, title, image }).map((l) => (
          <li key={l.key}>
            <a href={l.href} target="_blank" rel="noopener noreferrer" className={ITEM} aria-label={labels.shareOn(l.name)} title={l.name}>
              <SocialIconSvg platform={PLATFORM[l.key] ?? 'website'} width={16} height={16} />
            </a>
          </li>
        ))}
        <li>
          <a
            href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`}
            className={ITEM}
            aria-label={labels.shareByEmail}
            title={labels.shareByEmail}
          >
            <SocialIconSvg platform="email" width={16} height={16} />
          </a>
        </li>
        <li>
          <button type="button" onClick={copy} className={ITEM} aria-label={labels.copyLink} title={labels.copyLink}>
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
          </button>
        </li>
        {canShare && (
          <li>
            <button
              type="button"
              onClick={() => navigator.share({ title, url }).catch(() => undefined)}
              className={ITEM}
              aria-label={labels.shareNative}
              title={labels.shareNative}
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
      <p role="status" aria-live="polite" className={cx('mt-2 text-sm', ui.muted)}>
        {copied ? labels.linkCopied : ''}
      </p>
    </section>
  );
}
