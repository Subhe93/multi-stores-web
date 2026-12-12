'use client';

// Share links of a post (M184, 6.3, 7.2, 7.7): plain links only, no
// third-party script and no tracking. Built from the canonical URL only (no
// user-controlled host). "Copy link" uses the Clipboard API; the system
// share sheet is offered only where the browser has one (after mount, so
// the server markup is the same everywhere).

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link2, Share2 } from 'lucide-react';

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
  const itemClass = 'inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50';
  return (
    <section aria-labelledby="blog-share-heading" className="mt-10">
      <h2 id="blog-share-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">
        {labels.share}
      </h2>
      <ul className="flex flex-wrap gap-2">
        <li>
          <button type="button" onClick={copy} className={itemClass}>
            <Link2 className="h-4 w-4" aria-hidden="true" />
            {labels.copyLink}
          </button>
        </li>
        {canShare && (
          <li>
            <button type="button" onClick={() => navigator.share({ title, url }).catch(() => undefined)} className={itemClass}>
              <Share2 className="h-4 w-4" aria-hidden="true" />
              {labels.shareNative}
            </button>
          </li>
        )}
        {blogShareLinks({ url, title, image }).map((l) => (
          <li key={l.key}>
            <a href={l.href} target="_blank" rel="noopener noreferrer" className={itemClass} aria-label={labels.shareOn(l.name)}>
              {l.name}
            </a>
          </li>
        ))}
        <li>
          <a href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`} className={itemClass}>
            {labels.shareByEmail}
          </a>
        </li>
      </ul>
      <p role="status" aria-live="polite" className="mt-2 text-sm text-gray-600">
        {copied ? labels.linkCopied : ''}
      </p>
    </section>
  );
}
