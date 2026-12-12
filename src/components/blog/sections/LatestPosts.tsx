// Server-safe wrapper of the latest-posts section (store app `blog`, M184):
// hands the props to the lazy client component unchanged.

import type { SectionRenderProps } from '@/themes/types';
import { LatestPostsLazy } from './lazyLatestPosts';

export function LatestPostsSection(props: SectionRenderProps) {
  return <LatestPostsLazy {...props} />;
}
