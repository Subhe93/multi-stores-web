import { describe, expect, it } from 'vitest';
import { localizeBodyHref, localizeBodyLinks } from './localizeBodyLinks';

// M184 D13 / 6.3: root-relative body links follow the request prefix.

describe('localizeBodyLinks', () => {
  it('prefixes root-relative links on /ar and on an M156 /de-at path', () => {
    const html = '<p><a href="/blog/x">x</a> <a href="/products/mug?v=1#top">m</a></p>';
    expect(localizeBodyLinks(html, '/ar')).toBe('<p><a href="/ar/blog/x">x</a> <a href="/ar/products/mug?v=1#top">m</a></p>');
    expect(localizeBodyLinks(html, '/de-at')).toContain('href="/de-at/blog/x"');
  });

  it('leaves the primary locale (no prefix) untouched', () => {
    const html = '<a href="/blog/x">x</a>';
    expect(localizeBodyLinks(html, '')).toBe(html);
  });

  it('never touches absolute, protocol-relative, mailto, anchors, uploads or api links', () => {
    for (const href of ['https://x.example/a', '//cdn.example/a', 'mailto:a@b.c', '#top', '?q=1', '/uploads/a.jpg', '/api/x']) {
      const html = `<a href="${href}">x</a>`;
      expect(localizeBodyLinks(html, '/ar'), href).toBe(html);
    }
  });

  it('does not prefix twice (already resolved product links)', () => {
    expect(localizeBodyLinks('<a href="/ar/products/mug">m</a>', '/ar')).toBe('<a href="/ar/products/mug">m</a>');
    expect(localizeBodyHref('/de-at', '/de-at')).toBe('/de-at');
    // A page slug that merely starts like the prefix is still prefixed.
    expect(localizeBodyHref('/arabic-food', '/ar')).toBe('/ar/arabic-food');
  });

  it('root links become the bare prefix', () => {
    expect(localizeBodyHref('/', '/ar')).toBe('/ar');
    expect(localizeBodyHref('/?utm=1', '/ar')).toBe('/ar?utm=1');
  });

  it('single-quoted attributes and src attributes', () => {
    expect(localizeBodyLinks("<a href='/blog/x'>x</a>", '/sv')).toBe("<a href='/sv/blog/x'>x</a>");
    expect(localizeBodyLinks('<img src="/blog/x.png">', '/sv')).toBe('<img src="/blog/x.png">');
  });
});
