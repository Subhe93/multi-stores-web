import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { EMBED_ROOT_ATTR, HOLD_ATTR, foreignRoot, shieldBannerOnce, startBannerShield } from './bannerShield';

// jsdom has no layout: rects and elementFromPoint are stubbed per test.
const RECT = { left: 10, top: 300, right: 110, bottom: 344, width: 100, height: 44, x: 10, y: 300, toJSON: () => ({}) } as DOMRect;
const SMALL = { ...RECT, width: 280, height: 58 } as DOMRect;
const FULL = { ...RECT, left: 0, top: 0, width: 390, height: 800 } as DOMRect;

function Banner() {
  return (
    <div data-testid="banner">
      <button data-consent-action="accept_all">Accept</button>
      {createPortal(<div data-testid="own-overlay"><p data-testid="own-overlay-text">cart</p></div>, document.body)}
      <div {...{ [EMBED_ROOT_ATTR]: '' }} data-testid="embed" />
    </div>
  );
}

function ownKeyOf(el: Element): string {
  return Object.keys(el).find((k) => k.startsWith('__reactFiber$'))!;
}

function foreignWidget(): { root: HTMLElement; bubble: HTMLElement } {
  const root = document.createElement('div');
  root.id = 'chat-app';
  const bubble = document.createElement('p');
  root.appendChild(bubble);
  document.body.appendChild(root);
  root.getBoundingClientRect = () => ({ ...RECT, width: 0, height: 0 }) as DOMRect;
  bubble.getBoundingClientRect = () => SMALL;
  return { root, bubble };
}

let banner: HTMLElement;
let hitTarget: Element | null;

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  const view = render(<Banner />);
  banner = view.getByTestId('banner');
  banner.querySelector('button')!.getBoundingClientRect = () => RECT;
  hitTarget = null;
  document.elementFromPoint = vi.fn(() => hitTarget);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('foreignRoot', () => {
  it('returns the body-level root of a foreign widget', () => {
    const { root, bubble } = foreignWidget();
    expect(foreignRoot(bubble, ownKeyOf(banner))).toBe(root);
  });

  it('returns null for the storefront and for an overlay it portals to <body>', () => {
    const key = ownKeyOf(banner);
    expect(foreignRoot(banner.querySelector('button')!, key)).toBeNull();
    expect(foreignRoot(document.querySelector('[data-testid=own-overlay-text]')!, key)).toBeNull();
  });

  it('treats content of an inline embed as foreign, but never the embed root itself', () => {
    const key = ownKeyOf(banner);
    const embed = document.querySelector('[data-testid=embed]')!;
    const widget = document.createElement('div');
    const inner = document.createElement('span');
    widget.appendChild(inner);
    embed.appendChild(widget);
    expect(foreignRoot(inner, key)).toBe(widget);
    expect(foreignRoot(embed, key)).toBeNull();
  });

  it('leaves a foreign full-screen layer alone (payment challenge, open chat)', () => {
    const { root, bubble } = foreignWidget();
    root.getBoundingClientRect = () => FULL;
    expect(foreignRoot(bubble, ownKeyOf(banner))).toBeNull();
  });

  it('goes past a full-screen wrapper that lets taps through and returns the bubble', () => {
    const { root, bubble } = foreignWidget();
    root.getBoundingClientRect = () => FULL;
    root.style.pointerEvents = 'none';
    expect(foreignRoot(bubble, ownKeyOf(banner))).toBe(bubble);
  });
});

describe('shieldBannerOnce', () => {
  it('forces an element hidden when its inline style beats the rule, and restores it', () => {
    const { root, bubble } = foreignWidget();
    root.style.cssText = 'color: red;';
    hitTarget = bubble;
    const stop = startBannerShield(banner, () => true);
    // jsdom has no HOLD_CSS rule loaded, so the element still computes as shown.
    expect(root.style.getPropertyValue('display')).toBe('none');
    expect(root.style.getPropertyPriority('display')).toBe('important');
    stop();
    expect(root.style.cssText).toBe('color: red;');
    expect(root.attributes.length).toBe(2); // id + style
  });

  it('holds a foreign element sitting on a button', () => {
    const { root, bubble } = foreignWidget();
    hitTarget = bubble;
    const held = new Set<Element>();
    shieldBannerOnce(banner, held);
    expect(root.hasAttribute(HOLD_ATTR)).toBe(true);
    expect(held.has(root)).toBe(true);
  });

  it('does nothing when the button itself, or an own overlay, is hit', () => {
    const held = new Set<Element>();
    hitTarget = banner.querySelector('button');
    shieldBannerOnce(banner, held);
    hitTarget = document.querySelector('[data-testid=own-overlay-text]');
    shieldBannerOnce(banner, held);
    expect(held.size).toBe(0);
    expect(document.querySelector(`[${HOLD_ATTR}]`)).toBeNull();
  });

  it('does nothing when the React key cannot be found', () => {
    const { root, bubble } = foreignWidget();
    hitTarget = bubble;
    const plain = document.createElement('div');
    plain.innerHTML = '<button data-consent-action="accept_all"></button>';
    document.body.appendChild(plain);
    shieldBannerOnce(plain, new Set());
    expect(root.hasAttribute(HOLD_ATTR)).toBe(false);
  });
});

describe('startBannerShield', () => {
  it('catches a widget that appears later, skips while inactive, and gives everything back', () => {
    vi.useFakeTimers();
    let active = false;
    const stop = startBannerShield(banner, () => active);
    const { root, bubble } = foreignWidget();
    hitTarget = bubble;
    vi.advanceTimersByTime(1000);
    expect(root.hasAttribute(HOLD_ATTR)).toBe(false);
    active = true;
    vi.advanceTimersByTime(500);
    expect(root.hasAttribute(HOLD_ATTR)).toBe(true);
    stop();
    expect(root.hasAttribute(HOLD_ATTR)).toBe(false);
  });
});
