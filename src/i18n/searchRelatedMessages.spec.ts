import { describe, expect, it } from 'vitest';
import ar from './messages/ar.json';
import de from './messages/de.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import ku from './messages/ku.json';
import sv from './messages/sv.json';
import tr from './messages/tr.json';

// Smart search "related products": every storefront language has the four
// texts, and the notice keeps exactly one `{query}` slot.

const ALL = { ar, de, en, fr, ku, sv, tr } as Record<string, { smartSearch: Record<string, string> }>;
const KEYS = ['relatedHeading', 'relatedHint', 'nearOnly', 'relatedBadge'] as const;

describe('smart search related texts', () => {
  for (const [locale, messages] of Object.entries(ALL)) {
    it(locale, () => {
      const texts = messages.smartSearch;
      for (const key of KEYS) {
        expect(typeof texts[key]).toBe('string');
        expect(texts[key]!.trim()).not.toBe('');
        if (locale !== 'en') expect(texts[key]).not.toBe(en.smartSearch[key]);
      }
      expect(texts.nearOnly!.split('{query}')).toHaveLength(2);
      for (const key of ['relatedHeading', 'relatedHint', 'relatedBadge'] as const) expect(texts[key]).not.toContain('{');
    });
  }
});
