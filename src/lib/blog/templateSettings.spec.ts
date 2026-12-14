import { describe, expect, it } from 'vitest';
import {
  blogCardSizes,
  blogGridClass,
  blogListingColumns,
  blogSidebarRendered,
  effectiveBlogToggles,
  readBlogArticleSettings,
  readBlogListingSettings,
} from './templateSettings';
import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from '@/components/blog/sections/templateDefaults';

// M185 4.3: stored settings of the blog magic sections are read defensively
// (type, allowed values, integer ranges), section toggles AND the blog
// settings, and the column rule caps the desktop grid beside the sidebar.

describe('reading the settings', () => {
  it('defaults for nothing / garbage', () => {
    expect(readBlogListingSettings(undefined)).toEqual(BLOG_LISTING_DEFAULT_SETTINGS);
    expect(readBlogListingSettings('x')).toEqual(BLOG_LISTING_DEFAULT_SETTINGS);
    expect(readBlogArticleSettings([])).toEqual(BLOG_ARTICLE_DEFAULT_SETTINGS);
  });

  it('valid values are taken; invalid types / values ignored; unknown keys dropped', () => {
    const s = readBlogListingSettings({
      card_style: 'magazine',
      header_style: 'banner',
      show_excerpt: 'false',
      show_date: false,
      sidebar: 'start',
      _style: { padding: 1 },
    });
    expect(s.card_style).toBe('magazine');
    expect(s.header_style).toBe('band');
    expect(s.show_excerpt).toBe(true);
    expect(s.show_date).toBe(false);
    expect(s.sidebar).toBe('start');
    expect('_style' in s).toBe(false);
  });

  it('numbers rounded and clamped to the schema range; non-numbers ignored', () => {
    const s = readBlogListingSettings({ columns: 9, columns_tablet: 0, columns_mobile: 1.6 });
    expect([s.columns, s.columns_tablet, s.columns_mobile]).toEqual([4, 1, 2]);
    expect(readBlogListingSettings({ columns: '3' }).columns).toBe(3);
    expect(readBlogListingSettings({ columns: Number.NaN }).columns).toBe(3);
  });

  it('article values', () => {
    const s = readBlogArticleSettings({ toc: 'sticky', content_width: 'xl', font_size: 'lg', show_progress: false });
    expect(s.toc).toBe('sticky');
    expect(s.content_width).toBe('medium');
    expect(s.font_size).toBe('lg');
    expect(s.show_progress).toBe(false);
  });

  it('M186 show_author_box: default true (also for stored sections without the key), false kept, garbage ignored', () => {
    expect(readBlogArticleSettings(undefined).show_author_box).toBe(true);
    expect(readBlogArticleSettings({ show_author: true }).show_author_box).toBe(true);
    expect(readBlogArticleSettings({ show_author_box: false }).show_author_box).toBe(false);
    expect(readBlogArticleSettings({ show_author_box: 'no' }).show_author_box).toBe(true);
  });
});

describe('effective toggles (D4)', () => {
  const blog = { show_author: true, show_reading_time: true, show_share: true };
  it('AND with the blog settings; share needs a share target', () => {
    expect(effectiveBlogToggles(blog, { show_author: true, show_reading_time: true, show_share: true }, { url: 'u' })).toEqual({
      author: true,
      readingTime: true,
      share: true,
    });
    expect(effectiveBlogToggles({ ...blog, show_author: false }, { show_author: true, show_reading_time: true }).author).toBe(false);
    expect(effectiveBlogToggles(blog, { show_author: false, show_reading_time: true }).author).toBe(false);
    expect(effectiveBlogToggles({ ...blog, show_reading_time: false }, { show_reading_time: true }).readingTime).toBe(false);
    expect(effectiveBlogToggles(blog, { show_reading_time: true, show_share: true }, null).share).toBe(false);
    expect(effectiveBlogToggles({ ...blog, show_share: false }, { show_reading_time: true, show_share: true }, { url: 'u' }).share).toBe(false);
  });
});

describe('sidebar and columns', () => {
  it('sidebar renders only when on, with widgets and something to show (search always)', () => {
    const data = { widgets: [], recent: [], categories: null, tags: null } as never;
    expect(blogSidebarRendered('end', { sidebar_widgets: ['recent'] }, data)).toBe(false);
    expect(blogSidebarRendered('end', { sidebar_widgets: ['recent', 'search'] }, null)).toBe(true);
    expect(blogSidebarRendered('none', { sidebar_widgets: ['search'] }, null)).toBe(false);
    expect(blogSidebarRendered('start', { sidebar_widgets: [] }, null)).toBe(false);
  });

  it('beside the sidebar xl <= 3 and lg <= 2; without it lg <= 3 and xl = columns; list = one column', () => {
    const s = { ...readBlogListingSettings({ columns: 4 }) };
    expect(blogListingColumns(s, true)).toEqual({ mobile: 1, tablet: 2, lg: 2, xl: 3 });
    expect(blogListingColumns(s, false)).toEqual({ mobile: 1, tablet: 2, lg: 3, xl: 4 });
    expect(blogListingColumns({ ...s, card_style: 'list' }, false)).toEqual({ mobile: 1, tablet: 1, lg: 1, xl: 1 });
    expect(blogGridClass(blogListingColumns(s, true))).toBe('grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3');
  });

  it('image sizes from the static map', () => {
    const s = readBlogListingSettings({});
    expect(blogCardSizes(s, false)).toBe('(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 416px');
    expect(blogCardSizes(s, true)).toBe('(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 300px');
    expect(blogCardSizes(s, false, 'list')).toBe('(max-width: 639px) 100vw, 40vw');
    expect(blogCardSizes(s, false, 'hero')).toBe('(max-width: 767px) 100vw, 60vw');
  });
});
