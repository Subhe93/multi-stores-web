import { act, fireEvent, render } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __clearConsentForTests, grantExternalMediaConsent } from '@/lib/consent';
import { API_ORIGIN } from '@/lib/api';
import { RichHtml } from './RichHtml';

// M176: stored rich text on the storefront. The server prints no iframe; the
// consent-aware player is mounted into the placeholders after hydration.

vi.mock('next/navigation', () => ({
  usePathname: () => '/products/mug',
  useParams: () => ({ storeSlug: 'shop' }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
}));

const SLUG = 'shop';
const POSTER = '/uploads/video-posters/0f8fad5b-d9cb-469f-a165-70867728950e.webp';
const YT = `<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk" width="560" height="315" title="Clip" loading="lazy" allowfullscreen data-poster="${POSTER}"></iframe>`;
const VIMEO =
  '<iframe src="https://player.vimeo.com/video/123456789?h=abcdef1234&amp;dnt=1" width="560" height="315" title="Film" loading="lazy" allowfullscreen></iframe>';
const HTML = `<p>Intro <strong>text</strong></p><img class="rte-img rte-size-50" src="/uploads/content/a.webp" alt="A" width="800" height="600"><ul><li>${YT}</li></ul><table><tbody><tr><td>${VIMEO}</td></tr></tbody></table><video class="rte-video" src="/uploads/products/v.mp4" controls preload="metadata" playsinline></video>`;

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  __clearConsentForTests(SLUG);
});

const frames = (el: ParentNode) => Array.from(el.querySelectorAll('iframe'));

describe('RichHtml', () => {
  it('server HTML: no iframe, placeholders in place, media on the API origin', () => {
    const html = renderToString(<RichHtml html={HTML} storeSlug={SLUG} className="prose" />);
    const el = document.createElement('div');
    el.innerHTML = html;
    expect(frames(el)).toHaveLength(0);
    expect(html).not.toContain('youtube-nocookie.com');
    expect(html).not.toContain('player.vimeo.com');
    expect(el.querySelector('div.rte.prose')).not.toBeNull();
    expect(el.querySelector('li > span.rte-embed[data-rte-embed="0"]')).not.toBeNull();
    expect(el.querySelector('td > span.rte-embed[data-rte-embed="1"]')).not.toBeNull();
    expect(el.querySelector('img.rte-img')?.getAttribute('src')).toBe(`${API_ORIGIN}/uploads/content/a.webp`);
    expect(el.querySelector('img.rte-img')?.getAttribute('loading')).toBe('lazy');
    expect(el.querySelector('img.rte-embed-poster')?.getAttribute('src')).toBe(`${API_ORIGIN}${POSTER}`);
    const video = el.querySelector('video') as HTMLVideoElement;
    expect(video.getAttribute('src')).toBe(`${API_ORIGIN}/uploads/products/v.mp4`);
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(false);
    // No-script fallback: a plain link to the provider's watch page.
    expect(el.querySelector('.rte-embed-link')?.getAttribute('href')).toBe('https://www.youtube.com/watch?v=abcdefghijk');
  });

  it('hydrates without a mismatch, then mounts the facade; no iframe before a click', async () => {
    const ui = <RichHtml html={HTML} storeSlug={SLUG} className="prose" />;
    host = document.createElement('div');
    host.innerHTML = renderToString(ui);
    const serverMarkup = host.querySelector('.rte')!.innerHTML;
    document.body.appendChild(host);
    const recoverable = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      root = hydrateRoot(host!, ui, { onRecoverableError: recoverable });
    });
    expect(recoverable).not.toHaveBeenCalled();
    expect(consoleError.mock.calls).toEqual([]);
    consoleError.mockRestore();

    // The stored markup is still there, in the same order.
    expect(host.querySelector('.rte > p')?.innerHTML).toBe('Intro <strong>text</strong>');
    expect(serverMarkup).toContain('data-rte-embed="1"');
    expect(frames(host)).toHaveLength(0);
    const slots = host.querySelectorAll('.rte-embed');
    expect(slots).toHaveLength(2);
    slots.forEach((slot) => {
      expect(slot.hasAttribute('data-rte-mounted')).toBe(true);
      expect(slot.querySelector('[data-external-video-facade]')).not.toBeNull();
    });

    // [Play video] on the first facade loads only that embed.
    const play = Array.from(slots[0].querySelectorAll('button')).find((b) => b.textContent === 'product.externalVideoPlay')!;
    await act(async () => {
      fireEvent.click(play);
    });
    const loaded = frames(host);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&playsinline=1&rel=0');
    expect(loaded[0].getAttribute('title')).toBe('Clip');
    expect(slots[0].contains(loaded[0])).toBe(true);
    expect(slots[1].querySelector('[data-external-video-facade]')).not.toBeNull();
  });

  it('with the external-media consent: Play button over a poster, the plain embed without one', async () => {
    grantExternalMediaConsent(SLUG);
    const { container } = render(<RichHtml html={`${YT}<p>x</p>${VIMEO}`} storeSlug={SLUG} />);
    const slots = container.querySelectorAll('.rte-embed');
    expect(container.querySelector('[data-external-video-facade]')).toBeNull();
    // Poster: nothing is requested until Play.
    expect(slots[0].querySelector('iframe')).toBeNull();
    const play = slots[0].querySelector('button') as HTMLButtonElement;
    expect(play.getAttribute('aria-label')).toBe('product.playVideoNamed:{"alt":"Clip"}');
    // No poster: the embed itself, with the Vimeo privacy hash.
    expect(slots[1].querySelector('iframe')?.getAttribute('src')).toBe('https://player.vimeo.com/video/123456789?h=abcdef1234&dnt=1');
    await act(async () => {
      fireEvent.click(play);
    });
    expect(slots[0].querySelector('iframe')?.getAttribute('src')).toContain('https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1');
  });

  it('new HTML: old players go, new placeholders are mounted', async () => {
    const view = render(<RichHtml html={YT} storeSlug={SLUG} />);
    expect(view.container.querySelectorAll('[data-external-video-facade]')).toHaveLength(1);
    // A parent re-render with the same HTML keeps the placeholder node and its player.
    const slot = view.container.querySelector('.rte-embed');
    view.rerender(<RichHtml html={YT} storeSlug={SLUG} className="prose" />);
    expect(view.container.querySelector('.rte-embed')).toBe(slot);
    expect(slot?.hasAttribute('data-rte-mounted')).toBe(true);
    expect(slot?.querySelectorAll('[data-external-video-facade]')).toHaveLength(1);
    view.rerender(<RichHtml html="<p>Only text</p>" storeSlug={SLUG} />);
    expect(view.container.querySelector('.rte')?.innerHTML).toBe('<p>Only text</p>');
    expect(view.container.querySelector('[data-external-video-facade]')).toBeNull();
    view.rerender(<RichHtml html={`<p>${VIMEO}</p>`} storeSlug={SLUG} />);
    expect(view.container.querySelectorAll('p > .rte-embed [data-external-video-facade]')).toHaveLength(1);
  });

  it('a foreign iframe is never rendered', () => {
    const { container } = render(
      <RichHtml html={'<p>a</p><iframe src="https://evil.example.test/x"></iframe><p>b</p>'} storeSlug={SLUG} />,
    );
    expect(container.querySelector('.rte')?.innerHTML).toBe('<p>a</p><p>b</p>');
  });
});
