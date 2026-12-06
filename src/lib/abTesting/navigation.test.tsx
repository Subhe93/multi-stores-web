import { afterEach, describe, expect, it, vi } from 'vitest';
import { abNavigation, abRouterPush } from './navigation';

// Platform navigations that leave the product page (M181): a plain
// router.push, except while experiment JS has run on the page.

afterEach(() => {
  abNavigation.jsActive = false;
  vi.restoreAllMocks();
});

describe('abRouterPush', () => {
  it('is router.push and nothing else without active experiment JS', () => {
    const assign = vi.spyOn(abNavigation, 'assign').mockImplementation(() => undefined);
    const router = { push: vi.fn() };
    abRouterPush(router, '/store/demo/checkout');
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/store/demo/checkout');
    expect(assign).not.toHaveBeenCalled();
  });

  it('loads the destination as a document while experiment JS is active', () => {
    const assign = vi.spyOn(abNavigation, 'assign').mockImplementation(() => undefined);
    const router = { push: vi.fn() };
    abNavigation.jsActive = true;
    abRouterPush(router, '/store/demo/checkout');
    expect(assign).toHaveBeenCalledWith('/store/demo/checkout');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('falls back to the router when the document navigation throws', () => {
    vi.spyOn(abNavigation, 'assign').mockImplementation(() => {
      throw new Error('blocked');
    });
    const router = { push: vi.fn() };
    abNavigation.jsActive = true;
    abRouterPush(router, '/cart');
    expect(router.push).toHaveBeenCalledWith('/cart');
  });
});
