'use client';

// M185: the labels of the blog components in the page locale, for the
// client magic sections (the store messages reach client components
// unpruned, `blog` namespace included).

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { BlogCardLabels } from '../BlogPostCard';
import type { BlogSidebarLabels } from '../BlogSidebar';

export function useBlogLabels() {
  const t = useTranslations('blog');
  return useMemo(() => {
    const card: BlogCardLabels = {
      readMore: t('readMore'),
      readMoreAbout: (title: string) => t('readMoreAbout', { title }),
      readingTime: (count: number) => t('readingTime', { count }),
      featured: t('featured'),
    };
    const sidebar: BlogSidebarLabels = {
      sidebar: t('sidebar'),
      search: t('search'),
      searchLabel: t('searchLabel'),
      searchPlaceholder: t('searchPlaceholder'),
      searchSubmit: t('searchSubmit'),
      recentPosts: t('recentPosts'),
      categories: t('categories'),
      tagCloud: t('tagCloud'),
      tagCount: (name: string, count: number) => t('tagCount', { name, count }),
    };
    const pagination = {
      pagination: t('pagination'),
      previous: t('previous'),
      next: t('next'),
      page: (n: number) => t('page', { n }),
    };
    const nav = {
      postNavigation: t('postNavigation'),
      previous: t('previous'),
      next: t('next'),
      previousPost: (title: string) => t('previousPost', { title }),
      nextPost: (title: string) => t('nextPost', { title }),
    };
    return { t, card, sidebar, pagination, nav };
  }, [t]);
}
