'use client';

// Lazy boundary of the blog template magic sections (store app `blog`,
// M185): the theme registry is shared by every store, so their code is a
// chunk of its own, requested only by a blog page. Default `ssr: true`: the
// listing and the article are part of the server markup (crawlable HTML).

import dynamic from 'next/dynamic';

export const BlogListingLazy = dynamic(() => import('./BlogListing.client').then((m) => m.BlogListing));
export const BlogArticleLazy = dynamic(() => import('./BlogArticle.client').then((m) => m.BlogArticle));
