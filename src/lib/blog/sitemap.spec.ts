import { describe, expect, it } from 'vitest';
import { blogSitemapEntries, fitBlogEntries, SITEMAP_URL_LIMIT } from './sitemap';
import { blogPostAlternates } from './paths';

const store = { custom_domain: 'anna.se', language_config: { primary_locale: 'sv', secondary_locales: ['en'] } };
const roots = [{ locale: 'sv' }, { locale: 'en' }];

describe('blogSitemapEntries', () => {
  const data = {
    index_locales: ['sv'],
    index_lastmod: '2026-12-01T10:00:00Z',
    posts: [{ slugs: { sv: 'hej', en: 'hello' }, lastmod: '2026-12-02T10:00:00Z' }],
    categories: [{ slugs: { sv: 'nyheter' }, lastmod: null }],
    tags: [{ slugs: { en: 'red & blue' }, lastmod: 'bad' }],
  };

  it('one url per locale the entry exists in, with its own slug', () => {
    const g = blogSitemapEntries({ storeSlug: 'anna', store, roots, data: data as never });
    expect(g.index).toHaveLength(1);
    expect(g.index[0]).toContain('<loc>https://anna.se/blog</loc>');
    expect(g.posts).toHaveLength(2);
    expect(g.posts[0]).toContain('<loc>https://anna.se/blog/hej</loc>');
    expect(g.posts[1]).toContain('<loc>https://anna.se/en/blog/hello</loc>');
    expect(g.posts[0]).toContain('<lastmod>2026-12-02T10:00:00.000Z</lastmod>');
    expect(g.categories).toHaveLength(1);
    expect(g.categories[0]).not.toContain('<lastmod>');
    expect(g.tags[0]).toContain('/en/blog/tag/red%20%26%20blue');
    expect(g.tags[0]).not.toContain('<lastmod>');
  });

  it('sitemap alternates equal the page alternates', () => {
    const g = blogSitemapEntries({ storeSlug: 'anna', store, roots, data: data as never });
    const page = blogPostAlternates({ storeSlug: 'anna', store, translations: [{ locale: 'sv', slug: 'hej' }, { locale: 'en', slug: 'hello' }], locale: 'sv' });
    for (const [code, href] of Object.entries(page.languages)) {
      expect(g.posts[0]).toContain(`hreflang="${code}" href="${href.replace(/&/g, '&amp;')}"`);
    }
    expect(g.posts[0].match(/xhtml:link/g)).toHaveLength(Object.keys(page.languages).length);
  });

  it('locales outside the roots are not listed', () => {
    const g = blogSitemapEntries({ storeSlug: 'anna', store, roots: [{ locale: 'sv' }], data: { ...data, posts: [{ slugs: { en: 'hello' }, lastmod: null }] } as never });
    expect(g.posts).toEqual([]);
  });

  it('empty data', () => {
    const g = blogSitemapEntries({ storeSlug: 'anna', store, roots, data: { index_locales: [], index_lastmod: null, posts: [], categories: [], tags: [] } as never });
    expect(g).toEqual({ index: [], posts: [], categories: [], tags: [] });
  });
});

describe('fitBlogEntries', () => {
  it('drops tags first, then categories', () => {
    const groups = { index: ['i'], posts: ['p1', 'p2'], categories: ['c1'], tags: ['t1', 't2'] };
    expect(fitBlogEntries(groups, SITEMAP_URL_LIMIT - 4)).toEqual({ entries: ['i', 'p1', 'p2', 'c1'], dropped: 2 });
    expect(fitBlogEntries(groups, 0)).toEqual({ entries: ['i', 'p1', 'p2', 'c1', 't1', 't2'], dropped: 0 });
    expect(fitBlogEntries(groups, SITEMAP_URL_LIMIT + 5).entries).toEqual([]);
  });
});
