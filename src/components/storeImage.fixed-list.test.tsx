// T-I4 (PHASE5-DESIGN 20): fixed-list proof that the phase 5 web branch is
// inert for every store. The snapshot was recorded BEFORE StoreImage.tsx and
// storeMedia.ts were edited; with NEXT_PUBLIC_DIRECT_IMAGE_HOSTS unset the
// rendered markup and both helpers must stay byte-identical to it.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreImage } from './StoreImage';
import { optimizedImageUrl, responsiveImgProps } from '@/lib/storeMedia';

const ENV_KEY = 'NEXT_PUBLIC_DIRECT_IMAGE_HOSTS';

// Real address kinds seen in stores today, plus the supplier host itself.
const FIXED_LIST = [
  '/uploads/products/abc123.webp',
  'https://api.shopsdoor.com/uploads/products/abc123.webp',
  'http://localhost:4000/uploads/products/abc123.webp',
  'https://cdn.example-wordpress.se/wp-content/uploads/2024/05/bild.jpg',
  'https://cdn.example.com/logo.svg',
  'data:image/svg+xml;base64,PHN2Zy8+',
  'data:image/png;base64,iVBORw0KGgo=',
  'blob:https://shop.example/1234-5678',
  'https://static.gorfactory.es/b2b/Fotos/Modelo/CA6502_01.jpg',
  'https://static.gorfactory.es.evil.example/x.jpg',
];

let saved: string | undefined;
beforeEach(() => {
  saved = process.env[ENV_KEY];
  delete process.env[ENV_KEY];
});
afterEach(() => {
  if (saved === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = saved;
});

function renderAll(src: string) {
  return {
    sized: renderToStaticMarkup(<StoreImage src={src} alt="a" width={400} height={300} />),
    fill: renderToStaticMarkup(
      <StoreImage src={src} alt="b" fill sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" />,
    ),
    priority: renderToStaticMarkup(
      <StoreImage src={src} alt="" fill priority sizes="100vw" style={{ objectPosition: 'top' }} />,
    ),
    unoptimized: renderToStaticMarkup(
      <StoreImage src={src} alt="d" width={64} height={64} unoptimized />,
    ),
    optimized: optimizedImageUrl(src),
    optimized640: optimizedImageUrl(src, 640),
    responsive: responsiveImgProps(src, '(max-width: 640px) 100vw, 50vw'),
  };
}

describe('StoreImage / storeMedia fixed list (env unset)', () => {
  for (const src of FIXED_LIST) {
    it(`unchanged output for ${src}`, () => {
      expect(renderAll(src)).toMatchSnapshot();
    });
  }

  it('empty src passes through the helpers', () => {
    expect(optimizedImageUrl('')).toBe('');
    expect(responsiveImgProps('', '100vw')).toEqual({ src: '' });
  });
});
