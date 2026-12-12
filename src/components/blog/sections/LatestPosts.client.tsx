'use client';

// "Latest posts" builder section (store app `blog`, M184; plans/blog/
// BLOG-DESIGN.md 6.7). Renders the server-preloaded list (crawlable HTML);
// without a preload (builder preview) it reads the same public endpoint.
// Renders nothing with the app off, on a focused storefront, without posts
// or on a failed read; the builder preview shows a short placeholder instead.

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight } from 'lucide-react';
import { storefront } from '@/lib/api';
import { latestPostsLimit, latestPostsParams } from '@/lib/preloadSections';
import { useStorePathPrefix } from '@/hooks/useStorePathPrefix';
import { useMarket } from '@/hooks/useMarket';
import { useStoreApp } from '@/hooks/useStoreApps';
import { useFocusedStorefront } from '@/hooks/useFocusedStorefront';
import { BLOG_PATH } from '@/lib/blog/paths';
import type { PublicPostCard, PublicPostList } from '@/lib/blog/types';
import type { SectionRenderProps } from '@/themes/types';
import { colorOr } from '@/themes/elementStyles';
import { headingTag, textTag } from '@/themes/minimal/sections/_shared/headingLevel';
import { Heading } from '@/themes/minimal/sections/_shared/Heading';
import { BlogPostCard, type BlogCardLabels } from '../BlogPostCard';

const ASPECT: Record<string, string> = {
  landscape: 'aspect-[16/9]',
  square: 'aspect-square',
  portrait: 'aspect-[4/5]',
};

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

function isPostList(value: unknown): value is PublicPostList {
  return Boolean(value) && typeof value === 'object' && Array.isArray((value as PublicPostList).items);
}

export function LatestPosts({ settings, content, locale, primaryLocale, storeSlug, preloaded, builderPreview }: SectionRenderProps) {
  const app = useStoreApp('blog');
  const focus = useFocusedStorefront();
  const t = useTranslations('blog');
  const tSection = useTranslations('sections.latestPosts');
  const lp = useStorePathPrefix(locale, primaryLocale);
  const market = useMarket();
  const marketKey = market?.key;
  const marketPreview = market?.preview === true;
  const scopeClass = `blp-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const limit = latestPostsLimit(settings);
  const source = settings.source === 'featured' ? 'featured' : 'latest';
  const requestKey = [storeSlug, locale, limit, source, marketKey ?? '', marketPreview ? '1' : ''].join('|');
  const [loaded, setLoaded] = useState<{ key: string; posts: PublicPostCard[] | null } | null>(() =>
    isPostList(preloaded) ? { key: requestKey, posts: preloaded.items } : null,
  );
  const loadedKeyRef = useRef<string | null>(loaded?.key ?? null);
  const enabled = Boolean(app) && !focus;

  useEffect(() => {
    if (!enabled || loadedKeyRef.current === requestKey) return;
    let cancelled = false;
    const marketRef = marketKey ? (marketPreview ? { key: marketKey, preview: true as const } : { key: marketKey }) : undefined;
    const settle = (posts: PublicPostCard[] | null) => {
      if (cancelled) return;
      loadedKeyRef.current = requestKey;
      setLoaded({ key: requestKey, posts });
    };
    storefront
      .getBlogPosts(storeSlug, latestPostsParams({ locale, settings }), marketRef)
      .then((list) => settle(isPostList(list) ? list.items.slice(0, limit) : null))
      .catch(() => settle(null));
    return () => {
      cancelled = true;
    };
    // `settings` is read only through `limit` / `source`, both in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, requestKey, storeSlug, locale, limit, marketKey, marketPreview]);

  if (!enabled) return null;
  const posts = loaded?.key === requestKey ? loaded.posts : null;
  if (!posts || posts.length === 0) {
    return builderPreview ? <p className="py-8 text-center text-sm text-gray-500">{tSection('empty')}</p> : null;
  }

  const columns = clampInt(settings.columns, 1, 4, 3);
  const columnsTablet = clampInt(settings.columns_tablet, 1, 4, 2);
  const columnsMobile = clampInt(settings.columns_mobile, 1, 2, 1);
  const aspectClass = ASPECT[(settings.aspect as string) || 'landscape'] ?? ASPECT.landscape;
  const heading = ((content.heading as string) || '').trim();
  const subheading = ((content.subheading as string) || '').trim();
  const linkLabel = ((content.link_label as string) || '').trim() || tSection('seeAll');
  const headingLevel = headingTag(settings.heading_level, 'h2');
  const cardHeading = 'h3' as const;
  const labels: BlogCardLabels = {
    readMore: t('readMore'),
    readMoreAbout: (title) => t('readMoreAbout', { title }),
    readingTime: (count) => t('readingTime', { count }),
  };

  return (
    <section className="py-12" data-section="blog-latest-posts">
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          {heading && (
            <Heading
              level={headingLevel}
              style={{
                fontFamily: 'var(--theme-font-heading)',
                fontSize: 'var(--theme-scale-h2)',
                fontWeight: 'var(--theme-weight-heading)',
                lineHeight: 'var(--theme-line-heading)',
                color: colorOr(settings.heading_color, 'var(--theme-colors-text)'),
              }}
            >
              {heading}
            </Heading>
          )}
          {subheading && (
            <Heading level={textTag(settings.subheading_tag, 'p')} look="body" className="mt-1 text-sm" style={{ color: colorOr(settings.subheading_color, 'var(--theme-colors-muted)') }}>
              {subheading}
            </Heading>
          )}
        </div>
        <a
          href={`${lp}${BLOG_PATH}`}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold hover:opacity-70"
          style={{ color: colorOr(settings.link_color, 'var(--theme-colors-link, var(--theme-colors-primary))') }}
        >
          {linkLabel}
          <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
        </a>
      </div>
      <style
        dangerouslySetInnerHTML={{
          __html: `
.${scopeClass} { grid-template-columns: repeat(${columns}, minmax(0, 1fr)); }
@media (max-width: 1023px) { .${scopeClass} { grid-template-columns: repeat(${columnsTablet}, minmax(0, 1fr)); } }
@media (max-width: 767px) { .${scopeClass} { grid-template-columns: repeat(${columnsMobile}, minmax(0, 1fr)); } }
          `.trim(),
        }}
      />
      <div className={`${scopeClass} grid gap-8`}>
        {posts.map((post) => (
          <BlogPostCard
            key={post.id}
            post={post}
            lp={lp}
            locale={locale}
            labels={labels}
            headingLevel={cardHeading}
            showExcerpt={settings.show_excerpt !== false}
            showDate={settings.show_date !== false}
            showImage={settings.show_image !== false}
            aspectClass={aspectClass}
          />
        ))}
      </div>
    </section>
  );
}
