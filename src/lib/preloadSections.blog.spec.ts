import { beforeEach, describe, expect, it, vi } from 'vitest';

// M184: latest-posts sections are preloaded only with the blog app on; blog
// product cards are read through the product reference slug.

const getBlogPosts = vi.fn();
const getProduct = vi.fn();
vi.mock('./api', () => ({
  storefront: {
    getProducts: vi.fn(async () => []),
    getProduct: (...a: unknown[]) => getProduct(...a),
    getBlogPosts: (...a: unknown[]) => getBlogPosts(...a),
  },
}));

import { latestPostsLimit, latestPostsParams, preloadBlogProducts, preloadSectionData } from './preloadSections';
import type { SectionInstance } from '@/themes/types';

const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';

function section(id: string, settings: Record<string, unknown>, hidden = false): SectionInstance {
  return { id, section_key: 'blog-latest-posts', settings, sort_order: 0, is_hidden: hidden, translations: [] } as unknown as SectionInstance;
}

beforeEach(() => {
  getBlogPosts.mockReset();
  getProduct.mockReset();
});

describe('latest-posts helpers', () => {
  it('limit clamped 1..12, default 3; featured source asks for the sticky posts', () => {
    expect(latestPostsLimit({})).toBe(3);
    expect(latestPostsLimit({ limit: 40 })).toBe(12);
    expect(latestPostsLimit({ limit: 0 })).toBe(1);
    expect(latestPostsLimit({ limit: 'x' })).toBe(3);
    expect(latestPostsParams({ locale: 'sv', settings: { source: 'featured', limit: 4 } })).toEqual({ locale: 'sv', limit: 4, featured: true });
    expect(latestPostsParams({ locale: 'sv', settings: {} })).toEqual({ locale: 'sv', limit: 3 });
  });
});

describe('preloadSectionData with latest-posts sections', () => {
  const list = { items: [{ slug: 'a' }] };

  it('app on: one read per visible section, keyed by section id; a failed read is left out', async () => {
    getBlogPosts.mockResolvedValueOnce(list).mockRejectedValueOnce(new Error('down'));
    const out = await preloadSectionData('anna', [section('s1', { limit: 2 }), section('s2', {}), section('s3', {}, true)], {
      locale: 'sv',
      apps: { blog: { enabled: true } },
      marketRef: 'se',
    });
    expect(getBlogPosts).toHaveBeenCalledTimes(2);
    expect(getBlogPosts.mock.calls[0]).toEqual(['anna', { locale: 'sv', limit: 2 }, 'se']);
    expect(out.s1).toEqual(list);
    expect('s2' in out).toBe(false);
    expect('s3' in out).toBe(false);
  });

  it('app off: no blog read', async () => {
    await preloadSectionData('anna', [section('s1', {})], { locale: 'sv', apps: {} });
    await preloadSectionData('anna', [section('s1', {})], { locale: 'sv' });
    expect(getBlogPosts).not.toHaveBeenCalled();
  });
});

describe('preloadBlogProducts', () => {
  it('reads each product through its reference slug; unknown or failed ones are left out', async () => {
    getProduct.mockImplementation(async (_s: string, slug: string) => {
      if (slug === 'broken') throw new Error('500');
      return { base_price: 100, translations: [{ locale: 'sv', title: 'Mugg', slug }], images: [{ url: '/i.jpg', sort_order: 0 }] };
    });
    const refSlug = async (id: string) => (id === ID1 ? 'mugg' : id === ID2 ? 'broken' : null);
    const out = await preloadBlogProducts('anna', [ID1, ID2, 'x'], { locale: 'sv', refSlug });
    expect(Object.keys(out)).toEqual([ID1]);
    expect(out[ID1]!.title).toBe('Mugg');
    expect(getProduct).toHaveBeenCalledTimes(2);
  });

  it('M185: each card carries the product id and the tax rate the store card needs', async () => {
    getProduct.mockImplementation(async (_s: string, slug: string) => ({
      id: ID1,
      base_price: 299,
      tax_rate_bp: 2500,
      translations: [{ locale: 'sv', title: 'Mugg', slug }],
    }));
    const out = await preloadBlogProducts('anna', [ID1], { locale: 'sv', refSlug: async () => 'mugg' });
    expect(out[ID1]).toMatchObject({ id: ID1, taxRateBp: 2500, slug: 'mugg', price: 299 });
    getProduct.mockImplementation(async (_s: string, slug: string) => ({ base_price: 1, tax_rate_bp: 'x', translations: [{ locale: 'sv', title: 'T', slug }] }));
    const loose = await preloadBlogProducts('anna', [ID2], { locale: 'sv', refSlug: async () => 't' });
    expect(loose[ID2]).toMatchObject({ id: ID2, taxRateBp: null });
  });

  it('no ids or no resolver: no read', async () => {
    expect(await preloadBlogProducts('anna', [], { locale: 'sv', refSlug: async () => 'x' })).toEqual({});
    expect(await preloadBlogProducts('anna', [ID1], { locale: 'sv' })).toEqual({});
    expect(getProduct).not.toHaveBeenCalled();
  });
});
