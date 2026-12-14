import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import fixture from '@/lib/blog/__fixtures__/blogPreviewSample.json';

// M185 3.5: builder preview of a blog template. The dashboard posts the
// owner-read blog sample with a key; the preview builds the context once per
// key, applies the live section rule (one magic section) and shows the
// built-in page under a banner when no magic section is visible.

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/builder-preview/demo',
  useParams: () => ({ storeSlug: 'demo' }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));
// The lazy chunk boundary renders the magic components directly here.
vi.mock('@/components/blog/sections/lazyBlogTemplates', async () => ({
  BlogListingLazy: (await import('@/components/blog/sections/BlogListing.client')).BlogListing,
  BlogArticleLazy: (await import('@/components/blog/sections/BlogArticle.client')).BlogArticle,
}));

import { BuilderPreviewClient } from './BuilderPreviewClient';
import type { BlogTemplateType, SectionInstance } from './types';

const magic = (id: string, sort = 0, key = 'blog-listing'): SectionInstance =>
  ({ id, section_key: key, settings: {}, sort_order: sort, translations: [], parent_id: null }) as SectionInstance;

function post(data: Record<string, unknown>) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'UPDATE_SECTIONS', ...data }, origin: window.location.origin, source: window }));
  });
}

function renderPreview(blogTemplate: BlogTemplateType) {
  return render(
    <BuilderPreviewClient
      storeSlug="demo"
      initial={{ themeKey: 'minimal', customizations: {}, sections: [], locale: 'sv', primaryLocale: 'sv', currency: 'SEK', blogTemplate }}
    />,
  );
}

describe('builder preview of the blog templates', () => {
  it('adopts the posted sample, keeps it when absent and does not rebuild it for the same key', () => {
    const { container } = renderPreview('BLOG_INDEX_TEMPLATE');
    post({ sections: [magic('m1')] });
    expect(container.querySelector('[data-blog-placeholder="listing"]')).not.toBeNull();

    post({ sections: [magic('m1')], blog: fixture.listingIndex, blogKey: 'demo\nBLOG_INDEX_TEMPLATE\nsv\n1' });
    expect(container.querySelector('[data-blog-listing="index"]')).not.toBeNull();
    expect(container.textContent).toContain('Utvald');

    // Absent: kept.
    post({ sections: [magic('m1')] });
    expect(container.textContent).toContain('Utvald');

    // Same key: not rebuilt (the category sample is ignored).
    post({ sections: [magic('m1')], blog: fixture.listingCategory, blogKey: 'demo\nBLOG_INDEX_TEMPLATE\nsv\n1' });
    expect(container.querySelector('[data-blog-listing="index"]')).not.toBeNull();

    // A new key (reload): rebuilt.
    post({ sections: [magic('m1')], blog: fixture.empty, blogKey: 'demo\nBLOG_INDEX_TEMPLATE\nsv\n2' });
    expect(container.querySelector('[data-blog-empty]')).not.toBeNull();
  });

  it('a second magic section is dropped, like on the live route', () => {
    const { container } = renderPreview('BLOG_INDEX_TEMPLATE');
    post({ sections: [magic('m1', 0), magic('m2', 1)], blog: fixture.listingIndex, blogKey: 'k1' });
    expect(container.querySelectorAll('[data-blog-listing]')).toHaveLength(1);
    expect(container.querySelector('[data-section-id="m2"]')).toBeNull();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
  });

  it('no visible magic section: the built-in page under the fallback banner', () => {
    const { container } = renderPreview('BLOG_INDEX_TEMPLATE');
    post({ sections: [{ ...magic('m1'), is_hidden: true }], blog: fixture.listingIndex, blogKey: 'k1' });
    const banner = container.querySelector('[data-blog-preview-fallback]');
    expect(banner?.textContent).toBe('previewFallback:{"section":"listingSectionName"}');
    expect(container.querySelector('[data-blog-listing="index"]')).not.toBeNull();
    expect(container.querySelector('[data-section-id]')).toBeNull();

    // Nothing at all: the same fallback, not the empty-page hint.
    post({ sections: [] });
    expect(container.querySelector('[data-blog-preview-fallback]')).not.toBeNull();
  });

  it('post template: the article with the posted products; placeholder without a sample', () => {
    const { container } = renderPreview('BLOG_POST_TEMPLATE');
    post({ sections: [magic('a1', 0, 'blog-article')] });
    expect(container.querySelector('[data-blog-placeholder="post"]')).not.toBeNull();
    post({ sections: [magic('a1', 0, 'blog-article')], blog: fixture.post, blogKey: 'p1' });
    expect(container.querySelector('h1')?.textContent).toBe('Första');
    expect(container.querySelector('[data-blog-product-embed]')?.textContent).toContain('Mugg');
    expect(container.querySelector('[data-blog-toc]')).not.toBeNull();
    // The builder never runs the creative engine: the article bar shows.
    expect(container.querySelector('[data-blog-progress-slot]')).not.toBeNull();
  });

  it('post template: a new sample key without a post (other locale) shows the placeholder, not the old post', () => {
    const { container } = renderPreview('BLOG_POST_TEMPLATE');
    post({ sections: [magic('a1', 0, 'blog-article')], blog: fixture.post, blogKey: 'p-sv' });
    expect(container.querySelector('h1')?.textContent).toBe('Första');
    post({ sections: [magic('a1', 0, 'blog-article')], locale: 'en', blog: fixture.empty, blogKey: 'p-en' });
    expect(container.querySelector('h1')).toBeNull();
    expect(container.querySelector('[data-blog-placeholder="post"]')).not.toBeNull();
  });

  it('a non-blog page ignores a posted blog sample', () => {
    const { container } = render(
      <BuilderPreviewClient
        storeSlug="demo"
        initial={{ themeKey: 'minimal', customizations: {}, sections: [], locale: 'sv', primaryLocale: 'sv', currency: 'SEK' }}
      />,
    );
    post({ sections: [magic('m1')], blog: fixture.listingIndex, blogKey: 'k1' });
    expect(container.querySelector('[data-blog-listing]')).toBeNull();
  });
});
