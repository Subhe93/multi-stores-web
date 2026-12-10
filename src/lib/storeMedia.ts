import { getImageProps } from 'next/image';

/**
 * True for SVG sources. next/image refuses to optimize SVG without
 * dangerouslyAllowSVG, so callers pass `unoptimized` for these.
 */
export function isSvgSrc(src: string): boolean {
  return /\.svg(?:[?#]|$)/i.test(src) || src.startsWith('data:image/svg');
}

// Hostname shape accepted as a list entry: letters, digits, dots and dashes,
// at least one dot (a bare TLD or a single label never matches by suffix).
const HOST_ENTRY = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

let hostsCacheRaw: string | undefined;
let hostsCache: readonly string[] = [];

/**
 * Hosts whose images are rendered straight from the source, never through
 * the optimizer (supplier media in `link` mode, PHASE5-DESIGN 16.2). Read
 * from NEXT_PUBLIC_DIRECT_IMAGE_HOSTS (comma list, empty by default, inlined
 * at build time). Unset or empty: no host, and every caller takes today's path.
 */
export function directImageHosts(
  raw: string | undefined = process.env.NEXT_PUBLIC_DIRECT_IMAGE_HOSTS,
): readonly string[] {
  if (!raw) return [];
  if (raw === hostsCacheRaw) return hostsCache;
  const hosts = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase().replace(/^\.+/, '').replace(/\.+$/, ''))
    .filter((entry) => HOST_ENTRY.test(entry));
  hostsCacheRaw = raw;
  hostsCache = Array.from(new Set(hosts));
  return hostsCache;
}

/**
 * True when `src` is an absolute https address on a listed direct host (the
 * host equals an entry or is a subdomain of it). Anything else, including
 * every address while the list is empty, is false.
 */
export function isDirectImageSrc(src: unknown): src is string {
  if (typeof src !== 'string' || !src.startsWith('https://')) return false;
  const hosts = directImageHosts();
  if (hosts.length === 0) return false;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return hosts.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/**
 * Optimizer URL (/_next/image, modern format) for places that can't render
 * next/image, e.g. CSS backgrounds or a <video> poster. The optimizer never
 * upscales, so `width` is an upper bound. SVG/data/blob sources and direct
 * hosts pass through.
 */
export function optimizedImageUrl(src: string, width = 1920): string {
  if (!src || isSvgSrc(src) || src.startsWith('data:') || src.startsWith('blob:')) return src;
  if (isDirectImageSrc(src)) return src;
  // Without `sizes`, the returned src is the 2x candidate, so request half.
  const half = Math.max(1, Math.round(width / 2));
  return getImageProps({ src, alt: '', width: half, height: half }).props.src;
}

/**
 * Responsive src/srcSet/sizes for a plain <img> whose box is sized by CSS or
 * by the image's natural ratio (no fixed width/height to give next/image).
 * Spread onto the <img>; layout stays exactly as before.
 */
export function responsiveImgProps(
  src: string,
  sizes: string,
): { src: string; srcSet?: string; sizes?: string } {
  if (!src || isSvgSrc(src) || src.startsWith('data:') || src.startsWith('blob:')) return { src };
  // Direct host: the browser loads the source file itself, no srcSet.
  if (isDirectImageSrc(src)) return { src };
  const { props } = getImageProps({ src, alt: '', fill: true, sizes });
  return { src: props.src, srcSet: props.srcSet, sizes: props.sizes };
}
