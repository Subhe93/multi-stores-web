import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abVariant } from '@multi-stores/core/ab-testing';
import { runAbHead } from '@/lib/abTesting/headScript';
import { serializeAbPayload, type AbStorefrontPayload, type AbWindowState } from '@/lib/abTesting/payload';
import { readAbExposures, recordAbExposure } from '@/lib/abTesting/exposure';
import { AB_TARGET_CHECK_MS, AbExperimentRuntime } from './AbExperimentRuntime.client';

// Client side of an experiment (M181): the client-navigation path applies
// the style before paint, leaving removes it, a counted visitor is recorded
// and reported once, a preview / bot never is, experiment JS runs for B only
// and the next page is then a clean document.

vi.mock('@/lib/api', () => ({ API_URL: 'https://api.example.com/api' }));
const nav = vi.hoisted(() => ({ jsActive: false, assign: vi.fn(), reload: vi.fn() }));
vi.mock('@/lib/abTesting/navigation', () => ({ abNavigation: nav }));

const ID = '11111111-2222-4333-8444-555555555555';
const PRODUCT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CSS = '[data-section-key="product-buy"]{--store-primary:#E11D48}';
const PRODUCT_PATH = '/products/sample';

const payload = (extra: Partial<AbStorefrontPayload> = {}): AbStorefrontPayload => ({
  v: 1,
  id: ID,
  product_id: PRODUCT_ID,
  split_b: 50,
  css: CSS,
  js: '',
  targets: [],
  consent: 'none',
  consent_pv: 0,
  slug: 'demo',
  ...extra,
});

function vidFor(variant: 'A' | 'B'): string {
  for (let i = 0; i < 5000; i++) {
    const vid = `visitor-${String(i).padStart(14, '0')}`;
    if (abVariant(vid, ID, 50) === variant) return vid;
  }
  throw new Error('no id found');
}

const win = window as unknown as { __msab?: AbWindowState; __ran?: number; __cleaned?: number };
const style = () => document.getElementById('msab-css');
let fetchMock: ReturnType<typeof vi.fn>;
const events = () => fetchMock.mock.calls.map((call) => JSON.parse((call[1] as RequestInit).body as string).event as string);
const flushPromises = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};

/** The page as the server sends it: the data element, then the runtime. */
function embed(p: AbStorefrontPayload) {
  document.getElementById('msab-data')?.remove();
  const el = document.createElement('script');
  el.id = 'msab-data';
  el.type = 'application/json';
  el.textContent = serializeAbPayload(p);
  document.body.appendChild(el);
}

function visit(p: AbStorefrontPayload, variant: 'A' | 'B' | null = 'B') {
  if (variant) document.cookie = `msab_vid=${vidFor(variant)}; Path=/`;
  embed(p);
  return render(<AbExperimentRuntime experimentId={p.id} />);
}

beforeEach(() => {
  for (const part of document.cookie.split('; ')) {
    const name = part.split('=')[0];
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
  window.localStorage.clear();
  delete win.__msab;
  delete win.__ran;
  delete win.__cleaned;
  style()?.remove();
  document.getElementById('msab-data')?.remove();
  window.history.replaceState({}, '', PRODUCT_PATH);
  nav.assign.mockClear();
  nav.reload.mockClear();
  fetchMock = vi.fn(async () => ({ ok: true, status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  delete (window.navigator as unknown as Record<string, unknown>).userAgent;
  delete (window.navigator as unknown as Record<string, unknown>).webdriver;
});

describe('variant and style', () => {
  it('client navigation: the inline script did not run, the style is there after the first commit', () => {
    visit(payload(), 'B');
    expect(win.__msab).toMatchObject({ id: ID, v: 'B', c: 1 });
    expect(style()?.textContent).toBe(CSS);
    expect(style()?.parentNode).toBe(document.head);
  });

  it('document load: the state of the inline script is kept as it is', () => {
    document.cookie = `msab_vid=${vidFor('B')}; Path=/`;
    runAbHead(payload());
    const before = win.__msab;
    const node = style();
    embed(payload());
    render(<AbExperimentRuntime experimentId={ID} />);
    expect(win.__msab).toBe(before);
    expect(style()).toBe(node);
    expect(document.querySelectorAll('#msab-css')).toHaveLength(1);
  });

  it('variant A: no style', () => {
    visit(payload(), 'A');
    expect(win.__msab).toMatchObject({ v: 'A', c: 1 });
    expect(style()).toBeNull();
  });

  it('leaving the page removes the style and the state', () => {
    const view = visit(payload(), 'B');
    view.unmount();
    expect(style()).toBeNull();
    expect(win.__msab).toBeUndefined();
    expect(nav.reload).not.toHaveBeenCalled();
  });

  it('renders nothing, also under a double mount', () => {
    document.cookie = `msab_vid=${vidFor('B')}; Path=/`;
    embed(payload());
    const view = render(
      <StrictMode>
        <AbExperimentRuntime experimentId={ID} />
      </StrictMode>,
    );
    expect(view.container.innerHTML).toBe('');
    expect(document.querySelectorAll('#msab-css')).toHaveLength(1);
    expect(win.__msab).toMatchObject({ id: ID, v: 'B' });
  });

  it('does nothing without the data element or with another experiment in it', () => {
    render(<AbExperimentRuntime experimentId={ID} />);
    expect(win.__msab).toBeUndefined();
    embed(payload({ id: '99999999-2222-4333-8444-555555555555' }));
    render(<AbExperimentRuntime experimentId={ID} />);
    expect(win.__msab).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('counting', () => {
  it('a counted visitor: exposure entry and one visitor beacon', async () => {
    visit(payload(), 'A');
    await flushPromises();
    expect(readAbExposures('demo')[ID]).toMatchObject({ v: 'A', p: [PRODUCT_ID], s: { visitor: 1 } });
    expect(events()).toEqual(['visitor']);
  });

  it('the same visitor on a later page view is not reported again', async () => {
    const first = visit(payload(), 'B');
    await flushPromises();
    first.unmount();
    visit(payload(), 'B');
    await flushPromises();
    expect(events()).toEqual(['visitor']);
  });

  it('a preview is never counted: no cookie, no exposure, no request', async () => {
    vi.useFakeTimers();
    visit(payload({ preview: true, targets: ['[data-section-key="missing"]'], js: 'throw new Error("x")' }), null);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await act(async () => {
      vi.advanceTimersByTime(AB_TARGET_CHECK_MS + 10);
    });
    expect(win.__msab).toEqual({ id: ID, v: 'B', c: 0 });
    expect(style()?.textContent).toBe(CSS);
    expect(document.cookie).toBe('');
    expect(window.localStorage.length).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a bot is never counted and sees A', async () => {
    Object.defineProperty(window.navigator, 'userAgent', { value: 'Googlebot/2.1', configurable: true });
    win.__ran = 0;
    visit(payload({ split_b: 99, js: 'window.__ran = 1;' }), null);
    await flushPromises();
    expect(win.__msab).toEqual({ id: ID, v: 'A', c: 0 });
    expect(win.__ran).toBe(0);
    expect(style()).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('consent required and not given: not counted, and an earlier exposure is dropped', async () => {
    recordAbExposure('demo', ID, 'B', PRODUCT_ID);
    visit(payload({ consent: 'analytics', consent_pv: 3 }), 'B');
    await flushPromises();
    expect(win.__msab).toEqual({ id: ID, v: 'A', c: 0 });
    expect(readAbExposures('demo')).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a missing target is reported once, 3 s after hydration, for either variant', async () => {
    vi.useFakeTimers();
    const present = document.createElement('div');
    present.setAttribute('data-section-key', 'product-buy');
    document.body.appendChild(present);
    visit(payload({ targets: ['[data-section-key="product-buy"]', '[data-section-id="gone"]'] }), 'A');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AB_TARGET_CHECK_MS - 10);
    });
    expect(events()).toEqual(['visitor']);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(events()).toEqual(['visitor', 'target_missing']);
    present.remove();
  });

  it('no target_missing when one of several alternative section keys is on the page', async () => {
    vi.useFakeTimers();
    const present = document.createElement('div');
    present.setAttribute('data-section-key', 'product-buy');
    document.body.appendChild(present);
    visit(payload({ targets: ['[data-section-key="product-buy"]', '[data-section-key="add-to-cart"]'] }), 'B');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AB_TARGET_CHECK_MS + 20);
    });
    expect(events()).toEqual(['visitor']);
    present.remove();
  });

  it('target_missing when no targeted section key is on the page', async () => {
    vi.useFakeTimers();
    visit(payload({ targets: ['[data-section-key="product-buy"]', '[data-section-key="add-to-cart"]'] }), 'B');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AB_TARGET_CHECK_MS + 20);
    });
    expect(events()).toEqual(['visitor', 'target_missing']);
  });

  it('no target_missing while every target is on the page, or after leaving', async () => {
    vi.useFakeTimers();
    const present = document.createElement('div');
    present.setAttribute('data-section-key', 'product-buy');
    document.body.appendChild(present);
    visit(payload({ targets: ['[data-section-key="product-buy"]'] }), 'B');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AB_TARGET_CHECK_MS + 10);
    });
    expect(events()).toEqual(['visitor']);
    present.remove();
    const view = visit(payload({ targets: ['[data-section-key="product-buy"]'] }), 'B');
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AB_TARGET_CHECK_MS + 10);
    });
    expect(events()).toEqual(['visitor']);
  });
});

describe('experiment JS', () => {
  const JS = 'window.__ran = (window.__ran || 0) + 1; ab.onCleanup(function () { window.__cleaned = 1; });';

  it('runs for variant B only', () => {
    visit(payload({ js: JS }), 'A').unmount();
    expect(win.__ran).toBeUndefined();
    visit(payload({ js: JS }), 'B');
    expect(win.__ran).toBe(1);
  });

  it('a throwing box reports js_error once and does not break the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    visit(payload({ js: 'throw new Error("x")' }), 'B');
    await flushPromises();
    // js_error leaves only after the API accepted `visitor` (it would be
    // dropped as "not exposed" otherwise).
    expect(events()).toEqual(['visitor', 'js_error']);
  });

  it('a throwing box on the first view: js_error waits for the visitor request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let release: (res: { ok: boolean; status: number }) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    visit(payload({ js: 'throw new Error("x")' }), 'B');
    await flushPromises();
    expect(events()).toEqual(['visitor']);
    release({ ok: true, status: 204 });
    await flushPromises();
    expect(events()).toEqual(['visitor', 'js_error']);
  });

  it('flags platform navigation while experiment JS is active, and only then', () => {
    expect(nav.jsActive).toBe(false);
    const css = visit(payload(), 'B');
    expect(nav.jsActive).toBe(false);
    css.unmount();
    const a = visit(payload({ js: JS }), 'A');
    expect(nav.jsActive).toBe(false);
    a.unmount();
    const b = visit(payload({ js: JS }), 'B');
    expect(nav.jsActive).toBe(true);
    b.unmount();
    expect(nav.jsActive).toBe(false);
  });

  it('leaving for another path loads the destination as a new document', async () => {
    vi.useFakeTimers();
    const view = visit(payload({ js: JS }), 'B');
    window.history.pushState({}, '', '/cart');
    view.unmount();
    expect(win.__cleaned).toBe(1);
    vi.advanceTimersByTime(1);
    expect(nav.reload).toHaveBeenCalledTimes(1);
  });

  it('an unmount on the same path (dev double mount, variant parameter) does not reload', () => {
    vi.useFakeTimers();
    const view = visit(payload({ js: JS }), 'B');
    window.history.pushState({}, '', `${PRODUCT_PATH}?variant=1`);
    view.unmount();
    vi.advanceTimersByTime(1);
    expect(nav.reload).not.toHaveBeenCalled();
  });

  it('a CSS-only experiment never reloads', () => {
    vi.useFakeTimers();
    const view = visit(payload(), 'B');
    window.history.pushState({}, '', '/checkout');
    view.unmount();
    vi.advanceTimersByTime(1);
    expect(nav.reload).not.toHaveBeenCalled();
  });

  it('internal links to another page become document navigations while the JS is active', () => {
    const view = visit(payload({ js: JS }), 'B');
    const link = (href: string, attrs: Record<string, string> = {}) => {
      const a = document.createElement('a');
      a.href = href;
      for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
      a.addEventListener('click', (e) => e.preventDefault());
      document.body.appendChild(a);
      return a;
    };
    const click = (a: HTMLAnchorElement, init: MouseEventInit = {}) =>
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));

    click(link('/cart'));
    expect(nav.assign).toHaveBeenCalledTimes(1);
    expect(nav.assign.mock.calls[0][0]).toBe(`${window.location.origin}/cart`);
    // Left alone: same page, new tab, modified click, download, other origin.
    click(link(`${PRODUCT_PATH}?variant=2`));
    click(link('/cart', { target: '_blank' }));
    click(link('/cart'), { ctrlKey: true });
    click(link('/file.pdf', { download: '' }));
    click(link('https://other.example/'));
    expect(nav.assign).toHaveBeenCalledTimes(1);

    view.unmount();
    click(link('/checkout'));
    expect(nav.assign).toHaveBeenCalledTimes(1);
    document.querySelectorAll('body > a').forEach((a) => a.remove());
  });

  it('a CSS-only experiment leaves link clicks alone', () => {
    visit(payload(), 'B');
    const a = document.createElement('a');
    a.href = '/cart';
    a.addEventListener('click', (e) => e.preventDefault());
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(nav.assign).not.toHaveBeenCalled();
    a.remove();
  });
});
