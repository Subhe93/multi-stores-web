import { act, render } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AB_REAPPLY_PER_ELEMENT,
  AB_REAPPLY_PER_PAGE,
  createAbHelper,
  runAbExperimentJs,
  type AbHelperEngine,
} from './helperApi';

// The `ab` helper of experiment JS (M181): a change is applied again after
// React re-renders the target, never loops on its own writes, stops at its
// budgets, and refuses price nodes.

const ID = '11111111-2222-4333-8444-555555555555';
const PRODUCT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

let engine: AbHelperEngine | null = null;
const errors: string[] = [];
function start() {
  errors.length = 0;
  engine = createAbHelper({ experimentId: ID, productId: PRODUCT_ID, onError: (reason) => errors.push(reason) });
  return engine;
}

/** Lets the MutationObserver deliver, then handles the records. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
  engine?.flush();
}

let setTitle: (value: string) => void = () => undefined;
let setShown: (value: boolean) => void = () => undefined;
let setOrder: (value: string[]) => void = () => undefined;
function Page() {
  const [title, updateTitle] = useState('Original');
  const [shown, updateShown] = useState(true);
  const [order, updateOrder] = useState(['a', 'b', 'c']);
  useEffect(() => {
    setTitle = updateTitle;
    setShown = updateShown;
    setOrder = updateOrder;
  }, []);
  return (
    <div>
      {shown && (
        <section data-section-key="product-buy" data-section-id="5f0c1c1e-0b7e-4a57-9a53-000000000001">
          <h2>{title}</h2>
          <button type="button">Buy</button>
        </section>
      )}
      <div data-section-key="product-price">
        <span data-product-price="">100</span>
      </div>
      <ul>
        {order.map((key) => (
          <li key={key} data-row={key}>
            {key}
          </li>
        ))}
      </ul>
      <p data-other="">other</p>
    </div>
  );
}

afterEach(() => {
  engine?.destroy();
  engine = null;
  vi.restoreAllMocks();
});

describe('values', () => {
  it('exposes the experiment, the product and the section selectors', () => {
    const { api } = start();
    expect(api.variant).toBe('B');
    expect(api.experimentId).toBe(ID);
    expect(api.productId).toBe(PRODUCT_ID);
    expect(api.section('5f0c1c1e-0b7e-4a57-9a53-000000000001')).toBe('[data-section-id="5f0c1c1e-0b7e-4a57-9a53-000000000001"]');
    expect(api.section('product-buy')).toBe('[data-section-key="product-buy"]');
    expect(Object.isFrozen(api)).toBe(true);
  });
});

describe('re-apply', () => {
  it('setText is applied again after React re-renders the target', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    api.setText('[data-section-key="product-buy"] h2', 'Changed');
    const h2 = () => container.querySelector('h2')!;
    expect(h2().textContent).toBe('Changed');
    await act(async () => setTitle('From React'));
    expect(h2().textContent).toBe('From React');
    await settle();
    expect(h2().textContent).toBe('Changed');
    expect(errors).toEqual([]);
  });

  it('applies to a target React mounts later (and again when it is replaced)', async () => {
    const { container } = render(<Page />);
    await act(async () => setShown(false));
    const { api } = start();
    const fn = vi.fn((el: Element) => el.setAttribute('data-seen', '1'));
    api.apply('[data-section-key="product-buy"]', fn);
    expect(fn).not.toHaveBeenCalled();
    await act(async () => setShown(true));
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-section-key="product-buy"]')!.getAttribute('data-seen')).toBe('1');
  });

  it('does not re-run for changes outside the target', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const fn = vi.fn();
    api.apply('[data-section-key="product-buy"]', fn);
    container.querySelector('[data-other]')!.textContent = 'changed elsewhere';
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('setAttr sets once and skips a value that is already there', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const button = container.querySelector('button')!;
    const spy = vi.spyOn(button, 'setAttribute');
    api.setAttr('button', 'data-tone', 'strong');
    expect(button.getAttribute('data-tone')).toBe('strong');
    await act(async () => setTitle('again'));
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('setAttr is applied again when the attribute is rewritten from outside (a React re-render)', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const button = container.querySelector('button')!;
    api.setAttr('button', 'class', 'strong');
    api.setAttr('button', 'data-tone', 'loud');
    // What React does when the className of the element changes.
    button.setAttribute('class', 'from-react');
    button.setAttribute('data-tone', 'quiet');
    await settle();
    expect(button.getAttribute('class')).toBe('strong');
    expect(button.getAttribute('data-tone')).toBe('loud');
    // Its own write is not a re-render: nothing more happens.
    const spy = vi.spyOn(button, 'setAttribute');
    for (let i = 0; i < 3; i++) await settle();
    expect(spy).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  });

  it('an attribute nobody registered, or one of another element, re-runs nothing', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const fn = vi.fn();
    api.apply('[data-section-key="product-buy"]', fn);
    api.setAttr('button', 'data-tone', 'loud');
    const button = container.querySelector('button')!;
    const spy = vi.spyOn(button, 'setAttribute');
    // Watched name, but on an element without a setAttr registration.
    container.querySelector('h2')!.setAttribute('data-tone', 'x');
    // Unwatched name on the registered element.
    button.setAttribute('title', 'x');
    spy.mockClear();
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it('setAttr refuses event handler attributes', () => {
    const { container } = render(<Page />);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api } = start();
    api.setAttr('button', 'onclick', 'alert(1)');
    api.setAttr('button', 'ONMOUSEOVER', 'alert(1)');
    expect(container.querySelector('button')!.hasAttribute('onclick')).toBe(false);
    expect(container.querySelector('button')!.hasAttribute('onmouseover')).toBe(false);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('loop protection', () => {
  it('a callback that changes its own target is not re-triggered by that change', async () => {
    render(<Page />);
    const { api } = start();
    let n = 0;
    const fn = vi.fn((el: Element) => {
      n += 1;
      // Always a real DOM change, inside the observed target.
      el.appendChild(document.createElement('i')).textContent = String(n);
    });
    api.apply('[data-section-key="product-buy"]', fn);
    for (let i = 0; i < 5; i++) await settle();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
  });

  it('a target changed again and again from outside stops at the element budget with one error', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const fn = vi.fn();
    api.apply('[data-section-key="product-buy"]', fn);
    const target = container.querySelector('[data-section-key="product-buy"]')!;
    for (let i = 0; i < AB_REAPPLY_PER_ELEMENT + 20; i++) {
      target.setAttribute('data-noise', String(i));
      target.appendChild(document.createElement('b'));
      await settle();
    }
    // First apply + the budget; then the registration is stopped.
    expect(fn).toHaveBeenCalledTimes(1 + AB_REAPPLY_PER_ELEMENT);
    expect(errors).toEqual(['budget_element']);
  });

  it('the page budget stops the whole engine with one error', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const host = container.querySelector('[data-other]')!;
    const count = 30;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'many';
      host.appendChild(el);
    }
    const fn = vi.fn();
    api.apply('.many', fn);
    expect(fn).toHaveBeenCalledTimes(count);
    for (let round = 0; round < 30; round++) {
      for (const el of Array.from(host.querySelectorAll('.many'))) el.appendChild(document.createElement('b'));
      await settle();
    }
    expect(fn).toHaveBeenCalledTimes(count + AB_REAPPLY_PER_PAGE);
    expect(errors).toEqual(['budget_page']);
  });

  it('code that keeps adding new matches is stopped by the page budget (first applies count too)', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const host = container.querySelector('[data-other]')!;
    host.appendChild(document.createElement('span')).className = 'grow';
    // Each apply adds one more match, later (not inside the callback), so
    // the engine sees it as an outside change.
    const added: Element[] = [];
    const fn = vi.fn((el: Element) => {
      added.push(el);
    });
    api.apply('.grow', fn);
    for (let round = 0; round < AB_REAPPLY_PER_PAGE + 50; round++) {
      const el = added.shift();
      if (el) host.appendChild(el.cloneNode(true));
      await settle();
    }
    expect(fn).toHaveBeenCalledTimes(1 + AB_REAPPLY_PER_PAGE);
    expect(errors).toEqual(['budget_page']);
    expect(host.querySelectorAll('.grow').length).toBeLessThanOrEqual(2 + AB_REAPPLY_PER_PAGE);
  });

  it('a throwing callback stops its registration and reports once; others keep working', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    api.apply('button', bad);
    api.setText('h2', 'Changed');
    await act(async () => setTitle('From React'));
    await settle();
    expect(bad).toHaveBeenCalledTimes(1);
    expect(container.querySelector('h2')!.textContent).toBe('Changed');
    expect(errors).toEqual(['callback']);
  });
});

describe('price guard', () => {
  it('setText, setAttr and moveBefore leave price nodes alone', () => {
    const { container } = render(<Page />);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api } = start();
    const price = container.querySelector('[data-product-price]')!;
    api.setText('[data-product-price]', '1');
    api.setText('[data-section-key="product-price"]', '1');
    api.setText('[data-section-key="product-price"] span', '1');
    api.setAttr('[data-product-price]', 'style', 'display:none');
    api.moveBefore('[data-section-key="product-price"]', 'ul');
    expect(price.textContent).toBe('100');
    expect(price.hasAttribute('style')).toBe(false);
    expect(container.querySelector('[data-section-key="product-price"]')!.nextElementSibling!.tagName).toBe('UL');
    expect(warn).toHaveBeenCalledTimes(5);
  });

  it('setText refuses a node that holds the price', () => {
    const { container } = render(<Page />);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api } = start();
    api.setText('body > div > div', 'Sale');
    expect(container.querySelector('[data-product-price]')!.textContent).toBe('100');
  });
});

describe('moveBefore', () => {
  it('moves within the same parent and keeps the place after a React reorder', async () => {
    const { container } = render(<Page />);
    const { api } = start();
    const rows = () => Array.from(container.querySelectorAll('li')).map((li) => li.getAttribute('data-row'));
    api.moveBefore('[data-row="c"]', '[data-row="a"]');
    expect(rows()).toEqual(['c', 'a', 'b']);
    await act(async () => setOrder(['b', 'a', 'c']));
    await settle();
    expect(rows().indexOf('c')).toBe(rows().indexOf('a') - 1);
    // React can still update and unmount the moved nodes.
    await act(async () => setOrder(['a']));
    await settle();
    expect(rows()).toEqual(['a']);
    expect(errors).toEqual([]);
  });

  it('refuses elements with different parents', () => {
    const { container } = render(<Page />);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api } = start();
    const before = container.innerHTML;
    api.moveBefore('h2', '[data-row="a"]');
    expect(container.innerHTML).toBe(before);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('cleanup', () => {
  it('destroy disconnects, aborts the signal and runs the cleanups once', async () => {
    const { container } = render(<Page />);
    const current = start();
    const cleanup = vi.fn();
    const failing = vi.fn(() => {
      throw new Error('x');
    });
    current.api.onCleanup(failing);
    current.api.onCleanup(cleanup);
    current.api.setText('h2', 'Changed');
    current.destroy();
    current.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(current.api.signal.aborted).toBe(true);
    await act(async () => setTitle('From React'));
    await settle();
    expect(container.querySelector('h2')!.textContent).toBe('From React');
    // Registrations after the end are ignored.
    current.api.setText('h2', 'Late');
    expect(container.querySelector('h2')!.textContent).toBe('From React');
  });
});

describe('runAbExperimentJs', () => {
  it('runs the box as the body of function (ab)', () => {
    const { container } = render(<Page />);
    const { api } = start();
    expect(runAbExperimentJs("ab.setText(ab.section('product-buy') + ' h2', 'From the box');", api)).toBe(true);
    expect(container.querySelector('h2')!.textContent).toBe('From the box');
  });

  it('answers false for a syntax error or a throw, without throwing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { api } = start();
    expect(runAbExperimentJs('this is not js', api)).toBe(false);
    expect(runAbExperimentJs('throw new Error("x")', api)).toBe(false);
  });
});
