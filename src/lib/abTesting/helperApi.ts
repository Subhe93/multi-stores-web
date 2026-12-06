// A/B experiments (M181): the helper handed to experiment JS as `ab`
// (contract section 7), with the engine that re-applies a change when React
// re-renders the targeted nodes.
//
// ONE MutationObserver on <body> (childList, subtree, characterData, plus
// the attributes named by `setAttr`), coalesced per animation frame. Loop
// protection: the records produced by the callbacks themselves are discarded
// (`takeRecords`), helpers skip no-op writes, and there are two budgets:
// re-applies per element, and applies per page view after the first run of
// a registration (a first apply on an element that appeared later counts
// too, so code that keeps adding matches cannot grow the page for ever). An
// exhausted budget stops the engine for that registration (or entirely) and
// reports one error. Pure DOM code, no React.

import { abSectionSelector } from '@multi-stores/core/ab-testing';

/** Most re-applies of one registration on one element. */
export const AB_REAPPLY_PER_ELEMENT = 50;
/** Most applies of all registrations after their first run, per page view. */
export const AB_REAPPLY_PER_PAGE = 500;
/** Nodes that show the price: the helpers refuse to change them. */
export const AB_PRICE_SELECTOR = '[data-product-price],[data-section-key="product-price"]';

export type AbHelperErrorReason = 'callback' | 'budget_element' | 'budget_page';

export interface AbHelper {
  readonly variant: 'B';
  readonly experimentId: string;
  readonly productId: string;
  /** Aborted when the visitor leaves the page. */
  readonly signal: AbortSignal;
  /** uuid -> `[data-section-id="..."]`, anything else -> `[data-section-key="..."]`. */
  section(idOrKey: string): string;
  /** Runs `fn` for every match now and again after a re-render of a match. */
  apply(selector: string, fn: (el: Element) => void): void;
  setText(selector: string, text: string): void;
  setAttr(selector: string, name: string, value: string): void;
  /** Moves the first match before the reference; same parent only. */
  moveBefore(selector: string, beforeSelector: string): void;
  onCleanup(fn: () => void): void;
}

export interface AbHelperEngine {
  api: AbHelper;
  /** Handles pending mutations now (the frame callback calls it; tests too). */
  flush(): void;
  /** Stops the observer, aborts the signal and runs the cleanups. */
  destroy(): void;
}

export interface AbHelperOptions {
  experimentId: string;
  productId: string;
  /** Called at most once per engine: a callback threw or a budget ran out. */
  onError?: (reason: AbHelperErrorReason) => void;
  doc?: Document;
}

interface Registration {
  selector: string;
  fn: (el: Element) => void;
  /** Also re-run when the children of the match's parent change (moves). */
  watchParent: boolean;
  /** `setAttr`: the attribute whose outside changes re-run the callback. */
  attr: string | null;
  applied: WeakMap<Element, number>;
  stopped: boolean;
}

function warn(message: string): void {
  try {
    console.warn(`[ab] ${message}`);
  } catch {
    // No console.
  }
}

/** True for a price node, a node inside one, or (when asked) a node holding one. */
export function abIsPriceNode(el: Element, includeAncestors = false): boolean {
  try {
    if (el.closest(AB_PRICE_SELECTOR)) return true;
    return includeAncestors && el.querySelector(AB_PRICE_SELECTOR) !== null;
  } catch {
    return false;
  }
}

export function createAbHelper(options: AbHelperOptions): AbHelperEngine {
  const doc = options.doc ?? document;
  const view = doc.defaultView;
  const registrations: Registration[] = [];
  /** Attribute names the observer watches (registered through `setAttr`). */
  const watchedAttrs = new Set<string>();
  let observedAttrs = 0;
  const cleanups: Array<() => void> = [];
  const controller = new AbortController();
  let observer: MutationObserver | null = null;
  let pending: MutationRecord[] = [];
  let frame: number | null = null;
  let frameIsTimeout = false;
  let pageReapplies = 0;
  let destroyed = false;
  let errorReported = false;
  let running = false;
  /** The page budget ran out: the observer is never started again. */
  let stoppedForGood = false;

  const reportError = (reason: AbHelperErrorReason) => {
    if (errorReported) return;
    errorReported = true;
    try {
      options.onError?.(reason);
    } catch {
      // The reporter must not break the page.
    }
  };

  const stopObserving = () => {
    if (frame !== null) {
      if (frameIsTimeout) clearTimeout(frame);
      else view?.cancelAnimationFrame?.(frame);
      frame = null;
    }
    observer?.disconnect();
    observer = null;
    pending = [];
  };

  const select = (selector: string): Element[] => {
    try {
      return Array.from(doc.querySelectorAll(selector));
    } catch {
      return [];
    }
  };

  const touched = (reg: Registration, el: Element, records: MutationRecord[] | null): boolean => {
    // null: too many records to inspect, treat every match as changed.
    if (records === null) return true;
    for (const record of records) {
      const target = record.target;
      if (record.type === 'attributes') {
        // Only the attribute a setAttr registration owns, on its own match.
        if (reg.attr !== null && target === el && (record.attributeName ?? '').toLowerCase() === reg.attr.toLowerCase()) {
          return true;
        }
        continue;
      }
      if (el === target || el.contains(target)) return true;
      if (reg.watchParent && target === el.parentNode) return true;
    }
    return false;
  };

  /** Runs one registration. `records`: undefined = first run, else the mutations to react to. */
  const run = (reg: Registration, records?: MutationRecord[] | null) => {
    if (reg.stopped || destroyed) return;
    for (const el of select(reg.selector)) {
      const count = reg.applied.get(el);
      if (count !== undefined) {
        if (records === undefined || !touched(reg, el, records)) continue;
        if (count >= AB_REAPPLY_PER_ELEMENT) {
          reg.stopped = true;
          reportError('budget_element');
          return;
        }
      }
      // Everything after the first run of a registration is charged to the
      // page budget, a first apply on a newly found element included.
      if (records !== undefined) {
        if (pageReapplies >= AB_REAPPLY_PER_PAGE) {
          for (const other of registrations) other.stopped = true;
          stoppedForGood = true;
          stopObserving();
          reportError('budget_page');
          return;
        }
        pageReapplies += 1;
      }
      reg.applied.set(el, count === undefined ? 0 : count + 1);
      try {
        reg.fn(el);
      } catch {
        reg.stopped = true;
        reportError('callback');
        return;
      }
    }
  };

  const flush = () => {
    frame = null;
    if (destroyed || !observer || running) return;
    const records = pending.concat(observer.takeRecords());
    pending = [];
    if (records.length === 0) return;
    running = true;
    try {
      const inspect = records.length > 500 ? null : records;
      for (const reg of registrations) run(reg, inspect);
    } finally {
      running = false;
      // Whatever the callbacks changed themselves is not a re-render.
      observer?.takeRecords();
    }
  };

  const schedule = () => {
    if (frame !== null || destroyed) return;
    if (view && typeof view.requestAnimationFrame === 'function') {
      frameIsTimeout = false;
      frame = view.requestAnimationFrame(flush);
    } else {
      frameIsTimeout = true;
      frame = setTimeout(flush, 16) as unknown as number;
    }
  };

  const observe = () => {
    if (destroyed || stoppedForGood || !doc.body || typeof MutationObserver !== 'function') return;
    if (observer && observedAttrs === watchedAttrs.size) return;
    if (!observer) {
      observer = new MutationObserver((records) => {
        if (running) return;
        pending = pending.concat(records);
        schedule();
      });
    }
    // Observing the same node again replaces the options (a later setAttr
    // adds its attribute name to the filter).
    observedAttrs = watchedAttrs.size;
    observer.observe(doc.body, {
      childList: true,
      subtree: true,
      characterData: true,
      ...(watchedAttrs.size > 0 ? { attributes: true, attributeFilter: Array.from(watchedAttrs) } : null),
    });
  };

  const register = (
    selector: string,
    fn: (el: Element) => void,
    watchParent = false,
    attr: string | null = null,
  ) => {
    if (destroyed || typeof selector !== 'string' || typeof fn !== 'function') return;
    const reg: Registration = { selector, fn, watchParent, attr, applied: new WeakMap(), stopped: false };
    if (attr !== null) {
      watchedAttrs.add(attr);
      watchedAttrs.add(attr.toLowerCase());
    }
    registrations.push(reg);
    // Mutations seen so far belong to earlier registrations.
    const before = observer ? observer.takeRecords() : [];
    if (before.length > 0) {
      pending = pending.concat(before);
      schedule();
    }
    running = true;
    try {
      run(reg);
    } finally {
      running = false;
      observer?.takeRecords();
    }
    observe();
  };

  const api: AbHelper = {
    variant: 'B',
    experimentId: options.experimentId,
    productId: options.productId,
    signal: controller.signal,
    section: (idOrKey) => abSectionSelector(String(idOrKey)),
    apply: (selector, fn) => register(selector, fn),
    setText: (selector, text) => {
      const value = String(text);
      register(selector, (el) => {
        // A node that is or holds the price keeps its text.
        if (abIsPriceNode(el, true)) {
          warn('setText refused: experiment code must not change the displayed price');
          return;
        }
        const only = el.childNodes.length === 1 ? el.firstChild : null;
        if (only && only.nodeType === 3) {
          // Keep React's own text node: its next update is then visible to
          // the observer and the text is set again.
          if (only.nodeValue !== value) only.nodeValue = value;
        } else if (el.textContent !== value) {
          el.textContent = value;
        }
      });
    },
    setAttr: (selector, name, value) => {
      const attr = String(name);
      const next = String(value);
      if (/^on/i.test(attr)) {
        warn(`setAttr refused: "${attr}" is an event handler attribute`);
        return;
      }
      register(selector, (el) => {
        if (abIsPriceNode(el)) {
          warn('setAttr refused: experiment code must not change the displayed price');
          return;
        }
        if (el.getAttribute(attr) !== next) el.setAttribute(attr, next);
      }, false, attr);
    },
    moveBefore: (selector, beforeSelector) => {
      register(
        selector,
        (el) => {
          // Only the first match moves.
          if (select(selector)[0] !== el) return;
          const ref = select(beforeSelector)[0];
          if (!ref || ref === el) return;
          const parent = el.parentNode;
          // Same parent only: React's parent / child bookkeeping stays valid.
          if (!parent || ref.parentNode !== parent) {
            warn('moveBefore refused: the two elements do not share a parent');
            return;
          }
          if (abIsPriceNode(el)) {
            warn('moveBefore refused: experiment code must not change the displayed price');
            return;
          }
          if (el.nextSibling !== ref) parent.insertBefore(el, ref);
        },
        true,
      );
    },
    onCleanup: (fn) => {
      if (typeof fn === 'function') cleanups.push(fn);
    },
  };

  return {
    api: Object.freeze(api),
    flush,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      stopObserving();
      controller.abort();
      for (const fn of cleanups.splice(0)) {
        try {
          fn();
        } catch {
          // A failing cleanup must not stop the others.
        }
      }
    },
  };
}

/**
 * Runs the JS box as the body of `function (ab) { ... }`. Returns false when
 * it threw synchronously (the caller reports one `js_error`).
 */
export function runAbExperimentJs(js: string, api: AbHelper): boolean {
  try {
    new Function('ab', js)(api);
    return true;
  } catch (err) {
    warn(`experiment code failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
