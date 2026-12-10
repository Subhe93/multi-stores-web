// Phase 5 link mode (PHASE5-DESIGN 16.2): with a direct host listed, an
// address on that host renders as a plain <img> the browser loads from the
// source (no /_next/image, no srcSet, no referrer); other addresses do not.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreImage } from './StoreImage';

const ENV_KEY = 'NEXT_PUBLIC_DIRECT_IMAGE_HOSTS';
const SUPPLIER = 'https://static.gorfactory.es/b2b/Fotos/Modelo/CA6502_01.jpg';

let saved: string | undefined;
beforeEach(() => {
  saved = process.env[ENV_KEY];
  process.env[ENV_KEY] = 'static.gorfactory.es';
});
afterEach(() => {
  if (saved === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = saved;
});

describe('StoreImage direct host', () => {
  it('sized: plain src, lazy, async, no-referrer, no srcSet', () => {
    const html = renderToStaticMarkup(<StoreImage src={SUPPLIER} alt="a" width={400} height={300} />);
    expect(html).not.toContain('/_next/image');
    expect(html).not.toContain('srcSet');
    expect(html).toContain(`src="${SUPPLIER}"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('width="400"');
  });

  it('fill keeps the fill layout and the caller class', () => {
    const html = renderToStaticMarkup(
      <StoreImage src={SUPPLIER} alt="b" fill sizes="33vw" className="object-cover" />,
    );
    expect(html).toContain('position:absolute');
    expect(html).toContain('class="object-cover"');
    expect(html).not.toContain('/_next/image');
    expect(html).not.toContain('sizes=');
  });

  it('priority preloads the source with no referrer and stays eager', () => {
    const html = renderToStaticMarkup(<StoreImage src={SUPPLIER} alt="" fill priority sizes="100vw" />);
    expect(html).not.toContain('/_next/image');
    expect(html).not.toContain('loading="lazy"');
    expect(html).toContain(`href="${SUPPLIER}"`);
    expect(html).toMatch(/<link[^>]*referrerPolicy="no-referrer"/);
  });

  it('a caller cannot override the referrer policy', () => {
    const html = renderToStaticMarkup(
      <StoreImage src={SUPPLIER} alt="c" width={10} height={10} referrerPolicy="unsafe-url" />,
    );
    expect(html).toContain('referrerPolicy="no-referrer"');
  });

  it('other addresses still go through the optimizer', () => {
    const html = renderToStaticMarkup(
      <StoreImage src="/uploads/products/a.webp" alt="d" width={400} height={300} />,
    );
    expect(html).toContain('/_next/image');
    expect(html).not.toContain('no-referrer');
  });
});
