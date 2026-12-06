'use client';

import { useEffect, useLayoutEffect } from 'react';
import { runAbHead } from '@/lib/abTesting/headScript';
import {
  AB_STYLE_ELEMENT_ID,
  readAbPayloadFromDocument,
  type AbStorefrontPayload,
  type AbWindowState,
} from '@/lib/abTesting/payload';
import { dropAbExposure, recordAbExposure, sendAbEventOnce } from '@/lib/abTesting/exposure';
import { createAbHelper, runAbExperimentJs } from '@/lib/abTesting/helperApi';
import { abNavigation } from '@/lib/abTesting/navigation';

declare global {
  interface Window {
    __msab?: AbWindowState;
  }
}

/** Delay of the "targeted section is missing" check after hydration. */
export const AB_TARGET_CHECK_MS = 3000;

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function payloadFor(experimentId: string): AbStorefrontPayload | null {
  const payload = readAbPayloadFromDocument();
  return payload && payload.id === experimentId ? payload : null;
}

function stateFor(experimentId: string): AbWindowState | null {
  const state = window.__msab;
  return state && state.id === experimentId ? state : null;
}

/**
 * While experiment JS has run on this page, an internal link is followed as
 * a full document load, so nothing the code did (listeners, timers, changed
 * nodes) can reach the cart, the checkout or the account pages.
 */
function hardNavigationOnClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target as Element | null;
  const anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
  if (!(anchor instanceof HTMLAnchorElement)) return;
  if (anchor.hasAttribute('download')) return;
  const frame = anchor.getAttribute('target');
  if (frame && frame !== '_self') return;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return;
  }
  if (url.origin !== window.location.origin) return;
  // Same page (variant parameter, hash): nothing to protect.
  if (url.pathname === window.location.pathname) return;
  event.preventDefault();
  abNavigation.assign(url.href);
}

/**
 * Client side of an experiment; renders nothing.
 *
 * Layout effect (before paint): on a client navigation the inline script did
 * not run, so the same source is run here; leaving the page removes the
 * style and the window state.
 * Effect (after hydration): exposure entry + `visitor` beacon for a counted
 * visitor, the experiment JS for variant B, and the missing-section check.
 */
export function AbExperimentRuntime({ experimentId }: { experimentId: string }) {
  useIsomorphicLayoutEffect(() => {
    const payload = payloadFor(experimentId);
    if (!payload) return;
    if (!stateFor(experimentId)) runAbHead(payload);
    return () => {
      const style = document.getElementById(AB_STYLE_ELEMENT_ID);
      if (style && style.getAttribute('data-msab') === experimentId) style.remove();
      if (stateFor(experimentId)) delete window.__msab;
    };
  }, [experimentId]);

  useEffect(() => {
    const payload = payloadFor(experimentId);
    const state = stateFor(experimentId);
    if (!payload || !state) return;
    const { slug, product_id: productId } = payload;
    const counted = state.c === 1 && payload.preview !== true;

    if (counted) {
      recordAbExposure(slug, experimentId, state.v, productId);
      sendAbEventOnce(slug, experimentId, 'visitor');
    } else if (payload.consent === 'analytics' && payload.preview !== true) {
      // Statistics consent is required and not (or no longer) given: this
      // browser is not followed into the cart and the checkout either.
      dropAbExposure(slug, experimentId);
    }

    let engine: ReturnType<typeof createAbHelper> | null = null;
    const path = window.location.pathname;
    if (state.v === 'B' && payload.js) {
      const reportJsError = () => {
        if (counted) sendAbEventOnce(slug, experimentId, 'js_error');
      };
      engine = createAbHelper({ experimentId, productId, onError: reportJsError });
      document.addEventListener('click', hardNavigationOnClick, true);
      // Platform code that leaves through the router (buy now, the
      // designer) asks this flag and loads the destination as a document.
      abNavigation.jsActive = true;
      if (!runAbExperimentJs(payload.js, engine.api)) reportJsError();
    }

    const timer = window.setTimeout(() => {
      if (!counted) return;
      const absent = (selector: string): boolean => {
        try {
          return document.querySelector(selector) === null;
        } catch {
          return false;
        }
      };
      // A section id names one section, so each id target must exist. A
      // section key names a kind of section, and code written for several
      // templates lists alternative keys (the ready snippets do): the key
      // targets are missing only when none of them is on the page.
      const keyTargets = payload.targets.filter((t) => t.startsWith('[data-section-key'));
      const otherTargets = payload.targets.filter((t) => !t.startsWith('[data-section-key'));
      const missing = otherTargets.some(absent) || (keyTargets.length > 0 && keyTargets.every(absent));
      if (missing) sendAbEventOnce(slug, experimentId, 'target_missing');
    }, AB_TARGET_CHECK_MS);

    return () => {
      window.clearTimeout(timer);
      if (!engine) return;
      engine.destroy();
      abNavigation.jsActive = false;
      document.removeEventListener('click', hardNavigationOnClick, true);
      // A navigation the click handler did not see (router.push): load the
      // destination as a clean document. Same path = still this page (dev
      // double mount, a variant change), nothing to do.
      window.setTimeout(() => {
        if (window.location.pathname !== path) abNavigation.reload();
      }, 0);
    };
  }, [experimentId]);

  return null;
}
