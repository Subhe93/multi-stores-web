import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import ar from './messages/ar.json';
import de from './messages/de.json';
import en from './messages/en.json';
import fr from './messages/fr.json';
import ku from './messages/ku.json';
import sv from './messages/sv.json';
import tr from './messages/tr.json';

// Goods look of the focused product page and the legal line at checkout:
// the messages exist in every locale file, and the legal line takes its
// three parts as plain strings (`t`) or as React nodes (`t.rich`).
const LOCALES = { ar, de, en, fr, ku, sv, tr };
const PARTS = { terms: 'legalTerms', returns: 'legalReturns', privacy: 'legalPrivacy' } as const;

describe('goods look and checkout legal line messages', () => {
  for (const [locale, messages] of Object.entries(LOCALES)) {
    const t = createTranslator({ locale, messages: messages as typeof en });

    it(`${locale}: every key is a non-empty text`, () => {
      const { stepProduct, personalise } = messages.focused;
      const { legalTerms, legalReturns, legalPrivacy, personalisedNotice } = messages.checkout;
      for (const value of [stepProduct, personalise, legalTerms, legalReturns, legalPrivacy, personalisedNotice]) {
        expect(value.trim()).not.toBe('');
        expect(value).not.toMatch(/[{}<>]/);
      }
      expect(messages.checkout.legalLine.match(/\{[^}]*\}/g)!.sort()).toEqual(['{privacy}', '{returns}', '{terms}']);
    });

    it(`${locale}: the legal line formats with plain and with rich values`, () => {
      const plain = Object.fromEntries(Object.entries(PARTS).map(([k, key]) => [k, t(`checkout.${key}`)])) as Record<keyof typeof PARTS, string>;
      const text = t('checkout.legalLine', plain);
      for (const label of Object.values(plain)) expect(text).toContain(label);
      expect(text).not.toMatch(/[{}]/);

      // next-intl types only strings, numbers and dates as arguments; nodes
      // pass through `t.rich` at run time, hence the cast.
      const nodes = Object.fromEntries(
        Object.entries(plain).map(([k, label]) => [k, createElement('a', { key: k, href: `/legal/${k}` }, label)]),
      ) as unknown as Record<keyof typeof PARTS, string>;
      const html = renderToStaticMarkup(createElement('p', null, t.rich('checkout.legalLine', nodes) as ReactNode));
      for (const [k, label] of Object.entries(plain)) expect(html).toContain(`<a href="/legal/${k}">${label}</a>`);
      expect(html.replace(/<[^>]+>/g, '')).toBe(text);
    });
  }
});
