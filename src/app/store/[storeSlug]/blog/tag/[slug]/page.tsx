import type { Metadata } from 'next';
import { TermArchivePage, termMetadata, type TermProps } from '@/lib/blog/termPage.server';

// Tag archive of the store blog (M184, D18): posts of the tag in the request
// locale at `/blog/tag/<slug>`, indexable while the tag has public posts.

export async function generateMetadata(props: TermProps): Promise<Metadata> {
  return termMetadata('tag', props);
}

export default async function BlogTagPage(props: TermProps) {
  return TermArchivePage({ kind: 'tag', props });
}
