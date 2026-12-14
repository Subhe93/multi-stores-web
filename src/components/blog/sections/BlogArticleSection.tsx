// Server-safe wrapper of the `blog-article` magic section (store app `blog`,
// M185): hands the props to the lazy client component unchanged. The post
// route renders this same wrapper when no template is published.

import type { SectionRenderProps } from '@/themes/types';
import { BlogArticleLazy } from './lazyBlogTemplates';

export function BlogArticleSection(props: SectionRenderProps) {
  return <BlogArticleLazy {...props} />;
}
