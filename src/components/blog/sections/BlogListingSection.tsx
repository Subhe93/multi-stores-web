// Server-safe wrapper of the `blog-listing` magic section (store app `blog`,
// M185): hands the props to the lazy client component unchanged. The blog
// routes render this same wrapper when no template is published.

import type { SectionRenderProps } from '@/themes/types';
import { BlogListingLazy } from './lazyBlogTemplates';

export function BlogListingSection(props: SectionRenderProps) {
  return <BlogListingLazy {...props} />;
}
