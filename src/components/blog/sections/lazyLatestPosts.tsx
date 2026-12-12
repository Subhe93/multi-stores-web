'use client';

// Lazy boundary of the latest-posts section (store app `blog`, M184): the
// theme registry is shared by every store, so the section's code is a chunk
// of its own, requested only by a page that renders the section. Default
// `ssr: true`: it is part of the server markup of such a page.

import dynamic from 'next/dynamic';

export const LatestPostsLazy = dynamic(() => import('./LatestPosts.client').then((m) => m.LatestPosts));
