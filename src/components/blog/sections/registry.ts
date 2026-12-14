// Section definitions of the store app `blog` (M184, plans/blog/
// BLOG-DESIGN.md 6.7, contract 9.4): the "Latest posts" section.
// Definition file only, safe on the server; the component is a server-safe
// wrapper around one lazy client chunk. `requiresApp`: the builder offers it
// only to a store with the app, and the component renders nothing without it.
// Mirrored by the dashboard's `src/lib/blog-sections/index.ts`.

import type { SectionDefinition } from '@/themes/types';
import { LatestPostsSection } from './LatestPosts';
import { BlogArticleSection } from './BlogArticleSection';
import { BlogListingSection } from './BlogListingSection';
import { BLOG_ARTICLE_DEFAULT_SETTINGS, BLOG_LISTING_DEFAULT_SETTINGS } from './templateDefaults';

export const latestPostsSection: SectionDefinition = {
  schema: {
    id: 'blog-latest-posts',
    label: { en: 'Latest blog posts', ar: 'أحدث مقالات المدونة' },
    icon: 'newspaper',
    category: 'content',
    description: {
      en: 'The newest posts of your blog (or the featured ones) with cover, date and excerpt, and a link to the blog.',
      ar: 'أحدث مقالات مدونتك (أو المقالات المميزة) مع صورة الغلاف والتاريخ والمقتطف ورابط إلى المدونة.',
    },
    pageTypes: ['HOME', 'LANDING', 'STATIC'],
    translatable: ['heading', 'subheading', 'link_label'],
    schema: [
      { key: 'heading', type: 'text', label: { en: 'Heading', ar: 'العنوان' } },
      { key: 'subheading', type: 'textarea', label: { en: 'Subheading', ar: 'العنوان الفرعي' } },
      { key: 'link_label', type: 'text', label: { en: '"See all" link text', ar: 'نص رابط "عرض الكل"' } },
      {
        key: 'source',
        type: 'select',
        label: { en: 'Posts', ar: 'المقالات' },
        defaultValue: 'latest',
        options: [
          { value: 'latest', label: { en: 'Latest', ar: 'الأحدث' } },
          { value: 'featured', label: { en: 'Featured only', ar: 'المميزة فقط' } },
        ],
      },
      { key: 'limit', type: 'number', label: { en: 'Number of posts', ar: 'عدد المقالات' }, min: 1, max: 12, defaultValue: 3 },
      { key: 'columns', type: 'number', label: { en: 'Columns — desktop', ar: 'الأعمدة — سطح المكتب' }, min: 1, max: 4, defaultValue: 3 },
      { key: 'columns_tablet', type: 'number', label: { en: 'Columns — tablet', ar: 'الأعمدة — تابلت' }, min: 1, max: 4, defaultValue: 2 },
      { key: 'columns_mobile', type: 'number', label: { en: 'Columns — mobile', ar: 'الأعمدة — جوال' }, min: 1, max: 2, defaultValue: 1 },
      {
        key: 'aspect',
        type: 'select',
        label: { en: 'Image aspect ratio', ar: 'نسبة أبعاد الصور' },
        defaultValue: 'landscape',
        options: [
          { value: 'landscape', label: { en: 'Landscape (16:9)', ar: 'عرضي (16:9)' } },
          { value: 'square', label: { en: 'Square (1:1)', ar: 'مربّع (1:1)' } },
          { value: 'portrait', label: { en: 'Portrait (4:5)', ar: 'طولي (4:5)' } },
        ],
      },
      { key: 'show_excerpt', type: 'boolean', label: { en: 'Show excerpt', ar: 'إظهار المقتطف' }, defaultValue: true },
      { key: 'show_date', type: 'boolean', label: { en: 'Show date', ar: 'إظهار التاريخ' }, defaultValue: true },
      { key: 'show_image', type: 'boolean', label: { en: 'Show cover image', ar: 'إظهار صورة الغلاف' }, defaultValue: true },
      { key: 'heading_color', type: 'color', label: { en: 'Heading colour', ar: 'لون العنوان' } },
      { key: 'subheading_color', type: 'color', label: { en: 'Subheading colour', ar: 'لون العنوان الفرعي' } },
      { key: 'link_color', type: 'color', label: { en: '"See all" link colour', ar: 'لون رابط "عرض الكل"' } },
    ],
    requiresApp: 'blog',
  },
  Component: LatestPostsSection,
  defaultSettings: {
    source: 'latest',
    limit: 3,
    columns: 3,
    columns_tablet: 2,
    columns_mobile: 1,
    aspect: 'landscape',
    show_excerpt: true,
    show_date: true,
    show_image: true,
  },
};

// M185 (plans/blog/M185-BLOG-TEMPLATES-DESIGN.md 4): the magic sections of
// the four blog templates. Each renders the core of its page from the `blog`
// context the route (or the builder preview) passes; the defaults live in
// templateDefaults.ts (also the API seed and the dashboard parity source).
// Field `pageTypes` limits a field to some of the template types.

export const blogListingSection: SectionDefinition = {
  schema: {
    id: 'blog-listing',
    label: { en: 'Blog posts list', ar: 'قائمة مقالات المدونة' },
    icon: 'newspaper',
    category: 'content',
    description: {
      en: 'The core of the blog page: page header, featured post, post cards, pagination and sidebar. Shows your real posts.',
      ar: 'قلب صفحة المدونة: رأس الصفحة، المقال المثبّت، بطاقات المقالات، الترقيم والشريط الجانبي. يعرض مقالاتك الفعلية.',
    },
    pageTypes: ['BLOG_INDEX_TEMPLATE', 'BLOG_CATEGORY_TEMPLATE', 'BLOG_TAG_TEMPLATE', 'BLOG_AUTHOR_TEMPLATE'],
    translatable: [],
    schema: [
      {
        key: 'header_style',
        type: 'select',
        label: { en: 'Page header style', ar: 'شكل رأس الصفحة' },
        defaultValue: 'band',
        options: [
          { value: 'band', label: { en: 'Band', ar: 'شريط ملوّن' } },
          { value: 'plain', label: { en: 'Plain', ar: 'بسيط' } },
          { value: 'hidden', label: { en: 'Hidden — use my own header section', ar: 'مخفي — سأضيف رأساً خاصاً' } },
        ],
      },
      {
        key: 'header_align',
        type: 'select',
        label: { en: 'Header alignment', ar: 'محاذاة الرأس' },
        defaultValue: 'start',
        options: [
          { value: 'start', label: { en: 'Start', ar: 'البداية' } },
          { value: 'center', label: { en: 'Centre', ar: 'الوسط' } },
        ],
      },
      { key: 'show_description', type: 'boolean', label: { en: 'Show description', ar: 'إظهار الوصف' }, defaultValue: true },
      {
        key: 'show_chips',
        type: 'boolean',
        label: { en: 'Show category chips', ar: 'إظهار أزرار التصنيفات' },
        defaultValue: true,
        pageTypes: ['BLOG_INDEX_TEMPLATE', 'BLOG_CATEGORY_TEMPLATE'],
      },
      {
        key: 'show_breadcrumb',
        type: 'boolean',
        label: { en: 'Show breadcrumb', ar: 'إظهار مسار التنقل' },
        defaultValue: true,
        pageTypes: ['BLOG_CATEGORY_TEMPLATE', 'BLOG_TAG_TEMPLATE', 'BLOG_AUTHOR_TEMPLATE'],
      },
      {
        key: 'featured_style',
        type: 'select',
        label: { en: 'Featured posts', ar: 'المقالات المثبّتة' },
        defaultValue: 'hero',
        options: [
          { value: 'hero', label: { en: 'Large hero card', ar: 'بطاقة كبيرة' } },
          { value: 'normal', label: { en: 'Like other posts', ar: 'مثل باقي المقالات' } },
        ],
        pageTypes: ['BLOG_INDEX_TEMPLATE'],
      },
      {
        key: 'card_style',
        type: 'select',
        label: { en: 'Card style', ar: 'شكل البطاقات' },
        defaultValue: 'grid',
        options: [
          { value: 'grid', label: { en: 'Grid', ar: 'شبكة' } },
          { value: 'list', label: { en: 'List', ar: 'قائمة' } },
          { value: 'magazine', label: { en: 'Magazine', ar: 'مجلة' } },
        ],
      },
      {
        key: 'columns',
        type: 'number',
        label: { en: 'Columns — desktop', ar: 'الأعمدة — سطح المكتب' },
        description: { en: 'Tip: set "Posts per page" in the blog settings to a multiple of the columns so the last row is full.' },
        min: 2,
        max: 4,
        defaultValue: 3,
      },
      { key: 'columns_tablet', type: 'number', label: { en: 'Columns — tablet', ar: 'الأعمدة — تابلت' }, min: 1, max: 3, defaultValue: 2 },
      { key: 'columns_mobile', type: 'number', label: { en: 'Columns — mobile', ar: 'الأعمدة — جوال' }, min: 1, max: 2, defaultValue: 1 },
      {
        key: 'image_aspect',
        type: 'select',
        label: { en: 'Image aspect ratio', ar: 'نسبة أبعاد الصور' },
        defaultValue: 'landscape',
        options: [
          { value: 'landscape', label: { en: 'Landscape (16:9)', ar: 'عرضي (16:9)' } },
          { value: 'classic', label: { en: 'Classic (4:3)', ar: 'كلاسيكي (4:3)' } },
          { value: 'square', label: { en: 'Square (1:1)', ar: 'مربّع (1:1)' } },
          { value: 'portrait', label: { en: 'Portrait (4:5)', ar: 'طولي (4:5)' } },
        ],
      },
      { key: 'show_image', type: 'boolean', label: { en: 'Show cover images', ar: 'إظهار صور الغلاف' }, defaultValue: true },
      { key: 'show_category', type: 'boolean', label: { en: 'Show category on cards', ar: 'إظهار التصنيف على البطاقات' }, defaultValue: true },
      { key: 'show_excerpt', type: 'boolean', label: { en: 'Show excerpt', ar: 'إظهار المقتطف' }, defaultValue: true },
      { key: 'show_date', type: 'boolean', label: { en: 'Show date', ar: 'إظهار التاريخ' }, defaultValue: true },
      { key: 'show_reading_time', type: 'boolean', label: { en: 'Show reading time', ar: 'إظهار وقت القراءة' }, defaultValue: true },
      {
        key: 'sidebar',
        type: 'select',
        label: { en: 'Sidebar', ar: 'الشريط الجانبي' },
        defaultValue: 'end',
        options: [
          { value: 'end', label: { en: 'Right (left on Arabic pages)', ar: 'يسار الصفحة (يمينها في الصفحات غير العربية)' } },
          { value: 'start', label: { en: 'Left (right on Arabic pages)', ar: 'يمين الصفحة (يسارها في الصفحات غير العربية)' } },
          { value: 'none', label: { en: 'No sidebar', ar: 'بدون' } },
        ],
      },
      {
        key: 'extra_sections',
        type: 'select',
        label: { en: 'Other sections of this template', ar: 'الأقسام الأخرى في هذا القالب' },
        description: {
          en: 'On page 2+ and on search results only the posts list is shown unless you pick every page. Keep text on category and tag designs short: it repeats on every category / tag.',
        },
        defaultValue: 'first_page',
        options: [
          { value: 'first_page', label: { en: 'Only on the first page', ar: 'في الصفحة الأولى فقط' } },
          { value: 'all_pages', label: { en: 'On every page', ar: 'في كل الصفحات' } },
        ],
      },
    ],
    requiresApp: 'blog',
  },
  Component: BlogListingSection,
  needsBuilderPreview: true,
  defaultSettings: { ...BLOG_LISTING_DEFAULT_SETTINGS },
};

export const blogArticleSection: SectionDefinition = {
  schema: {
    id: 'blog-article',
    label: { en: 'Blog post', ar: 'المقال' },
    icon: 'file-text',
    category: 'content',
    description: {
      en: 'The post itself: title, cover, text with product cards, table of contents, share, previous / next and related content.',
      ar: 'المقال نفسه: العنوان والغلاف والنص مع بطاقات المنتجات وفهرس المحتوى والمشاركة والسابق / التالي والمحتوى المرتبط.',
    },
    pageTypes: ['BLOG_POST_TEMPLATE'],
    translatable: [],
    schema: [
      {
        key: 'header_layout',
        type: 'select',
        label: { en: 'Header layout', ar: 'تخطيط رأس المقال' },
        defaultValue: 'classic',
        options: [
          { value: 'classic', label: { en: 'Title, then cover', ar: 'العنوان ثم الغلاف' } },
          { value: 'split', label: { en: 'Title beside cover', ar: 'العنوان بجانب الغلاف' } },
          { value: 'overlay', label: { en: 'Title on the cover', ar: 'العنوان فوق الغلاف' } },
        ],
      },
      {
        key: 'cover_width',
        type: 'select',
        label: { en: 'Cover width', ar: 'عرض الغلاف' },
        defaultValue: 'wide',
        options: [
          { value: 'wide', label: { en: 'Wide', ar: 'عريض' } },
          { value: 'content', label: { en: 'Text width', ar: 'بعرض النص' } },
        ],
      },
      {
        key: 'content_width',
        type: 'select',
        label: { en: 'Text width', ar: 'عرض النص' },
        defaultValue: 'medium',
        options: [
          { value: 'narrow', label: { en: 'Narrow', ar: 'ضيق' } },
          { value: 'medium', label: { en: 'Medium', ar: 'متوسط' } },
          { value: 'wide', label: { en: 'Wide', ar: 'عريض' } },
        ],
      },
      {
        key: 'font_size',
        type: 'select',
        label: { en: 'Text size', ar: 'حجم الخط' },
        defaultValue: 'md',
        options: [
          { value: 'sm', label: { en: 'Small', ar: 'صغير' } },
          { value: 'md', label: { en: 'Medium', ar: 'متوسط' } },
          { value: 'lg', label: { en: 'Large', ar: 'كبير' } },
        ],
      },
      { key: 'show_progress', type: 'boolean', label: { en: 'Reading progress bar', ar: 'شريط تقدّم القراءة' }, defaultValue: true },
      {
        key: 'toc',
        type: 'select',
        label: { en: 'Table of contents', ar: 'فهرس المحتوى' },
        defaultValue: 'inline',
        options: [
          { value: 'inline', label: { en: 'Box above the text', ar: 'صندوق فوق النص' } },
          { value: 'sticky', label: { en: 'Side column on large screens', ar: 'عمود جانبي على الشاشات الكبيرة' } },
          { value: 'off', label: { en: 'Off', ar: 'إيقاف' } },
        ],
      },
      { key: 'show_breadcrumb', type: 'boolean', label: { en: 'Show breadcrumb', ar: 'إظهار مسار التنقل' }, defaultValue: true },
      { key: 'show_excerpt', type: 'boolean', label: { en: 'Show excerpt under the title', ar: 'إظهار المقتطف تحت العنوان' }, defaultValue: true },
      { key: 'show_author', type: 'boolean', label: { en: 'Show author', ar: 'إظهار الكاتب' }, defaultValue: true },
      { key: 'show_author_box', type: 'boolean', label: { en: 'Show "About the author" box', ar: 'إظهار صندوق «عن الكاتب»' }, defaultValue: true },
      { key: 'show_date', type: 'boolean', label: { en: 'Show date', ar: 'إظهار التاريخ' }, defaultValue: true },
      { key: 'show_reading_time', type: 'boolean', label: { en: 'Show reading time', ar: 'إظهار وقت القراءة' }, defaultValue: true },
      { key: 'show_tags', type: 'boolean', label: { en: 'Show tags', ar: 'إظهار الوسوم' }, defaultValue: true },
      { key: 'show_share', type: 'boolean', label: { en: 'Show share buttons', ar: 'إظهار أزرار المشاركة' }, defaultValue: true },
      { key: 'show_prev_next', type: 'boolean', label: { en: 'Show previous / next', ar: 'إظهار السابق / التالي' }, defaultValue: true },
      { key: 'show_related_products', type: 'boolean', label: { en: 'Show products of the post', ar: 'إظهار منتجات المقال' }, defaultValue: true },
      { key: 'show_related_posts', type: 'boolean', label: { en: 'Show more posts', ar: 'إظهار مقالات أخرى' }, defaultValue: true },
      {
        key: 'sidebar',
        type: 'select',
        label: { en: 'Sidebar', ar: 'الشريط الجانبي' },
        defaultValue: 'end',
        options: [
          { value: 'end', label: { en: 'Right (left on Arabic pages)', ar: 'يسار الصفحة (يمينها في الصفحات غير العربية)' } },
          { value: 'start', label: { en: 'Left (right on Arabic pages)', ar: 'يمين الصفحة (يسارها في الصفحات غير العربية)' } },
          { value: 'none', label: { en: 'No sidebar', ar: 'بدون' } },
        ],
      },
    ],
    requiresApp: 'blog',
  },
  Component: BlogArticleSection,
  needsBuilderPreview: true,
  defaultSettings: { ...BLOG_ARTICLE_DEFAULT_SETTINGS },
};

/** Every section of the app by section key. */
export const blogSections: Record<string, SectionDefinition> = {
  'blog-latest-posts': latestPostsSection,
  'blog-listing': blogListingSection,
  'blog-article': blogArticleSection,
};
