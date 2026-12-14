import { describe, expect, it } from 'vitest';
import { buildBlogRss, imageMimeType, rfc822, xmlEscape } from './rss';

describe('rss helpers', () => {
  it('escapes markup and strips characters XML cannot carry', () => {
    expect(xmlEscape(`<a href="x">Tom & 'Jerry'</a>\u0001`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;');
  });
  it('RFC 822 dates', () => {
    expect(rfc822('2026-12-01T10:00:00Z')).toBe('Tue, 01 Dec 2026 10:00:00 GMT');
    expect(rfc822('nope')).toBeNull();
    expect(rfc822(null)).toBeNull();
  });
  it('mime type from the extension, unknown -> null', () => {
    expect(imageMimeType('https://x/a.JPG?w=1')).toBe('image/jpeg');
    expect(imageMimeType('https://x/a.webp')).toBe('image/webp');
    expect(imageMimeType('https://x/a')).toBeNull();
  });
});

describe('buildBlogRss', () => {
  const channel = {
    title: 'Anna & Co blog',
    link: 'https://anna.se/blog',
    self: 'https://anna.se/blog/feed',
    description: '',
    language: 'sv',
    items: [
      {
        title: 'Old <post>',
        link: 'https://anna.se/blog/old',
        published_at: '2026-11-01T10:00:00Z',
        description: 'Text & more',
        categories: ['News', ''],
        image: 'https://cdn.example/a.png',
      },
      { title: 'New', link: 'https://anna.se/blog/new', published_at: '2026-12-01T10:00:00Z', description: '', categories: [], image: 'https://cdn.example/a' },
    ],
  };

  it('valid channel: escaped values, self link, lastBuildDate = newest item', () => {
    const xml = buildBlogRss(channel);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<title>Anna &amp; Co blog</title>');
    expect(xml).toContain('<description>Anna &amp; Co blog</description>');
    expect(xml).toContain('<atom:link href="https://anna.se/blog/feed" rel="self" type="application/rss+xml" />');
    expect(xml).toContain('<lastBuildDate>Tue, 01 Dec 2026 10:00:00 GMT</lastBuildDate>');
    expect(xml).toContain('<title>Old &lt;post&gt;</title>');
    expect(xml).toContain('<guid isPermaLink="true">https://anna.se/blog/old</guid>');
    expect(xml.match(/<category>/g)).toHaveLength(1);
    expect(xml).toContain('<enclosure url="https://cdn.example/a.png" length="0" type="image/png" />');
    expect(xml.match(/<enclosure/g)).toHaveLength(1);
    expect(xml).not.toContain('<description></description>');
  });

  it('M186: dc namespace and an escaped dc:creator after the guid; none when empty', () => {
    const xml = buildBlogRss({
      ...channel,
      items: [
        { ...channel.items[0], creator: ' Anna & <Berg> ' },
        { ...channel.items[1], creator: '' },
      ],
    });
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">');
    expect(xml).toContain('<guid isPermaLink="true">https://anna.se/blog/old</guid>\n      <dc:creator>Anna &amp; &lt;Berg&gt;</dc:creator>');
    expect(xml.match(/<dc:creator>/g)).toHaveLength(1);
  });

  it('empty channel has no lastBuildDate and no items', () => {
    const xml = buildBlogRss({ ...channel, items: [] });
    expect(xml).not.toContain('<item>');
    expect(xml).not.toContain('lastBuildDate');
  });
});
