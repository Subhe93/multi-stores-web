import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/StoreImage', () => ({ StoreImage: (p: { src: string; sizes?: string }) => <img data-src={p.src} data-sizes={p.sizes} alt="" /> }));

import { authorInitial, BlogAuthorAvatar, BlogAuthorBox, BlogAuthorLinks } from './BlogAuthorBox';
import type { BlogAuthorView } from '@/lib/blog/templateTypes';

// M186 6.4: the author box, its links and the avatar.

const AUTHOR: BlogAuthorView = {
  name: 'Anna Berg',
  href: '/blog/author/anna-berg',
  avatar: { url: '/uploads/a.webp', width: 400, height: 400 },
  jobTitle: 'Redaktör',
  bio: 'Rad ett\nRad två',
  links: [
    { kind: 'website', url: 'https://anna.se' },
    { kind: 'x', url: 'https://x.com/anna' },
    { kind: 'youtube', url: 'https://youtube.com/@anna' },
  ],
  postCount: 4,
};
const LABELS = {
  heading: 'About the author',
  allPosts: 'All posts by Anna Berg',
  profiles: 'Profiles of Anna Berg',
  website: 'Website',
  on: (network: string) => `Anna Berg on ${network}`,
};

describe('BlogAuthorBox', () => {
  it('labelled section: heading id, linked name (rel author), job title, multiline bio, links, all-posts link', () => {
    const { container } = render(<BlogAuthorBox author={AUTHOR} labels={LABELS} />);
    const box = container.querySelector('section[data-blog-author-box]')!;
    expect(box.getAttribute('aria-labelledby')).toBe('blog-author-box-title');
    expect(box.querySelector('h2')?.id).toBe('blog-author-box-title');
    expect(box.querySelector('h2')?.textContent).toBe('About the author');
    const name = box.querySelector('a[rel="author"]')!;
    expect(name.getAttribute('href')).toBe('/blog/author/anna-berg');
    expect(name.textContent).toBe('Anna Berg');
    expect(box.textContent).toContain('Redaktör');
    expect(box.querySelector('.whitespace-pre-line')?.textContent).toBe('Rad ett\nRad två');
    expect(box.querySelector('[data-blog-author-posts]')?.textContent).toBe('All posts by Anna Berg');
    expect(box.querySelector('[data-blog-author-posts] svg')?.getAttribute('class')).toContain('rtl:rotate-180');
    // Logical properties only (RTL): no physical left / right utilities.
    expect(box.outerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-\d/);
    expect(box.querySelector('img')?.getAttribute('data-sizes')).toBe('80px');
  });

  it('nothing without a live author page (typed name)', () => {
    const { container } = render(<BlogAuthorBox author={{ ...AUTHOR, href: null }} labels={LABELS} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('BlogAuthorLinks', () => {
  it('hrefs as stored, new tab with rel me, labels per kind, x uses the twitter icon', () => {
    const { container } = render(<BlogAuthorLinks links={AUTHOR.links} labels={LABELS} />);
    const ul = container.querySelector('ul')!;
    expect(ul.getAttribute('aria-label')).toBe('Profiles of Anna Berg');
    const links = [...ul.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://anna.se', 'https://x.com/anna', 'https://youtube.com/@anna']);
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('me noopener noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
    }
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Website', 'Anna Berg on X', 'Anna Berg on YouTube']);
    expect(links[1]!.getAttribute('data-icon')).toBe('twitter');
  });

  it('no list without links', () => {
    expect(render(<BlogAuthorLinks links={[]} labels={LABELS} />).container.innerHTML).toBe('');
  });
});

describe('BlogAuthorAvatar', () => {
  it('photo (decorative) or the first grapheme as the initial', () => {
    const photo = render(<BlogAuthorAvatar author={AUTHOR} size="lg" />).container;
    expect(photo.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(photo.querySelector('img')?.getAttribute('data-sizes')).toBe('96px');
    const initial = render(<BlogAuthorAvatar author={{ name: 'åsa', avatar: null }} size="sm" />).container;
    expect(initial.textContent).toBe('Å');
    expect(initial.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(authorInitial('  ')).toBe('');
  });
});
