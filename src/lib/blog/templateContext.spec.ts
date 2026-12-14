import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/blogPreviewSample.json';
import {
  addHeadingIds,
  blogListingContext,
  blogMagicProps,
  blogPostContext,
  blogPreviewContext,
  blogTemplateSections,
  headingSlug,
  isBlogTemplateType,
  BLOG_LISTING_SECTION_KEY,
} from './templateContext';
import { buildListingPager } from '../listingPageParam';
import type { BlogBodySegment } from './body';
import type { BlogListingContext, BlogPostContext } from './templateTypes';
import type { PublicPost, PublicPostList } from './types';
import type { SectionInstance } from '@/themes/types';

// M185 3.3: the pure builders shared by the blog routes and the builder
// preview (heading ids + TOC, the template section rule, the contexts, the
// preview sample mapping, the magic props).

const LABELS = { home: 'Hem', blogTitle: 'Blogg', allPosts: 'Alla inlägg' };
const html = (h: string): BlogBodySegment => ({ kind: 'html', html: h });

describe('addHeadingIds', () => {
  it('h2 / h3 get slug ids; the TOC lists them in order with their level', () => {
    const { segments, toc } = addHeadingIds([html('<h2>Hello World</h2><p>x</p><h3 class="a">Sub &amp; more</h3><h4>no</h4>')]);
    expect((segments[0] as { html: string }).html).toBe('<h2 id="h-hello-world">Hello World</h2><p>x</p><h3 id="h-sub-more" class="a">Sub &amp; more</h3><h4>no</h4>');
    expect(toc).toEqual([
      { id: 'h-hello-world', text: 'Hello World', level: 2 },
      { id: 'h-sub-more', text: 'Sub & more', level: 3 },
    ]);
  });

  it('duplicates get -2, -3 across the whole body; an existing id is kept and never reused', () => {
    const { segments, toc } = addHeadingIds([
      html('<h2>Tips</h2><h2 id="h-tips-2">Own</h2>'),
      { kind: 'product', id: 'x', label: 'P', raw: '' },
      html('<h3>Tips</h3><h2>Tips</h2>'),
    ]);
    expect(toc.map((t) => t.id)).toEqual(['h-tips', 'h-tips-2', 'h-tips-3', 'h-tips-4']);
    expect((segments[0] as { html: string }).html).toContain('<h2 id="h-tips-2">Own</h2>');
    expect(segments[1]!.kind).toBe('product');
  });

  it('Arabic and inner markup: letters kept, tags stripped, whitespace collapsed; empty text -> section', () => {
    const { toc } = addHeadingIds([html('<h2>  تحضير <strong>القهوة</strong>\n</h2><h3><img src="x"></h3>')]);
    expect(toc).toEqual([{ id: 'h-تحضير-القهوة', text: 'تحضير القهوة', level: 2 }]);
    expect(headingSlug('')).toBe('section');
    expect(headingSlug('a'.repeat(80))).toHaveLength(60);
  });

  it('a repeated owner id: the first heading keeps it, the next gets a generated id (unique TOC ids)', () => {
    const { segments, toc } = addHeadingIds([html('<h2 id="faq">Fr\u00e5gor</h2><h2 id="faq" class="b">Mer</h2>')]);
    expect((segments[0] as { html: string }).html).toBe('<h2 id="faq">Fr\u00e5gor</h2><h2 id="h-mer" class="b">Mer</h2>');
    expect(toc.map((t) => t.id)).toEqual(['faq', 'h-mer']);
  });

  it('deterministic', () => {
    const input = [html('<h2>A</h2><h2>A</h2>')];
    expect(addHeadingIds(input)).toEqual(addHeadingIds(input));
  });
});

const sec = (id: string, key: string, extra: Partial<SectionInstance> = {}): SectionInstance =>
  ({ id, section_key: key, settings: {}, sort_order: 0, translations: [], ...extra }) as SectionInstance;

describe('blogTemplateSections', () => {
  it('null without sections or without a visible magic section (hidden, or inside a hidden container)', () => {
    expect(blogTemplateSections(undefined, BLOG_LISTING_SECTION_KEY)).toBeNull();
    expect(blogTemplateSections([], BLOG_LISTING_SECTION_KEY)).toBeNull();
    expect(blogTemplateSections([sec('a', 'hero-banner')], BLOG_LISTING_SECTION_KEY)).toBeNull();
    expect(blogTemplateSections([sec('m', 'blog-listing', { is_hidden: true })], BLOG_LISTING_SECTION_KEY)).toBeNull();
    expect(
      blogTemplateSections([sec('c', 'layout-row', { is_hidden: true }), sec('m', 'blog-listing', { parent_id: 'c' })], BLOG_LISTING_SECTION_KEY),
    ).toBeNull();
  });

  it('a second visible magic section is dropped; a hidden one stays (the renderer skips it)', () => {
    const out = blogTemplateSections(
      [sec('m1', 'blog-listing', { sort_order: 1 }), sec('m2', 'blog-listing', { sort_order: 2 }), sec('m3', 'blog-listing', { sort_order: 3, is_hidden: true })],
      BLOG_LISTING_SECTION_KEY,
    )!;
    expect(out.map((s) => s.id)).toEqual(['m1', 'm3']);
  });

  it('other sections: heading_level h2 when none is stored (also inside a container), h1 demoted, magic untouched', () => {
    const out = blogTemplateSections(
      [
        sec('h', 'hero-banner', { settings: { title_size: 'xl' } }),
        sec('r', 'layout-row'),
        sec('c', 'hero-split', { parent_id: 'r', settings: { heading_level: 'h1' } }),
        sec('t', 'rich-text', { settings: { heading_level: 'h3' }, translations: [{ locale: 'sv', content: { html: '<h1>Big</h1>' } }] as never }),
        sec('m', 'blog-listing', { settings: { card_style: 'list' } }),
      ],
      BLOG_LISTING_SECTION_KEY,
    )!;
    const by = (id: string) => out.find((s) => s.id === id)!;
    expect(by('h').settings).toEqual({ title_size: 'xl', heading_level: 'h2' });
    expect(by('c').settings.heading_level).toBe('h2');
    expect(by('t').settings.heading_level).toBe('h3');
    expect(JSON.stringify(by('t').translations)).toContain('<h2>Big</h2>');
    expect(by('m').settings).toEqual({ card_style: 'list' });
  });

  it('firstPageOnly: only the magic section with extra_sections first_page (the default); every section with all_pages', () => {
    const list = [sec('h', 'hero-banner'), sec('r', 'layout-row'), sec('m', 'blog-listing', { parent_id: 'r' })];
    const first = blogTemplateSections(list, BLOG_LISTING_SECTION_KEY, { firstPageOnly: true })!;
    expect(first.map((s) => s.id)).toEqual(['m']);
    expect(first[0]!.parent_id).toBeNull();
    const all = blogTemplateSections(
      [sec('h', 'hero-banner'), sec('m', 'blog-listing', { settings: { extra_sections: 'all_pages' } })],
      BLOG_LISTING_SECTION_KEY,
      { firstPageOnly: true },
    )!;
    expect(all.map((s) => s.id)).toEqual(['h', 'm']);
    expect(blogTemplateSections(list, BLOG_LISTING_SECTION_KEY)!.map((s) => s.id)).toEqual(['h', 'r', 'm']);
  });
});

const LIST = fixture.listingIndex.list as unknown as PublicPostList;
const pager = buildListingPager({ path: '/ar/blog', query: '' }, 1, 1, 1);

describe('blogListingContext', () => {
  it('index page 1: sticky kept, "All posts" chip (current) + depth-1 categories, no breadcrumb', () => {
    const ctx = blogListingContext({
      mode: 'index',
      locale: 'ar',
      lp: '/ar',
      list: LIST,
      categories: fixture.listingIndex.categories as never,
      page: 1,
      pager,
      search: 'ignored',
      sidebar: null,
      labels: LABELS,
    });
    expect(ctx.sticky.map((p) => p.slug)).toEqual(['utvald']);
    expect(ctx.chips).toEqual([
      { id: 'all', name: 'Alla inlägg', href: '/ar/blog', current: true },
      { id: 'c1', name: 'Nyheter', href: '/ar/blog/category/nyheter' },
    ]);
    expect(ctx.breadcrumb).toEqual([]);
    expect(ctx.search).toBe('');
    expect(ctx.term).toBeNull();
  });

  it('index page 2 and search: no sticky, no chips', () => {
    const base = { locale: 'sv', lp: '', list: LIST, categories: fixture.listingIndex.categories as never, pager, sidebar: null, labels: LABELS };
    const p2 = blogListingContext({ ...base, mode: 'index', page: 2, search: '' });
    expect(p2.sticky).toEqual([]);
    expect(p2.chips).toEqual([]);
    const s = blogListingContext({ ...base, mode: 'search', page: 1, search: 'mugg' });
    expect(s.sticky).toEqual([]);
    expect(s.search).toBe('mugg');
  });

  it('category archive: breadcrumb Home / Blog / ancestors / term with lp hrefs; children chips on page 1', () => {
    const list = fixture.listingCategory.list as unknown as PublicPostList;
    const ctx = blogListingContext({
      mode: 'category',
      locale: 'sv',
      lp: '/de-at',
      list,
      categories: fixture.listingCategory.categories as never,
      page: 1,
      pager,
      search: '',
      sidebar: null,
      labels: LABELS,
    });
    expect(ctx.breadcrumb).toEqual([
      { name: 'Hem', href: '/de-at/' },
      { name: 'Blogg', href: '/de-at/blog' },
      { name: 'Nyheter', href: '/de-at/blog/category/nyheter' },
      { name: 'Kaffe' },
    ]);
    expect(ctx.term).toEqual({ id: 'c2', slug: 'kaffe', name: 'Kaffe', description: 'Allt om kaffe' });
    expect(ctx.chips.map((c) => c.href)).toEqual(['/de-at/blog/category/bonor']);
  });
});

describe('blogPostContext', () => {
  it('breadcrumb with the category ancestors, heading ids + TOC, related product ids (products and custom products) lower-cased', () => {
    const post = fixture.post.post as unknown as PublicPost;
    const ctx = blogPostContext({
      post: { ...post, products: [{ kind: 'product', id: 'ABC' }, { kind: 'custom_product', id: 'x' }] },
      lp: '/en',
      byline: 'Anna',
      segments: [html('<h2>Ett</h2>')],
      products: {},
      currency: 'SEK',
      share: null,
      sidebar: null,
      storeProgressBar: false,
      labels: { home: 'Home', blogTitle: 'Blog' },
    });
    expect(ctx.breadcrumb).toEqual([
      { name: 'Home', href: '/en/' },
      { name: 'Blog', href: '/en/blog' },
      { name: 'Nyheter', href: '/en/blog/category/nyheter' },
      { name: 'Kaffe', href: '/en/blog/category/kaffe' },
      { name: 'Första' },
    ]);
    expect(ctx.toc).toEqual([{ id: 'h-ett', text: 'Ett', level: 2 }]);
    expect(ctx.relatedProductIds).toEqual(['abc', 'x']);
  });
});

describe('M186 post author', () => {
  const base = fixture.post.post as unknown as PublicPost;
  const input = (post: PublicPost, requestLocale?: string) =>
    blogPostContext({
      post,
      lp: '/en',
      byline: 'x',
      requestLocale,
      segments: [],
      products: {},
      currency: 'SEK',
      share: null,
      sidebar: null,
      storeProgressBar: false,
      labels: { home: 'Home', blogTitle: 'Blog' },
    });

  it('entity with public posts in the locale: linked; fallback-locale render or no public post: no link', () => {
    expect(input(base, 'sv').author?.href).toBe('/en/blog/author/anna-berg');
    expect(input(base, 'en').author?.href).toBeNull();
    expect(input({ ...base, author: { ...base.author!, post_count: 0 } }, 'sv').author?.href).toBeNull();
  });

  it('typed legacy name: name only; nothing: null', () => {
    expect(input({ ...base, author: null, author_name: ' Sara ' }).author).toEqual({ name: 'Sara', href: null, avatar: null, jobTitle: null, bio: null, links: [], postCount: 0 });
    expect(input({ ...base, author: null, author_name: null }).author).toBeNull();
    expect(input({ ...base, author: undefined, author_name: '' }).author).toBeNull();
  });
});

describe('blogPreviewContext over the shared fixture', () => {
  const opts = { locale: 'sv', primaryLocale: 'sv', currency: 'SEK', labels: LABELS };

  it('listing index', () => {
    const ctx = blogPreviewContext('BLOG_INDEX_TEMPLATE', fixture.listingIndex, opts) as BlogListingContext;
    expect(ctx.kind).toBe('listing');
    expect(ctx.mode).toBe('index');
    expect(ctx.sample).toBe(true);
    expect(ctx.lp).toBe('');
    expect(ctx.sticky).toHaveLength(1);
    expect(ctx.chips[0]!.current).toBe(true);
    expect(ctx.sidebar?.recent?.[0]!.slug).toBe('forsta');
  });

  it('listing category', () => {
    const ctx = blogPreviewContext('BLOG_CATEGORY_TEMPLATE', fixture.listingCategory, opts) as BlogListingContext;
    expect(ctx.mode).toBe('category');
    expect(ctx.term?.slug).toBe('kaffe');
    expect(ctx.breadcrumb.at(-1)).toEqual({ name: 'Kaffe' });
  });

  it('post with products: cards keyed by lower-case id with id + tax rate; body split; TOC', () => {
    const ctx = blogPreviewContext('BLOG_POST_TEMPLATE', fixture.post, opts) as BlogPostContext;
    expect(ctx.kind).toBe('post');
    expect(ctx.share).toBeNull();
    expect(ctx.storeProgressBar).toBe(false);
    expect(ctx.byline).toBe('Anna');
    expect(ctx.segments.map((s) => s.kind)).toEqual(['html', 'product', 'html']);
    expect(ctx.toc.map((t) => t.text)).toEqual(['Bryggning', 'Vatten', 'Bönor']);
    const k = ctx.products['00000000-0000-4000-8000-000000000001']!;
    expect(k).toMatchObject({ title: 'Kanna', slug: 'kanna', price: 299, taxRateBp: 2500, currency: 'SEK' });
    expect(ctx.products['00000000-0000-4000-8000-000000000002']).toMatchObject({ compareAt: 199, taxRateBp: null });
    expect(ctx.relatedProductIds).toEqual(['00000000-0000-4000-8000-000000000001']);
  });

  it('post sample: a custom product is a related card too; without an author the byline is the store name', () => {
    const post = { ...(fixture.post.post as Record<string, unknown>), author_name: null, author: null, products: [{ kind: 'custom_product', id: 'C1' }] };
    const ctx = blogPreviewContext(
      'BLOG_POST_TEMPLATE',
      { ...fixture.post, post, products: { c1: { id: 'C1', base_price: 100, translations: [{ locale: 'sv', title: 'Egen mugg', slug: 'egen-mugg' }] } } },
      { ...opts, storeName: 'Kaffebutiken' },
    ) as BlogPostContext;
    expect(ctx.relatedProductIds).toEqual(['c1']);
    expect(ctx.products.c1).toMatchObject({ title: 'Egen mugg', slug: 'egen-mugg' });
    expect(ctx.byline).toBe('Kaffebutiken');
  });

  it('M186 listing author: mode author, term from the author (bio), breadcrumb Home / Blog / name, author view', () => {
    const ctx = blogPreviewContext('BLOG_AUTHOR_TEMPLATE', fixture.listingAuthor, opts) as BlogListingContext;
    expect(ctx.mode).toBe('author');
    expect(ctx.term).toEqual({ id: 'a1', slug: 'anna-berg', name: 'Anna Berg', description: 'Anna skriver om kaffe.\nOch om bönor.' });
    expect(ctx.breadcrumb).toEqual([{ name: 'Hem', href: '/' }, { name: 'Blogg', href: '/blog' }, { name: 'Anna Berg' }]);
    expect(ctx.chips).toEqual([]);
    expect(ctx.author).toEqual({
      name: 'Anna Berg',
      href: '/blog/author/anna-berg',
      avatar: { url: '/uploads/content/anna.webp', width: 400, height: 400 },
      jobTitle: 'Redaktör',
      bio: 'Anna skriver om kaffe.\nOch om bönor.',
      links: [
        { kind: 'website', url: 'https://anna.se' },
        { kind: 'instagram', url: 'https://www.instagram.com/annaberg' },
        { kind: 'x', url: 'https://x.com/annaberg' },
      ],
      postCount: 1,
    });
    // The author template without an author in the sample falls back to the index mode.
    const noAuthor = { ...fixture.listingAuthor, list: { ...fixture.listingAuthor.list, author: null } };
    expect((blogPreviewContext('BLOG_AUTHOR_TEMPLATE', noAuthor, opts) as BlogListingContext).mode).toBe('index');
    // An empty sample keeps the template's mode.
    expect((blogPreviewContext('BLOG_AUTHOR_TEMPLATE', fixture.empty, opts) as BlogListingContext).mode).toBe('author');
  });

  it('M186 post sample: the author entity is the byline and the author view (linked, post count > 0)', () => {
    const ctx = blogPreviewContext('BLOG_POST_TEMPLATE', fixture.post, opts) as BlogPostContext;
    expect(ctx.author?.href).toBe('/blog/author/anna-berg');
    expect(ctx.author?.jobTitle).toBe('Redaktör');
  });

  it('empty: a listing with no posts; no post context', () => {
    const ctx = blogPreviewContext('BLOG_TAG_TEMPLATE', fixture.empty, opts) as BlogListingContext;
    expect(ctx.mode).toBe('tag');
    expect(ctx.items).toEqual([]);
    expect(blogPreviewContext('BLOG_POST_TEMPLATE', fixture.empty, opts)).toBeUndefined();
  });

  it('wrong kind or malformed: undefined', () => {
    expect(blogPreviewContext('BLOG_POST_TEMPLATE', fixture.listingIndex, opts)).toBeUndefined();
    expect(blogPreviewContext('BLOG_INDEX_TEMPLATE', fixture.post, opts)).toBeUndefined();
    expect(blogPreviewContext('BLOG_INDEX_TEMPLATE', { kind: 'listing', list: { items: 'x' } }, opts)).toBeUndefined();
    expect(blogPreviewContext('BLOG_INDEX_TEMPLATE', null, opts)).toBeUndefined();
    expect(blogPreviewContext('BLOG_INDEX_TEMPLATE', 'x', opts)).toBeUndefined();
  });
});

describe('blogMagicProps and template types', () => {
  it('the props SectionRenderer passes: pathPrefix only when defined, builderPreview false', () => {
    const ctx = blogPreviewContext('BLOG_INDEX_TEMPLATE', fixture.listingIndex, { locale: 'sv', primaryLocale: 'sv', labels: LABELS })!;
    const settings = { card_style: 'grid' };
    const a = blogMagicProps(ctx, settings, { locale: 'sv', primaryLocale: 'sv', storeSlug: 'anna', currency: 'SEK' });
    expect(a).toEqual({ blog: ctx, settings, content: {}, locale: 'sv', primaryLocale: 'sv', storeSlug: 'anna', currency: 'SEK', builderPreview: false });
    expect('pathPrefix' in a).toBe(false);
    const b = blogMagicProps(ctx, settings, { locale: 'sv', primaryLocale: 'sv', storeSlug: 'anna', pathPrefix: '/de-at' });
    expect(b.pathPrefix).toBe('/de-at');
  });

  it('isBlogTemplateType', () => {
    expect(isBlogTemplateType('BLOG_TAG_TEMPLATE')).toBe(true);
    expect(isBlogTemplateType('BLOG_AUTHOR_TEMPLATE')).toBe(true);
    expect(isBlogTemplateType('CATALOG_TEMPLATE')).toBe(false);
    expect(isBlogTemplateType(undefined)).toBe(false);
  });
});
