import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// M184 6.7: the latest-posts section renders the server preload as plain
// HTML; nothing with the app off or on a focused storefront.

const state = { app: { enabled: true } as unknown, focus: null as unknown };

vi.mock('next-intl', () => ({
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
  useLocale: () => 'sv',
}));
vi.mock('@/hooks/useStoreApps', () => ({ useStoreApp: () => state.app }));
vi.mock('@/hooks/useFocusedStorefront', () => ({ useFocusedStorefront: () => state.focus }));
vi.mock('@/hooks/useStorePathPrefix', () => ({ useStorePathPrefix: () => '/en' }));
vi.mock('@/hooks/useMarket', () => ({ useMarket: () => null }));
vi.mock('@/lib/api', () => ({
  storefront: { getBlogPosts: vi.fn(async () => ({ items: [] })) },
  resolveMediaUrl: (u: string) => u,
}));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));

import { LatestPosts } from './LatestPosts.client';
import type { SectionRenderProps } from '@/themes/types';

const card = (n: number) => ({
  id: `p${n}`,
  locale: 'en',
  slug: `post-${n}`,
  title: `Post ${n}`,
  excerpt: 'Short',
  cover: null,
  published_at: '2026-12-01T10:00:00Z',
  modified_at: '2026-12-01T10:00:00Z',
  reading_minutes: 2,
  is_featured: false,
  category: null,
});

const props = (over: Record<string, unknown> = {}): SectionRenderProps =>
  ({
    settings: { limit: 2 },
    content: { heading: 'From the blog' },
    locale: 'en',
    primaryLocale: 'sv',
    storeSlug: 'anna',
    preloaded: { items: [card(1), card(2)] },
    ...over,
  }) as unknown as SectionRenderProps;

beforeEach(() => {
  state.app = { enabled: true };
  state.focus = null;
});

describe('LatestPosts section', () => {
  it('renders the preloaded posts with prefixed links and the see-all link', () => {
    const html = renderToStaticMarkup(<LatestPosts {...props()} />);
    expect(html).toContain('data-section="blog-latest-posts"');
    expect(html).toContain('From the blog');
    expect(html).toContain('Post 1');
    expect(html).toContain('href="/en/blog/post-2"');
    expect(html).toContain('href="/en/blog"');
    expect(html).toContain('seeAll');
  });

  it('app off or focused storefront: nothing', () => {
    state.app = null;
    expect(renderToStaticMarkup(<LatestPosts {...props()} />)).toBe('');
    state.app = { enabled: true };
    state.focus = { host: 'x' };
    expect(renderToStaticMarkup(<LatestPosts {...props()} />)).toBe('');
  });

  it('no posts: nothing on the storefront, a placeholder in the builder', () => {
    expect(renderToStaticMarkup(<LatestPosts {...props({ preloaded: { items: [] } })} />)).toBe('');
    expect(renderToStaticMarkup(<LatestPosts {...props({ preloaded: { items: [] }, builderPreview: true })} />)).toContain('empty');
  });
});
