import { describe, expect, it } from 'vitest';
import { buildBlogArchiveLd, buildBlogLd, buildBlogPostingLd, clipHeadline, modifiedNotBefore } from './jsonLd';

const base = {
  canonical: 'https://anna.se/blog/hej',
  headline: 'Hej',
  datePublished: '2026-12-01T10:00:00Z',
  organizationId: 'https://anna.se/#organization',
  storeUrl: 'https://anna.se',
  storeName: 'Anna',
  inLanguage: 'sv',
};

describe('blog JSON-LD', () => {
  it('headline is clipped to 110 characters on a word boundary', () => {
    const long = `${'word '.repeat(40)}end`;
    const out = clipHeadline(long);
    expect(out.length).toBeLessThanOrEqual(110);
    expect(out.endsWith('…')).toBe(true);
    expect(clipHeadline('  short ')).toBe('short');
  });

  it('dateModified never before datePublished', () => {
    expect(modifiedNotBefore('2026-12-01T00:00:00Z', '2026-11-01T00:00:00Z')).toBe('2026-12-01T00:00:00Z');
    expect(modifiedNotBefore('2026-12-01T00:00:00Z', '2026-12-05T00:00:00Z')).toBe('2026-12-05T00:00:00Z');
    expect(modifiedNotBefore('2026-12-01T00:00:00Z', null)).toBe('2026-12-01T00:00:00Z');
    expect(modifiedNotBefore('2026-12-01T00:00:00Z', 'bad')).toBe('2026-12-01T00:00:00Z');
  });

  it('BlogPosting: Organization author when no author name (D16), no Product entity', () => {
    const ld = buildBlogPostingLd({ ...base, keywords: ['a', 'b'], section: 'News' });
    expect(ld['@type']).toBe('BlogPosting');
    expect(ld.author).toEqual({ '@type': 'Organization', '@id': base.organizationId, name: 'Anna', url: base.storeUrl });
    expect(ld.mainEntityOfPage['@id']).toBe(base.canonical);
    expect(ld.keywords).toBe('a, b');
    expect(ld.articleSection).toBe('News');
    expect(JSON.stringify(ld)).not.toContain('"Product"');
    expect('image' in ld).toBe(false);
  });

  it('BlogPosting: Person author when typed', () => {
    const ld = buildBlogPostingLd({ ...base, authorName: ' Anna B ', image: 'https://x/a.jpg' });
    expect(ld.author).toEqual({ '@type': 'Person', name: 'Anna B' });
    expect(ld.image).toEqual(['https://x/a.jpg']);
  });

  it('Blog and CollectionPage', () => {
    const blog = buildBlogLd({ name: 'Blog', url: 'https://anna.se/blog', inLanguage: 'sv', posts: [] });
    expect('blogPost' in blog).toBe(false);
    const withPosts = buildBlogLd({ name: 'Blog', url: 'https://anna.se/blog', inLanguage: 'sv', posts: [{ headline: 'H', url: 'u', datePublished: 'd' }] });
    expect(withPosts.blogPost).toHaveLength(1);
    expect(buildBlogArchiveLd({ name: 'News', url: 'https://anna.se/blog/category/news', inLanguage: 'sv' })['@type']).toBe('CollectionPage');
  });
});
