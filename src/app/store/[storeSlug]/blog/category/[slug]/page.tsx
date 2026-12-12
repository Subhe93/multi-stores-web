import type { Metadata } from 'next';
import { TermArchivePage, termMetadata, type TermProps } from '@/lib/blog/termPage.server';

// Category archive of the store blog (M184, D19): posts of the category and
// of its sub-categories, at `/blog/category/<slug>` (the category's own slug,
// so moving it in the tree never changes its URL).

export async function generateMetadata(props: TermProps): Promise<Metadata> {
  return termMetadata('category', props);
}

export default async function BlogCategoryPage(props: TermProps) {
  return TermArchivePage({ kind: 'category', props });
}
