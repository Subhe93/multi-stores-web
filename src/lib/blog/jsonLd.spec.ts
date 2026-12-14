import { describe, expect, it } from 'vitest';
import {
  blogLdAllowed,
  blogLdIds,
  blogWordCount,
  buildBlogArchiveGraph,
  buildBlogAuthorGraph,
  buildBlogIndexGraph,
  buildBlogPostGraph,
  clipHeadline,
  ldAuthorOf,
  ldCardOf,
  ldImage,
  modifiedNotBefore,
  type LdAuthor,
  type LdOrg,
} from './jsonLd';
import type { PublicAuthor, PublicPostCard } from './types';

// M186 6.5: one graph per blog page type, stable ids, complete properties.

const ORIGIN = 'https://anna.se';
const path = (p: string) => p.split('/').map((seg) => encodeURIComponent(decodeURIComponent(seg))).join('/');
const absFor = (locale: string) => (p: string) => `${ORIGIN}${locale === 'sv' ? '' : `/${locale}`}${path(p)}`;
const svIds = blogLdIds({ abs: absFor('sv'), absPrimary: absFor('sv') });
const enIds = blogLdIds({ abs: absFor('en'), absPrimary: absFor('sv') });

const ORG: LdOrg = { id: `${ORIGIN}/#organization`, name: 'Anna Design', origin: ORIGIN, logoUrl: 'https://api.x/uploads/logos/anna.png' };
const BASE = { ids: svIds, org: ORG, inLanguage: 'sv', blogName: 'Blogg', blogUrl: `${ORIGIN}/blog` };

const PERSON: Extract<LdAuthor, { kind: 'person' }> = {
  kind: 'person',
  slug: 'anna-berg',
  name: 'Anna Berg',
  image: { url: 'https://api.x/uploads/content/a1.webp', width: 400, height: 400 },
  jobTitle: 'Redaktör',
  bio: 'Anna skriver om presenter.',
  sameAs: ['https://www.instagram.com/annaberg', 'https://www.linkedin.com/in/annaberg'],
  postCount: 7,
};

const CRUMBS = [
  { name: 'Hem', url: ORIGIN },
  { name: 'Blogg', url: `${ORIGIN}/blog` },
];

function postGraph(over: Partial<Parameters<typeof buildBlogPostGraph>[0]> = {}) {
  return buildBlogPostGraph({
    ...BASE,
    postSlug: 'sa-valjer-du',
    canonical: `${ORIGIN}/blog/sa-valjer-du`,
    headline: 'Så väljer du',
    description: 'Tips.',
    image: { url: 'https://api.x/uploads/content/c1.webp', width: 1600, height: 900 },
    datePublished: '2026-12-01T09:00:00.000Z',
    dateModified: '2026-12-03T10:15:00.000Z',
    author: PERSON,
    section: 'Presenttips',
    keywords: ['namnpresent', 'barnrum'],
    bodyHtml: '<p>Ett två&nbsp;tre</p><h2>Fyra</h2>',
    crumbs: [...CRUMBS, { name: 'Så väljer du', url: `${ORIGIN}/blog/sa-valjer-du` }],
    ...over,
  });
}

describe('blog JSON-LD helpers', () => {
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

  it('blogLdAllowed: LIVE public content only, never previews, fallback renders or search (D7)', () => {
    expect(blogLdAllowed({ storeLive: true, previewing: false })).toBe(true);
    expect(blogLdAllowed({ storeLive: false, previewing: false })).toBe(false);
    expect(blogLdAllowed({ storeLive: true, previewing: true })).toBe(false);
    expect(blogLdAllowed({ storeLive: true, previewing: false, fallbackRender: true })).toBe(false);
    expect(blogLdAllowed({ storeLive: true, previewing: false, search: true })).toBe(false);
    expect(blogLdAllowed({ storeLive: true, previewing: false, fallbackRender: false, search: false })).toBe(true);
  });

  it('ids: one Person id in every locale (primary-locale URL), url per locale, page-specific breadcrumb ids', () => {
    expect(svIds.person('anna-berg')).toBe(`${ORIGIN}/blog/author/anna-berg#person`);
    expect(enIds.person('anna-berg')).toBe(svIds.person('anna-berg'));
    expect(enIds.authorUrl('anna-berg')).toBe(`${ORIGIN}/en/blog/author/anna-berg`);
    expect(svIds.blog).toBe(`${ORIGIN}/blog#blog`);
    expect(enIds.blog).toBe(`${ORIGIN}/en/blog#blog`);
    expect(svIds.article('hej')).toBe(`${ORIGIN}/blog/hej#article`);
    expect(svIds.page('/blog')).toBe(`${ORIGIN}/blog`);
    expect(svIds.breadcrumb(svIds.page('/blog', 2))).toBe(`${ORIGIN}/blog?page=2#breadcrumb`);
    expect(svIds.itemList(svIds.page('/blog/tag/x', 3))).toBe(`${ORIGIN}/blog/tag/x?page=3#itemlist`);
    // Decoded slugs are percent-encoded by `abs`.
    expect(svIds.person('åsa')).toBe(`${ORIGIN}/blog/author/%C3%A5sa#person`);
  });

  it('ldImage: ImageObject only with both dimensions', () => {
    expect(ldImage({ url: 'u', width: 10, height: 20 })).toEqual({ '@type': 'ImageObject', url: 'u', width: 10, height: 20 });
    expect(ldImage({ url: 'u', width: 10, height: null })).toBe('u');
    expect(ldImage({ url: 'u' })).toBe('u');
    expect(ldImage({ url: 'u', width: 0, height: 5 })).toBe('u');
  });

  it('blogWordCount: whitespace tokens of the tag-stripped, entity-decoded text', () => {
    expect(blogWordCount('<p>Ett två&nbsp;tre</p><h2>Fyra</h2>')).toBe(4);
    expect(blogWordCount('')).toBe(0);
    expect(blogWordCount(null)).toBe(0);
  });

  it('API adapters: author entity with absolute avatar and sameAs; card author entity / typed / store', () => {
    const author: PublicAuthor = {
      id: 'a1',
      slug: 'anna-berg',
      name: 'Anna Berg',
      avatar: { url: '/uploads/a.webp', width: 400, height: 400 },
      job_title: 'Redaktör',
      bio: null,
      links: [{ kind: 'instagram', url: 'https://instagram.com/a' }],
      post_count: 3,
      translations: [{ locale: 'sv', slug: 'anna-berg' }],
      created_at: 'c',
      updated_at: 'u',
    };
    const res = (u: string) => `https://api.x${u}`;
    expect(ldAuthorOf(author, res)).toEqual({
      kind: 'person',
      slug: 'anna-berg',
      name: 'Anna Berg',
      image: { url: 'https://api.x/uploads/a.webp', width: 400, height: 400 },
      jobTitle: 'Redaktör',
      bio: null,
      sameAs: ['https://instagram.com/a'],
      postCount: 3,
    });
    expect(ldAuthorOf(null, res)).toBeNull();
    const card = { slug: 'p', title: 'T', published_at: 'd', cover: { url: '/uploads/c.jpg', alt: null } } as unknown as PublicPostCard;
    expect(ldCardOf({ ...card, author: { slug: 'anna', name: 'Anna' } }, res).author).toEqual({ kind: 'person', slug: 'anna', name: 'Anna' });
    expect(ldCardOf({ ...card, author: { slug: null, name: ' Sara ' } }, res).author).toEqual({ kind: 'typed', name: 'Sara' });
    expect(ldCardOf({ ...card, author: null }, res).author).toBeNull();
    expect(ldCardOf(card, res).image).toBe('https://api.x/uploads/c.jpg');
  });
});

describe('post graph', () => {
  it('BlogPosting with the full Person, publisher logo, isPartOf, wordCount, keywords; BreadcrumbList', () => {
    const g = postGraph();
    expect(g['@context']).toBe('https://schema.org');
    const [posting, crumbs] = g['@graph'] as Record<string, unknown>[];
    expect(posting).toEqual({
      '@type': 'BlogPosting',
      '@id': `${ORIGIN}/blog/sa-valjer-du#article`,
      url: `${ORIGIN}/blog/sa-valjer-du`,
      mainEntityOfPage: { '@type': 'WebPage', '@id': `${ORIGIN}/blog/sa-valjer-du`, breadcrumb: { '@id': `${ORIGIN}/blog/sa-valjer-du#breadcrumb` } },
      headline: 'Så väljer du',
      description: 'Tips.',
      image: [{ '@type': 'ImageObject', url: 'https://api.x/uploads/content/c1.webp', width: 1600, height: 900 }],
      thumbnailUrl: 'https://api.x/uploads/content/c1.webp',
      datePublished: '2026-12-01T09:00:00.000Z',
      dateModified: '2026-12-03T10:15:00.000Z',
      inLanguage: 'sv',
      author: {
        '@type': 'Person',
        '@id': `${ORIGIN}/blog/author/anna-berg#person`,
        name: 'Anna Berg',
        url: `${ORIGIN}/blog/author/anna-berg`,
        image: { '@type': 'ImageObject', url: 'https://api.x/uploads/content/a1.webp', width: 400, height: 400 },
        jobTitle: 'Redaktör',
        sameAs: ['https://www.instagram.com/annaberg', 'https://www.linkedin.com/in/annaberg'],
      },
      publisher: { '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: 'Anna Design', url: ORIGIN, logo: { '@type': 'ImageObject', url: 'https://api.x/uploads/logos/anna.png' } },
      isPartOf: { '@type': 'Blog', '@id': `${ORIGIN}/blog#blog`, name: 'Blogg', url: `${ORIGIN}/blog` },
      articleSection: 'Presenttips',
      keywords: 'namnpresent, barnrum',
      wordCount: 4,
    });
    expect(crumbs).toMatchObject({ '@type': 'BreadcrumbList', '@id': `${ORIGIN}/blog/sa-valjer-du#breadcrumb` });
    expect((crumbs.itemListElement as unknown[]).length).toBe(3);
    expect(JSON.stringify(g)).not.toContain('"Product"');
    // The Person on a post has no description (bio) and no post count.
    expect(JSON.stringify(posting.author)).not.toContain('description');
  });

  it('typed name -> Person {name}; no author -> the store Organization with the origin url', () => {
    const typed = postGraph({ author: { kind: 'typed', name: ' Sara ' } })['@graph'][0] as Record<string, unknown>;
    expect(typed.author).toEqual({ '@type': 'Person', name: 'Sara' });
    const store = postGraph({ author: null })['@graph'][0] as Record<string, unknown>;
    expect(store.author).toEqual({ '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: 'Anna Design', url: ORIGIN });
  });

  it('image without dims is a URL list; no logo without a store logo; empty properties are omitted', () => {
    const g = postGraph({
      image: { url: 'https://x/c.jpg' },
      org: { ...ORG, logoUrl: null },
      description: '',
      section: null,
      keywords: [],
      bodyHtml: '',
      dateModified: '2026-01-01T00:00:00.000Z',
    })['@graph'][0] as Record<string, unknown>;
    expect(g.image).toEqual(['https://x/c.jpg']);
    expect(g.thumbnailUrl).toBe('https://x/c.jpg');
    expect(g.publisher).toEqual({ '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: 'Anna Design', url: ORIGIN });
    for (const k of ['description', 'articleSection', 'keywords', 'wordCount']) expect(k in g, k).toBe(false);
    expect(g.dateModified).toBe('2026-12-01T09:00:00.000Z');
    const noImage = postGraph({ image: null })['@graph'][0] as Record<string, unknown>;
    expect('image' in noImage || 'thumbnailUrl' in noImage).toBe(false);
  });
});

describe('index graph', () => {
  const cards = [
    { slug: 'a', title: 'A', published_at: 'd1', image: 'https://x/a.jpg', author: PERSON },
    { slug: 'b', title: 'B', published_at: '2026-12-01T09:00:00.000Z', modified_at: '2026-12-05T09:00:00.000Z', image: null, author: { kind: 'typed', name: 'Sara' } as LdAuthor },
    { slug: 'c', title: 'C', published_at: 'd3', author: null },
  ];

  it('Blog with nested posts carrying image + author refs; breadcrumb by id', () => {
    const g = buildBlogIndexGraph({ ...BASE, ids: enIds, inLanguage: 'en', blogName: 'Blog', blogUrl: `${ORIGIN}/en/blog`, page: 1, description: 'Stories', posts: cards, crumbs: CRUMBS });
    const [blog, crumbs] = g['@graph'] as Record<string, unknown>[];
    expect(blog).toMatchObject({ '@type': 'Blog', '@id': `${ORIGIN}/en/blog#blog`, url: `${ORIGIN}/en/blog`, name: 'Blog', description: 'Stories', inLanguage: 'en' });
    expect(blog.breadcrumb).toEqual({ '@id': `${ORIGIN}/en/blog#breadcrumb` });
    expect((blog.publisher as Record<string, unknown>)['@id']).toBe(`${ORIGIN}/#organization`);
    const posts = blog.blogPost as Record<string, unknown>[];
    expect(posts[0]).toEqual({
      '@type': 'BlogPosting',
      '@id': `${ORIGIN}/en/blog/a#article`,
      url: `${ORIGIN}/en/blog/a`,
      headline: 'A',
      datePublished: 'd1',
      author: { '@type': 'Person', '@id': `${ORIGIN}/blog/author/anna-berg#person`, name: 'Anna Berg', url: `${ORIGIN}/en/blog/author/anna-berg` },
      image: 'https://x/a.jpg',
    });
    expect(posts[1].author).toEqual({ '@type': 'Person', name: 'Sara' });
    expect(posts[1].dateModified).toBe('2026-12-05T09:00:00.000Z');
    expect('dateModified' in posts[0]).toBe(false);
    expect('image' in posts[1]).toBe(false);
    expect(posts[2].author).toEqual({ '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: 'Anna Design' });
    expect(crumbs['@id']).toBe(`${ORIGIN}/en/blog#breadcrumb`);
  });

  it('empty blog: the Blog node without blogPost; page 2 breadcrumb id is page-specific', () => {
    const empty = buildBlogIndexGraph({ ...BASE, page: 1, posts: [], crumbs: CRUMBS })['@graph'][0] as Record<string, unknown>;
    expect('blogPost' in empty).toBe(false);
    const p2 = buildBlogIndexGraph({ ...BASE, page: 2, posts: cards, crumbs: CRUMBS })['@graph'] as Record<string, unknown>[];
    expect(p2[0].url).toBe(`${ORIGIN}/blog`);
    expect(p2[1]['@id']).toBe(`${ORIGIN}/blog?page=2#breadcrumb`);
  });
});

describe('archive graph', () => {
  it('CollectionPage + ItemList with positions continuing on page 2 + BreadcrumbList', () => {
    const g = buildBlogArchiveGraph({
      ...BASE,
      path: '/blog/tag/namnpresent',
      page: 2,
      url: `${ORIGIN}/blog/tag/namnpresent?page=2`,
      name: 'Namnpresent',
      description: 'Only on page 1',
      posts: [{ slug: 'barnrummet-i-vinter' }, { slug: 'doptavla' }],
      limit: 12,
      crumbs: [...CRUMBS, { name: 'Namnpresent', url: `${ORIGIN}/blog/tag/namnpresent?page=2` }],
    });
    const [page, list, crumbs] = g['@graph'] as Record<string, unknown>[];
    const id = `${ORIGIN}/blog/tag/namnpresent?page=2`;
    expect(page).toEqual({
      '@type': 'CollectionPage',
      '@id': id,
      url: id,
      name: 'Namnpresent',
      inLanguage: 'sv',
      isPartOf: { '@type': 'Blog', '@id': `${ORIGIN}/blog#blog`, name: 'Blogg', url: `${ORIGIN}/blog` },
      breadcrumb: { '@id': `${id}#breadcrumb` },
      mainEntity: { '@id': `${id}#itemlist` },
    });
    expect(list).toEqual({
      '@type': 'ItemList',
      '@id': `${id}#itemlist`,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      numberOfItems: 2,
      itemListElement: [
        { '@type': 'ListItem', position: 13, url: `${ORIGIN}/blog/barnrummet-i-vinter` },
        { '@type': 'ListItem', position: 14, url: `${ORIGIN}/blog/doptavla` },
      ],
    });
    expect(crumbs['@id']).toBe(`${id}#breadcrumb`);
  });

  it('page 1 carries the description', () => {
    const g = buildBlogArchiveGraph({ ...BASE, path: '/blog/category/x', page: 1, url: `${ORIGIN}/blog/category/x`, name: 'X', description: 'Desc', posts: [{ slug: 'a' }], limit: 10, crumbs: CRUMBS });
    expect((g['@graph'][0] as Record<string, unknown>).description).toBe('Desc');
    expect(((g['@graph'][1] as Record<string, unknown>).itemListElement as { position: number }[])[0].position).toBe(1);
  });
});

describe('author graph', () => {
  it('ProfilePage with the full Person (bio, post count) and its posts', () => {
    const g = buildBlogAuthorGraph({
      ...BASE,
      page: 1,
      url: `${ORIGIN}/blog/author/anna-berg`,
      name: 'Inlägg av Anna Berg',
      author: PERSON,
      dateCreated: '2026-12-14T10:00:00.000Z',
      dateModified: '2026-12-14T12:30:00.000Z',
      posts: [{ slug: 'sa-valjer-du', title: 'Så väljer du', published_at: 'd', image: 'https://x/c1.webp', author: PERSON }],
      crumbs: [...CRUMBS, { name: 'Anna Berg', url: `${ORIGIN}/blog/author/anna-berg` }],
    });
    const [profile, crumbs] = g['@graph'] as Record<string, unknown>[];
    const id = `${ORIGIN}/blog/author/anna-berg`;
    expect(profile).toMatchObject({
      '@type': 'ProfilePage',
      '@id': id,
      url: id,
      name: 'Inlägg av Anna Berg',
      inLanguage: 'sv',
      dateCreated: '2026-12-14T10:00:00.000Z',
      dateModified: '2026-12-14T12:30:00.000Z',
      breadcrumb: { '@id': `${id}#breadcrumb` },
    });
    expect(profile.mainEntity).toEqual({
      '@type': 'Person',
      '@id': `${id}#person`,
      name: 'Anna Berg',
      url: id,
      image: { '@type': 'ImageObject', url: 'https://api.x/uploads/content/a1.webp', width: 400, height: 400 },
      jobTitle: 'Redaktör',
      description: 'Anna skriver om presenter.',
      sameAs: ['https://www.instagram.com/annaberg', 'https://www.linkedin.com/in/annaberg'],
      agentInteractionStatistic: { '@type': 'InteractionCounter', interactionType: 'https://schema.org/WriteAction', userInteractionCount: 7 },
    });
    const parts = profile.hasPart as Record<string, unknown>[];
    expect(parts[0]).toMatchObject({ '@type': 'BlogPosting', '@id': `${ORIGIN}/blog/sa-valjer-du#article`, image: 'https://x/c1.webp' });
    expect((parts[0].author as Record<string, unknown>)['@id']).toBe(`${id}#person`);
    expect(crumbs['@type']).toBe('BreadcrumbList');
  });

  it('page 2: page-N id, same Person id', () => {
    const g = buildBlogAuthorGraph({ ...BASE, ids: enIds, page: 2, url: `${ORIGIN}/en/blog/author/anna-berg?page=2`, name: 'Posts by Anna Berg', author: PERSON, posts: [], crumbs: CRUMBS });
    const profile = g['@graph'][0] as Record<string, unknown>;
    expect(profile['@id']).toBe(`${ORIGIN}/en/blog/author/anna-berg?page=2`);
    expect((profile.mainEntity as Record<string, unknown>)['@id']).toBe(`${ORIGIN}/blog/author/anna-berg#person`);
    expect('hasPart' in profile).toBe(false);
  });
});
