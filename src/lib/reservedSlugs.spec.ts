import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROOT_PAGE_RESERVED_SLUGS } from './reservedSlugs';

// M184 (BLOG-DESIGN 4.9): the web's reserved root page slugs must all be
// reserved by the API too, else the API lets an owner create a page the
// storefront can never serve. The API repo is a sibling checkout; without it
// the parity case is skipped, never silently passed.

const here = dirname(fileURLToPath(import.meta.url));
const API_FILE = resolve(here, '../../../multi-stores-api/src/common/slug/wp-slug.ts');

describe('reserved root page slugs', () => {
  it('reserves the blog routes', () => {
    expect(ROOT_PAGE_RESERVED_SLUGS.has('blog')).toBe(true);
    expect(ROOT_PAGE_RESERVED_SLUGS.has('products')).toBe(true);
  });

  it.skipIf(!existsSync(API_FILE))('every web slug is reserved by the API list', () => {
    const src = readFileSync(API_FILE, 'utf8');
    const block = src.match(/ROOT_ROUTE_RESERVED_SLUGS[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/);
    expect(block).not.toBeNull();
    // Comments may hold apostrophes: only the quoted entries count.
    const entries = block![1].replace(/\/\/.*$/gm, '');
    const api = new Set([...entries.matchAll(/'([^']+)'/g)].map((m) => m[1]));
    for (const slug of ROOT_PAGE_RESERVED_SLUGS) expect(api.has(slug), slug).toBe(true);
  });
});
