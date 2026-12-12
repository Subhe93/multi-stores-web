// Section definitions of the store app `blog` (M184, plans/blog/
// BLOG-DESIGN.md 6.7, contract 9.4): the "Latest posts" section.
// Definition file only, safe on the server; the component is a server-safe
// wrapper around one lazy client chunk. `requiresApp`: the builder offers it
// only to a store with the app, and the component renders nothing without it.
// Mirrored by the dashboard's `src/lib/blog-sections/index.ts`.

import type { SectionDefinition } from '@/themes/types';
import { LatestPostsSection } from './LatestPosts';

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

/** Every section of the app by section key. */
export const blogSections: Record<string, SectionDefinition> = {
  'blog-latest-posts': latestPostsSection,
};
