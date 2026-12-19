// Keeps the consent banner's buttons reachable.
//
// A third-party widget pasted by the store owner (chat bubble, review badge)
// usually appends itself to <body> with the highest possible z-index, so no
// z-index of ours can win, and its greeting bubble can land exactly on
// "Accept all" / "Reject all". While the banner is visible we therefore test
// what a tap on each button would hit; anything that is not ours is put on
// hold (hidden) until the banner goes away.
//
// Small widgets only: a foreign full-screen layer is never hidden (see
// foreignRoot).
//
// Ours = rendered by this React app: the storefront itself and every overlay
// it portals to <body> (cart drawer, mobile menu, dialogs). Those are opened
// by the visitor and stay above the banner on purpose, so they are never
// touched. React tags each DOM node it owns with a `__reactFiber$<id>` key
// whose id is unique per React copy; a widget that ships its own React has
// another id. If the key cannot be found (a future React), nothing is held.
//
// Content of an inline embed-code section sits inside our tree but is not
// ours: the embed root carries EMBED_ROOT_ATTR.

/** Marks the container an inline embed-code section injects owner HTML into. */
export const EMBED_ROOT_ATTR = 'data-ms-owner-embed';
/** Set on a foreign element while it is hidden for the banner. */
export const HOLD_ATTR = 'data-ms-consent-hold';
/** Rule the banner renders; `display` so nothing inside can opt out. */
export const HOLD_CSS = `[${HOLD_ATTR}]{display:none!important}`;

/** Inline style of a held element before it was forced hidden. */
const INLINE_ATTR = 'data-ms-consent-hold-style';
const FIBER_PREFIX = '__reactFiber$';
const BUTTON_SELECTOR = '[data-consent-action]';
// A widget can show a second layer once its first one is gone.
const MAX_PASSES = 4;
const INTERVAL_MS = 400;
// A layer covering at least this share of the viewport counts as full-screen.
const FULL_SCREEN_SHARE = 0.5;

function fiberKey(el: Element): string | null {
  for (const key of Object.keys(el)) if (key.startsWith(FIBER_PREFIX)) return key;
  return null;
}

/**
 * The outermost foreign ancestor of `hit` (or `hit` itself), or null when
 * `hit` belongs to this app or is a full-screen layer.
 *
 * Full-screen layers are left alone: a foreign modal (3-D Secure challenge,
 * payment sheet, a chat the visitor opened) is something the visitor is in
 * the middle of, and hiding it could break a payment. A full-screen wrapper
 * that lets taps through (`pointer-events: none`) is no modal: the walk goes
 * on past it and the small element inside is returned.
 *
 * Accepted: a small foreign popup the visitor opened is hidden as well while
 * it lies on a button, until the banner is answered.
 */
export function foreignRoot(hit: Element, ownKey: string): Element | null {
  const viewport = window.innerWidth * window.innerHeight;
  let top: Element | null = null;
  for (let el: Element | null = hit; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.hasAttribute(EMBED_ROOT_ATTR)) return top;
    if (ownKey in el) return null;
    const rect = el.getBoundingClientRect();
    if (viewport > 0 && rect.width * rect.height >= viewport * FULL_SCREEN_SHARE) {
      if (getComputedStyle(el).pointerEvents !== 'none') return null;
      continue;
    }
    top = el;
  }
  return top;
}

/** Points a finger could land on: a 3x3 grid just inside the button. */
function samplePoints(rect: DOMRect): Array<[number, number]> {
  const xs = [rect.left + 2, rect.left + rect.width / 2, rect.right - 2];
  const ys = [rect.top + 2, rect.top + rect.height / 2, rect.bottom - 2];
  return xs.flatMap((x) => ys.map((y): [number, number] => [x, y]));
}

function hold(root: Element): void {
  root.setAttribute(HOLD_ATTR, '');
  // An inline `display: ... !important` on the widget beats the rule.
  if (root instanceof HTMLElement && getComputedStyle(root).display !== 'none') {
    root.setAttribute(INLINE_ATTR, root.style.cssText);
    root.style.setProperty('display', 'none', 'important');
  }
}

function release(root: Element): void {
  root.removeAttribute(HOLD_ATTR);
  const before = root.getAttribute(INLINE_ATTR);
  if (before !== null && root instanceof HTMLElement) {
    root.style.cssText = before;
    root.removeAttribute(INLINE_ATTR);
  }
}

/** One check: holds every foreign element found over a banner button. */
export function shieldBannerOnce(banner: HTMLElement, held: Set<Element>): void {
  const ownKey = fiberKey(banner);
  if (!ownKey || typeof document.elementFromPoint !== 'function') return;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let found = false;
    for (const button of banner.querySelectorAll<HTMLElement>(BUTTON_SELECTOR)) {
      const rect = button.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      for (const [x, y] of samplePoints(rect)) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || banner.contains(hit)) continue;
        const root = foreignRoot(hit, ownKey);
        if (!root || held.has(root)) continue;
        hold(root);
        held.add(root);
        found = true;
      }
    }
    if (!found) return;
  }
}

/**
 * Watches while the banner is mounted. `isActive` is false while the banner
 * is invisible behind the settings dialog. Returns the cleanup, which gives
 * every held element back.
 */
export function startBannerShield(banner: HTMLElement, isActive: () => boolean): () => void {
  const held = new Set<Element>();
  const check = () => {
    if (!document.hidden && isActive()) shieldBannerOnce(banner, held);
  };
  check();
  const timer = window.setInterval(check, INTERVAL_MS);
  return () => {
    window.clearInterval(timer);
    for (const el of held) release(el);
    held.clear();
  };
}
