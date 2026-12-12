import { describe, expect, it } from 'vitest';
import { previewProbePath, previewTargetFromPath } from './ProductPreview';

// M184: the owner preview (dashboard "Preview" link) works for blog posts as
// it does for products; archive routes are never a preview target.

describe('previewTargetFromPath', () => {
  it.each([
    ['/blog/hej', { kind: 'blog', slug: 'hej' }],
    ['/en/blog/hello/', { kind: 'blog', slug: 'hello' }],
    ['/de-at/blog/hallo', { kind: 'blog', slug: 'hallo' }],
    ['/blog/caf%C3%A9', { kind: 'blog', slug: 'caf%C3%A9' }],
    ['/products/mug', { kind: 'product', slug: 'mug' }],
  ] as const)('%s', (path, target) => {
    expect(previewTargetFromPath(path)).toEqual(target);
  });

  it.each(['/blog', '/blog/feed', '/blog/category', '/blog/tag', '/blog/category/news', '/blog/tag/red', '/om-oss', '/'])('%s -> none', (path) => {
    expect(previewTargetFromPath(path)).toBeNull();
  });

  it('probe paths', () => {
    expect(previewProbePath('anna', { kind: 'blog', slug: 'hej' })).toBe('/storefront/anna/blog/posts/hej');
    expect(previewProbePath('anna', { kind: 'product', slug: 'mug' })).toBe('/storefront/anna/products/mug');
  });
});
