import { beforeEach, describe, expect, it, vi } from 'vitest';

// M184 6.6: the RSS route. 404 for app off / focused / gated public;
// owner preview private; noindex request = empty channel; absolute links on
// the store origin with the locale prefix.

const state = {
  gated: null as unknown,
  list: null as unknown,
  listError: null as unknown,
};
const reads: unknown[] = [];

vi.mock('next-intl/server', () => ({
  getTranslations: async () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock('@/lib/storeGate.server', () => ({ loadGatedStore: async () => state.gated }));
vi.mock('@/lib/api', () => ({
  storefront: {
    getBlogPosts: async (_s: string, params: unknown) => {
      reads.push(params);
      if (state.listError) throw state.listError;
      return state.list;
    },
  },
  resolveMediaUrl: (u: string) => `https://api.example.com${u}`,
}));

import { GET } from './route';

const STORE = {
  name: 'Anna',
  custom_domain: 'anna.se',
  language_config: { primary_locale: 'sv', secondary_locales: ['en'] },
  apps: { blog: { enabled: true } },
};

const LIST = {
  blog: { title: 'Annas blogg', description: 'Om allt', show_author: true, show_reading_time: true, show_share: true, posts_per_page: 10, sidebar_widgets: [] },
  items: [
    {
      id: 'p1',
      locale: 'en',
      slug: 'hello',
      title: 'Hello & welcome',
      excerpt: 'Short',
      cover: { url: '/uploads/a.jpg', alt: null },
      published_at: '2026-12-01T10:00:00Z',
      modified_at: '2026-12-01T10:00:00Z',
      reading_minutes: 2,
      is_featured: false,
      category: { slug: 'news', name: 'News' },
    },
  ],
};

async function get(path = '/blog/feed', headers: Record<string, string> = {}) {
  return GET(new Request(`https://anna.se${path}`, { headers: { host: 'anna.se', ...headers } }), {
    params: Promise.resolve({ storeSlug: 'anna' }),
  });
}

beforeEach(() => {
  state.gated = { store: structuredClone(STORE), gate: 'live', preview: false };
  state.list = structuredClone(LIST);
  state.listError = null;
  reads.length = 0;
});

describe('blog feed route', () => {
  it('public feed: RSS type, public cache, 20 newest, links with the locale prefix', async () => {
    const res = await get('/blog/feed?lang=en');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/rss+xml; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=900, stale-while-revalidate=3600');
    expect(reads[0]).toEqual({ locale: 'en', limit: 20 });
    const xml = await res.text();
    expect(xml).toContain('<title>Annas blogg</title>');
    expect(xml).toContain('<link>https://anna.se/en/blog</link>');
    expect(xml).toContain('href="https://anna.se/en/blog/feed"');
    expect(xml).toContain('<link>https://anna.se/en/blog/hello</link>');
    expect(xml).toContain('<title>Hello &amp; welcome</title>');
    expect(xml).toContain('<category>News</category>');
    expect(xml).toContain('<enclosure url="https://api.example.com/uploads/a.jpg" length="0" type="image/jpeg" />');
  });

  it('unknown lang falls back to the primary locale', async () => {
    await get('/blog/feed?lang=xx');
    expect(reads[0]).toEqual({ locale: 'sv', limit: 20 });
  });

  it('M184 review: a locale the API does not serve gets the served locale in language and links', async () => {
    state.list = { ...structuredClone(LIST), locale: 'sv' };
    const xml = await (await get('/blog/feed?lang=de')).text();
    expect(reads[0]).toEqual({ locale: 'de', limit: 20 });
    expect(xml).toContain('<language>sv</language>');
    expect(xml).toContain('<link>https://anna.se/blog/hello</link>');
    expect(xml).not.toContain('https://anna.se/de/');
  });

  it('M184 review: a store-only locale the store has not enabled is a 404 without a read', async () => {
    const res = await get('/blog/feed?lang=ku');
    expect(res.status).toBe(404);
    expect(reads).toEqual([]);
  });

  it('app off, focused storefront, gated store for the public: 404 without a read', async () => {
    state.gated = { store: { ...STORE, apps: {} }, gate: 'live', preview: false };
    expect((await get()).status).toBe(404);
    state.gated = { store: { ...STORE, checkout: { external_site_url: 'https://anna.example/', external_focus: true } }, gate: 'live', preview: false };
    expect((await get()).status).toBe(404);
    state.gated = { store: STORE, gate: 'coming_soon', preview: false };
    expect((await get()).status).toBe(404);
    expect(reads).toEqual([]);
  });

  it('owner preview of a gated store: the feed, never publicly cached', async () => {
    state.gated = { store: STORE, gate: 'live', preview: true };
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('noindex request: empty channel, no read', async () => {
    const res = await get('/blog/feed', { 'x-store-noindex': '1' });
    expect(res.status).toBe(200);
    expect(reads).toEqual([]);
    expect(await res.text()).not.toContain('<item>');
  });

  it('API errors: 4xx -> 404, others -> 503 with Retry-After', async () => {
    state.listError = Object.assign(new Error('nf'), { status: 404 });
    expect((await get()).status).toBe(404);
    state.listError = Object.assign(new Error('down'), { status: 502 });
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('300');
  });
});
