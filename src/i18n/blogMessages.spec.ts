import { describe, expect, it } from 'vitest';
import ar from './messages/ar.json';
import de from './messages/de.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import ku from './messages/ku.json';
import sv from './messages/sv.json';
import tr from './messages/tr.json';

// M184: the blog messages exist in all seven storefront locales, with the
// same ICU arguments as English and a real translation (not English copy).

const LOCALES: Record<string, Record<string, unknown>> = { ar, de, en, fr, ku, sv, tr };

function flatten(node: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') out[key] = v;
      else Object.assign(out, flatten(v, key));
    }
  }
  return out;
}

const args = (s: string) => Array.from(new Set([...s.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]))).sort();

const enBlog = { ...flatten(en.blog, 'blog'), ...flatten((en.sections as Record<string, unknown>).latestPosts, 'sections.latestPosts') };

describe('blog messages', () => {
  it('english has the namespace', () => {
    expect(Object.keys(enBlog).length).toBeGreaterThan(40);
  });

  for (const [locale, messages] of Object.entries(LOCALES)) {
    it(`${locale}: every key, non-empty, same ICU arguments`, () => {
      const own = {
        ...flatten(messages.blog, 'blog'),
        ...flatten((messages.sections as Record<string, unknown>)?.latestPosts, 'sections.latestPosts'),
      };
      expect(Object.keys(own).sort()).toEqual(Object.keys(enBlog).sort());
      for (const [key, value] of Object.entries(own)) {
        expect(value.trim(), `${locale}: ${key}`).not.toBe('');
        expect(args(value), `${locale}: ${key}`).toEqual(args(enBlog[key]!));
      }
    });
  }

  it('the other locales are translated (most strings differ from English)', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      if (locale === 'en') continue;
      const own = flatten(messages.blog, 'blog');
      const same = Object.entries(own).filter(([k, v]) => v === enBlog[k]).length;
      expect(same, locale).toBeLessThan(Object.keys(own).length / 4);
    }
  });
});
