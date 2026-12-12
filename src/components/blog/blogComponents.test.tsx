import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BlogSidebar, categoryTree } from './BlogSidebar';
import { BlogSearchForm } from './BlogSearchForm';
import { BlogPostNav } from './BlogPostNav';

// M184 6.3: sidebar widgets in the owner's order (empty ones hidden), the
// no-JS search form, previous / next with rel and RTL-mirrored icons.

const sidebarLabels = {
  sidebar: 'Sidebar',
  search: 'Search',
  searchLabel: 'Search the blog',
  searchPlaceholder: 'Search…',
  searchSubmit: 'Go',
  recentPosts: 'Recent posts',
  categories: 'Categories',
  tagCloud: 'Tags',
  tagCount: (name: string, count: number) => `${name} (${count})`,
};

const data = {
  widgets: ['tags', 'recent', 'categories', 'search'] as const,
  recent: [{ slug: 'hej', title: 'Hej' }],
  categories: [
    { id: 'c2', slug: 'kaffe', name: 'Kaffe', parent_id: 'c1', depth: 1, post_count: 2 },
    { id: 'c1', slug: 'mat', name: 'Mat', parent_id: null, depth: 0, post_count: 5 },
  ],
  tags: [
    { slug: 'rod', name: 'Röd', post_count: 1 },
    { slug: 'bla', name: 'Blå', post_count: 9 },
  ],
};

describe('BlogSidebar', () => {
  it('widgets in the given order, with the locale prefix', () => {
    const html = renderToStaticMarkup(
      <BlogSidebar widgets={['tags', 'recent', 'categories', 'search']} data={data as never} lp="/ar" locale="ar" labels={sidebarLabels} />,
    );
    const order = ['blog-widget-tags', 'blog-widget-recent', 'blog-widget-categories', 'blog-widget-search'].map((id) => html.indexOf(`id="${id}"`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('href="/ar/blog/hej"');
    expect(html).toContain('href="/ar/blog/category/kaffe"');
    expect(html).toContain('href="/ar/blog/tag/bla"');
    expect(html).toContain('aria-label="Blå (9)"');
    expect(html).toContain('data-tag-step="4"');
    expect(html).toContain('action="/ar/blog"');
    expect(html).toContain('aria-label="Sidebar"');
  });

  it('empty widgets are hidden; nothing at all renders no aside', () => {
    const none = renderToStaticMarkup(<BlogSidebar widgets={['recent', 'tags', 'categories']} data={null} lp="" locale="sv" labels={sidebarLabels} />);
    expect(none).toBe('');
  });

  it('category tree nests children under their parent; orphans become roots', () => {
    const tree = categoryTree([...data.categories, { id: 'c3', slug: 'x', name: 'X', parent_id: 'gone', depth: 1, post_count: 1 }]);
    expect(tree.map((n) => n.cat.slug)).toEqual(['mat', 'x']);
    expect(tree[0]!.children.map((n) => n.cat.slug)).toEqual(['kaffe']);
  });
});

describe('BlogSearchForm', () => {
  it('GET form to the blog index, search landmark, labelled field capped at 100', () => {
    const html = renderToStaticMarkup(<BlogSearchForm lp="/en" id="t" defaultValue="mug" labels={sidebarLabels} />);
    expect(html).toContain('role="search"');
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/en/blog"');
    expect(html).toContain('name="s"');
    expect(html).toContain('maxLength="100"');
    expect(html).toContain('for="blog-search-t"');
    expect(html).toContain('value="mug"');
  });
});

describe('BlogPostNav', () => {
  const labels = {
    postNavigation: 'Posts',
    previous: 'Previous',
    next: 'Next',
    previousPost: (t: string) => `Previous: ${t}`,
    nextPost: (t: string) => `Next: ${t}`,
  };

  it('rel prev / next, mirrored arrows, encoded slugs', () => {
    const html = renderToStaticMarkup(<BlogPostNav previous={{ slug: 'äldre', title: 'Old' }} next={{ slug: 'new', title: 'New' }} lp="" labels={labels} />);
    expect(html).toContain('rel="prev"');
    expect(html).toContain('rel="next"');
    expect(html).toContain(`href="/blog/${encodeURIComponent('äldre').toLowerCase()}"`);
    expect(html.match(/rtl:rotate-180/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Posts"');
  });

  it('nothing when both ends are null; one side only', () => {
    expect(renderToStaticMarkup(<BlogPostNav previous={null} next={null} lp="" labels={labels} />)).toBe('');
    const html = renderToStaticMarkup(<BlogPostNav previous={null} next={{ slug: 'n', title: 'N' }} lp="" labels={labels} />);
    expect(html).not.toContain('rel="prev"');
  });
});
