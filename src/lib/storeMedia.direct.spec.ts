// Phase 5 link mode (PHASE5-DESIGN 16.2): the direct-host list and the two
// helpers. The env variable is empty by default; then nothing changes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  directImageHosts,
  isDirectImageSrc,
  optimizedImageUrl,
  responsiveImgProps,
} from './storeMedia';
import { IMAGE_DISK_CACHE_MAX_MB_LIMIT, imageDiskCacheCap } from './imageCacheCap';

const ENV_KEY = 'NEXT_PUBLIC_DIRECT_IMAGE_HOSTS';
const SUPPLIER = 'https://static.gorfactory.es/b2b/Fotos/Modelo/CA6502_01.jpg';

let saved: string | undefined;
beforeEach(() => {
  saved = process.env[ENV_KEY];
  delete process.env[ENV_KEY];
});
afterEach(() => {
  if (saved === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = saved;
});

describe('directImageHosts', () => {
  it('is empty when unset or blank', () => {
    expect(directImageHosts(undefined)).toEqual([]);
    expect(directImageHosts('')).toEqual([]);
    expect(directImageHosts(' , ,')).toEqual([]);
  });

  it('normalises, de-duplicates and drops malformed entries', () => {
    expect(
      directImageHosts(' Static.Gorfactory.ES , .cdn.example.com., static.gorfactory.es, es, *.x.com, a b.com, https://y.com'),
    ).toEqual(['static.gorfactory.es', 'cdn.example.com']);
  });
});

describe('isDirectImageSrc', () => {
  it('is false for every address while the list is empty', () => {
    expect(isDirectImageSrc(SUPPLIER)).toBe(false);
    expect(isDirectImageSrc('/uploads/products/a.webp')).toBe(false);
  });

  it('matches the listed host and its subdomains, https only', () => {
    process.env[ENV_KEY] = 'static.gorfactory.es';
    expect(isDirectImageSrc(SUPPLIER)).toBe(true);
    expect(isDirectImageSrc('https://STATIC.gorfactory.es/x.jpg')).toBe(true);
    expect(isDirectImageSrc('https://img.static.gorfactory.es/x.jpg')).toBe(true);
    expect(isDirectImageSrc('https://static.gorfactory.es:443/x.jpg')).toBe(true);
  });

  it('refuses look-alikes, other schemes and non-strings', () => {
    process.env[ENV_KEY] = 'static.gorfactory.es';
    expect(isDirectImageSrc('http://static.gorfactory.es/x.jpg')).toBe(false);
    expect(isDirectImageSrc('https://static.gorfactory.es.evil.example/x.jpg')).toBe(false);
    expect(isDirectImageSrc('https://evilstatic.gorfactory.es.com/x.jpg')).toBe(false);
    expect(isDirectImageSrc('https://xstatic.gorfactory.es/x.jpg')).toBe(false);
    expect(isDirectImageSrc('https://user:pw@static.gorfactory.es/x.jpg')).toBe(false);
    expect(isDirectImageSrc('//static.gorfactory.es/x.jpg')).toBe(false);
    expect(isDirectImageSrc('/uploads/products/a.webp')).toBe(false);
    expect(isDirectImageSrc('https://')).toBe(false);
    expect(isDirectImageSrc(undefined)).toBe(false);
    expect(isDirectImageSrc({ src: SUPPLIER })).toBe(false);
  });
});

describe('helpers with a direct host listed', () => {
  it('pass the supplier address through unchanged, no srcSet', () => {
    process.env[ENV_KEY] = 'static.gorfactory.es';
    expect(optimizedImageUrl(SUPPLIER)).toBe(SUPPLIER);
    expect(optimizedImageUrl(SUPPLIER, 640)).toBe(SUPPLIER);
    expect(responsiveImgProps(SUPPLIER, '100vw')).toEqual({ src: SUPPLIER });
  });

  it('leave every other address on the optimizer path', () => {
    process.env[ENV_KEY] = 'static.gorfactory.es';
    const src = '/uploads/products/a.webp';
    expect(optimizedImageUrl(src)).toMatch(/^\/_next\/image\?url=/);
    expect(responsiveImgProps(src, '100vw').srcSet).toMatch(/\/_next\/image\?url=/);
  });
});

describe('imageDiskCacheCap', () => {
  it('returns no key when unset or invalid', () => {
    for (const raw of [undefined, '', ' ', '0', '-5', '1.5', '5GB', '1e3', '99999999']) {
      expect(imageDiskCacheCap(raw)).toEqual({});
    }
    expect(imageDiskCacheCap(String(IMAGE_DISK_CACHE_MAX_MB_LIMIT + 1))).toEqual({});
  });

  it('converts megabytes to bytes', () => {
    expect(imageDiskCacheCap('5120')).toEqual({ maximumDiskCacheSize: 5120 * 1024 * 1024 });
    expect(imageDiskCacheCap(' 1 ')).toEqual({ maximumDiskCacheSize: 1024 * 1024 });
  });
});
