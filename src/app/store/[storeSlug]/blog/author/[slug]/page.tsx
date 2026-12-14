import type { Metadata } from 'next';
import { TermArchivePage, termMetadata, type TermProps } from '@/lib/blog/termPage.server';

// Author archive of the store blog (M186, plans/blog/M186-BLOG-AUTHORS-
// SCHEMA-DESIGN.md D3, 6.1): the author's header and posts in the request
// locale at `/blog/author/<slug>` (one slug per author in every locale),
// indexable while the author has public posts in the locale (else the API
// answers 404). The static `author` segment beats the post `[slug]` route;
// `/blog/author` alone is a 404 (`author` is a reserved post slug).

export async function generateMetadata(props: TermProps): Promise<Metadata> {
  return termMetadata('author', props);
}

export default async function BlogAuthorPage(props: TermProps) {
  return TermArchivePage({ kind: 'author', props });
}
