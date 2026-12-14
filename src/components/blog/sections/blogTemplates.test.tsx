import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import fixture from '@/lib/blog/__fixtures__/blogPreviewSample.json';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/blog' }));
vi.mock('next-intl', () => ({
  useLocale: () => 'sv',
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock('@/components/StoreImage', () => ({ StoreImage: () => null }));

import { BlogListing } from './BlogListing.client';
import { BlogArticle } from './BlogArticle.client';
import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from './templateDefaults';
import { blogPreviewContext } from '@/lib/blog/templateContext';
import type { BlogTemplateContext } from '@/lib/blog/templateTypes';

// M185 4.1/4.2/5: the two magic sections render every setting; one h1 per page.

const opts = { locale: 'sv', primaryLocale: 'sv', currency: 'SEK', labels: { home: 'Hem', blogTitle: 'Blogg', allPosts: 'Alla' } };
const listingCtx = (s: unknown) => blogPreviewContext('BLOG_INDEX_TEMPLATE', s, opts) as BlogTemplateContext;
const postCtx = (extra: Partial<Record<string, unknown>> = {}) =>
  ({ ...(blogPreviewContext('BLOG_POST_TEMPLATE', fixture.post, opts) as object), ...extra }) as unknown as BlogTemplateContext;

const listing = (settings: Record<string, unknown> = {}, ctx = listingCtx(fixture.listingIndex)) =>
  render(<BlogListing storeSlug="demo" locale="sv" primaryLocale="sv" content={{}} blog={ctx} settings={{ ...BLOG_LISTING_DEFAULT_SETTINGS, ...settings }} />);
const article = (settings: Record<string, unknown> = {}, ctx = postCtx()) =>
  render(<BlogArticle storeSlug="demo" locale="sv" primaryLocale="sv" content={{}} blog={ctx} settings={{ ...BLOG_ARTICLE_DEFAULT_SETTINGS, ...settings }} />);

describe('blog-listing magic section', () => {
  it('band header sits outside the frame; one h1', () => {
    const { container } = listing();
    const band = container.querySelector('[data-blog-header="band"]');
    expect(band).not.toBeNull();
    expect(band?.closest('[data-blog-frame]')).toBeNull();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
  });

  it('plain and hidden headers (hidden keeps an sr-only h1)', () => {
    expect(listing({ header_style: 'plain' }).container.querySelector('[data-blog-header="plain"]')).not.toBeNull();
    const { container } = listing({ header_style: 'hidden' });
    expect(container.querySelector('[data-blog-header]')).toBeNull();
    const h1s = container.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0].className).toBe('sr-only');
  });

  it('chips mark the current one; hidden when off', () => {
    const { container } = listing();
    expect(container.querySelector('[data-blog-chips] [aria-current="page"]')).not.toBeNull();
    expect(listing({ show_chips: false }).container.querySelector('[data-blog-chips]')).toBeNull();
  });

  it('card styles and the sidebar positions', () => {
    expect(listing({ card_style: 'list' }).container.querySelector('[data-blog-list="list"]')).not.toBeNull();
    expect(listing({ sidebar: 'none' }).container.querySelector('[data-blog-sidebar]')).toBeNull();
    const start = listing({ sidebar: 'start' }).container.querySelector('[data-blog-sidebar]');
    expect(start?.className).toContain('lg:order-first');
  });

  it('xl columns are capped at 3 with a sidebar', () => {
    const { container } = listing({ columns: 4, card_style: 'grid' });
    const grid = container.querySelector('[data-blog-list="grid"]');
    expect(grid?.className).not.toContain('xl:grid-cols-4');
  });

  it('empty state', () => {
    const { container } = listing({}, listingCtx(fixture.empty));
    expect(container.querySelector('[data-blog-empty]')).not.toBeNull();
  });

  it('builder placeholder without a context; nothing on a live page', () => {
    const preview = render(<BlogListing storeSlug="demo" locale="sv" primaryLocale="sv" content={{}} settings={{}} builderPreview />);
    expect(preview.container.querySelector('[data-blog-placeholder="listing"]')).not.toBeNull();
    const live = render(<BlogListing storeSlug="demo" locale="sv" primaryLocale="sv" content={{}} settings={{}} />);
    expect(live.container.innerHTML).toBe('');
  });
});

describe('blog-article magic section', () => {
  it('classic header, one h1, TOC inline, progress bar and the embed price', () => {
    const { container } = article();
    expect(container.querySelector('[data-blog-header="classic"]')).not.toBeNull();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.querySelector('[data-blog-toc="inline"]')).not.toBeNull();
    expect(container.querySelector('[data-blog-progress-slot]')).not.toBeNull();
    // The bar itself is portalled to <body> (viewport-fixed whatever the ancestors).
    expect(document.body.querySelector(':scope > [data-blog-progress]')).not.toBeNull();
    const embed = container.querySelector('[data-blog-product-embed]');
    expect(embed?.textContent).toContain('Mugg');
    expect(embed?.textContent).toMatch(/SEK|kr/);
  });

  it('split and overlay layouts', () => {
    expect(article({ header_layout: 'split' }).container.querySelector('[data-blog-header="split"]')).not.toBeNull();
    expect(article({ header_layout: 'overlay' }).container.querySelector('[data-blog-header="overlay"]')).not.toBeNull();
  });

  it('TOC sticky / off, and needs three headings', () => {
    expect(article({ toc: 'sticky' }).container.querySelector('[data-blog-toc="sticky"]')).not.toBeNull();
    expect(article({ toc: 'off' }).container.querySelector('[data-blog-toc]')).toBeNull();
    const short = postCtx();
    if (short.kind === 'post') short.toc = short.toc.slice(0, 2);
    expect(article({}, short).container.querySelector('[data-blog-toc]')).toBeNull();
  });

  it('progress bar off by setting and when the store runs its own', () => {
    expect(article({ show_progress: false }).container.querySelector('[data-blog-progress-slot]')).toBeNull();
    expect(article({}, postCtx({ storeProgressBar: true })).container.querySelector('[data-blog-progress-slot]')).toBeNull();
  });

  it('toggles hide their parts', () => {
    const { container } = article({ show_tags: false, show_prev_next: false, show_related_products: false, show_related_posts: false, sidebar: 'none' });
    expect(container.querySelector('[data-blog-tags]')).toBeNull();
    expect(container.querySelector('[data-blog-nav]')).toBeNull();
    expect(container.querySelector('[data-blog-related-products]')).toBeNull();
    expect(container.querySelector('[data-blog-related-posts]')).toBeNull();
    expect(container.querySelector('[data-blog-sidebar]')).toBeNull();
  });

  it('prev link renders as a card', () => {
    expect(article().container.querySelector('[data-blog-nav]')).not.toBeNull();
  });

  it('builder placeholder without a post', () => {
    const { container } = render(<BlogArticle storeSlug="demo" locale="sv" primaryLocale="sv" content={{}} settings={{}} builderPreview />);
    expect(container.querySelector('[data-blog-placeholder="post"]')).not.toBeNull();
  });
});

describe('blog.css prose rules', () => {
  const css = readFileSync(join(__dirname, '..', 'blog.css'), 'utf8');
  it('restores list markers and a borderless hr', () => {
    expect(css).toMatch(/\.blog-prose ul\s*\{[^}]*list-style:\s*disc/);
    expect(css).toMatch(/\.blog-prose ol\s*\{[^}]*list-style:\s*decimal/);
    expect(css).toMatch(/\.blog-prose hr\s*\{[^}]*border:\s*0/);
  });
});

describe('legacy store typography (storeTypography.ts, specificity 0,1,2)', () => {
  const css = readFileSync(join(__dirname, '..', 'blog.css'), 'utf8');
  it('blog chrome rolls size and colour back to the utilities; titles and body rules sit above the legacy rules', () => {
    expect(css).toMatch(
      /:is\(\.store-root main, html\) \[data-blog-scope\] :is\(h1, h2, h3, h4, h5, h6, p, li, span, a\):not\(\.blog-prose \*, \.blog-title, \.blog-embed__price\) \{\s*font-size: revert-layer;\s*color: revert-layer;/,
    );
    for (const sel of ['.blog-title {', '.blog-title--post {', '.blog-prose h2 {', '.blog-prose h3 {', '.blog-prose a {', '.blog-embed__price {']) {
      expect(css).toContain(`:is(.store-root main, html) ${sel}`);
    }
  });

  it('both magic sections mark their root as the blog scope', () => {
    expect(listing().container.querySelector('[data-blog-listing][data-blog-scope]')).not.toBeNull();
    expect(article().container.querySelector('[data-blog-article][data-blog-scope]')).not.toBeNull();
  });
});

describe('cards and empty states', () => {
  it('a grid card without a cover keeps a tinted image box; the hero without a cover runs full width', () => {
    const ctx = listingCtx(fixture.listingIndex);
    if (ctx.kind === 'listing') {
      ctx.items = ctx.items.map((p) => ({ ...p, cover: null }));
      ctx.sticky = ctx.sticky.map((p) => ({ ...p, cover: null }));
    }
    const { container } = listing({}, ctx);
    expect(container.querySelector('[data-blog-card="card"] [data-blog-card-placeholder]')).not.toBeNull();
    const hero = container.querySelector('[data-blog-card="hero"]');
    if (hero) expect(hero.className).not.toContain('md:grid-cols-12');
  });

  it('an empty category links back to all posts', () => {
    const ctx = blogPreviewContext('BLOG_CATEGORY_TEMPLATE', fixture.listingCategory, opts) as BlogTemplateContext;
    if (ctx.kind === 'listing') {
      ctx.items = [];
      ctx.sticky = [];
    }
    const { container } = listing({}, ctx);
    expect(container.querySelector('[data-blog-empty-action]')?.getAttribute('href')).toBe('/blog');
  });
});

// ── M186: author header, byline link, author box ──────────────────────────

const authorCtx = () => blogPreviewContext('BLOG_AUTHOR_TEMPLATE', fixture.listingAuthor, opts) as BlogTemplateContext;

describe('M186 author archive header', () => {
  it('avatar photo, one h1 with the name, job title, bio, profile links, post count, breadcrumb', () => {
    const { container } = listing({}, authorCtx());
    expect(container.querySelector('[data-blog-listing="author"]')).not.toBeNull();
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.querySelector('h1')?.textContent).toBe('Anna Berg');
    expect(container.querySelector('[data-blog-author-head] [data-blog-author-avatar="photo"]')).not.toBeNull();
    expect(container.textContent).toContain('Redaktör');
    expect(container.textContent).toContain('Anna skriver om kaffe.');
    const links = [...container.querySelectorAll('[data-blog-author-links] a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://anna.se', 'https://www.instagram.com/annaberg', 'https://x.com/annaberg']);
    expect(links[2]!.getAttribute('data-icon')).toBe('twitter');
    expect(links[0]!.getAttribute('aria-label')).toBe('authorWebsite');
    expect(links[1]!.getAttribute('aria-label')).toBe('authorOn:{"name":"Anna Berg","network":"Instagram"}');
    expect(container.querySelector('[data-blog-author-count]')?.textContent).toBe('authorPostCount:{"count":1}');
    expect(container.querySelector('nav[aria-label="breadcrumb"]')).not.toBeNull();
  });

  it('initial without a photo; bio hidden by show_description; hidden header keeps an sr-only h1 and drops the box', () => {
    const ctx = authorCtx() as Extract<BlogTemplateContext, { kind: 'listing' }>;
    const noPhoto = { ...ctx, author: { ...ctx.author!, avatar: null } } as BlogTemplateContext;
    expect(listing({}, noPhoto).container.querySelector('[data-blog-author-avatar="initial"]')?.textContent).toBe('A');
    expect(listing({ show_description: false }, authorCtx()).container.textContent).not.toContain('Anna skriver om kaffe.');
    const { container } = listing({ header_style: 'hidden' }, authorCtx());
    const h1s = container.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0]!.className).toBe('sr-only');
    expect(container.querySelector('[data-blog-author-head]')).toBeNull();
    expect(container.querySelector('[data-blog-author-links]')).toBeNull();
  });
});

describe('M186 article byline and author box', () => {
  it('byline name links to the author page (rel author) inside the translated sentence; photo avatar', () => {
    const { container } = article();
    const link = container.querySelector('[data-blog-meta] a[rel="author"]');
    expect(link?.getAttribute('href')).toBe('/blog/author/anna-berg');
    expect(link?.textContent).toBe('Anna');
    expect(container.querySelector('[data-blog-meta]')?.textContent).toContain('by:{"name":"Anna"}');
    expect(container.querySelector('[data-blog-meta] [data-blog-author-avatar="photo"]')).not.toBeNull();
  });

  it('author box after share and before previous / next; toggles: box setting, section show_author, blog show_author', () => {
    const { container } = article();
    const box = container.querySelector('[data-blog-author-box]');
    expect(box).not.toBeNull();
    expect(box?.getAttribute('aria-labelledby')).toBe('blog-author-box-title');
    expect(box?.querySelector('h2#blog-author-box-title')?.textContent).toBe('aboutAuthor');
    expect(box?.querySelector('a[rel="author"]')?.getAttribute('href')).toBe('/blog/author/anna-berg');
    expect(box?.textContent).toContain('Redaktör');
    expect(box?.querySelector('[data-blog-author-posts]')?.textContent).toBe('authorPostsLink:{"name":"Anna"}');
    const nav = container.querySelector('nav[aria-label="postNavigation"]');
    if (nav) expect(box!.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(article({ show_author_box: false }).container.querySelector('[data-blog-author-box]')).toBeNull();
    expect(article({ show_author: false }).container.querySelector('[data-blog-author-box]')).toBeNull();
    const ctx = postCtx() as Extract<BlogTemplateContext, { kind: 'post' }>;
    const blogOff = { ...ctx, blog: { ...ctx.blog, show_author: false } } as BlogTemplateContext;
    expect(article({}, blogOff).container.querySelector('[data-blog-author-box]')).toBeNull();
  });

  it('typed legacy name: plain byline with the initial, no box', () => {
    const ctx = postCtx() as Extract<BlogTemplateContext, { kind: 'post' }>;
    const typed = { ...ctx, byline: 'Sara', author: { name: 'Sara', href: null, avatar: null, jobTitle: null, bio: null, links: [], postCount: 0 } } as BlogTemplateContext;
    const { container } = article({}, typed);
    expect(container.querySelector('[data-blog-meta] a[rel="author"]')).toBeNull();
    expect(container.querySelector('[data-blog-author-avatar="initial"]')?.textContent).toBe('S');
    expect(container.querySelector('[data-blog-author-box]')).toBeNull();
  });
});
