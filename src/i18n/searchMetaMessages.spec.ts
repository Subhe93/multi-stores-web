import { describe, expect, it } from 'vitest';
import ar from './messages/ar.json';
import de from './messages/de.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import ku from './messages/ku.json';
import sv from './messages/sv.json';
import tr from './messages/tr.json';

// Smart search line: every storefront language has its three texts, and the
// two that carry the query keep exactly one `{query}` slot.

const ALL = { ar, de, en, fr, ku, sv, tr } as Record<string, { listing: Record<string, string> }>;

describe('smart search line texts', () => {
  for (const [locale, messages] of Object.entries(ALL)) {
    it(locale, () => {
      const { searchCorrected, searchRelaxed, searchDidYouMean } = messages.listing;
      for (const text of [searchCorrected, searchDidYouMean]) {
        expect(text.split('{query}')).toHaveLength(2);
      }
      expect(searchRelaxed.trim()).not.toBe('');
      expect(searchRelaxed).not.toContain('{');
      if (locale !== 'en') {
        expect(searchCorrected).not.toBe(en.listing.searchCorrected);
        expect(searchRelaxed).not.toBe(en.listing.searchRelaxed);
        expect(searchDidYouMean).not.toBe(en.listing.searchDidYouMean);
      }
    });
  }
});
