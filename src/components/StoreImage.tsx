import Image, { type ImageProps } from 'next/image';
import { isDirectImageSrc } from '@/lib/storeMedia';

/**
 * Storefront image wrapper over next/image. Centralises responsive `sizes`
 * defaults and the optimizer config so callers don't repeat boilerplate.
 * Media is served from the API origin, which is allowed in next.config
 * `images.remotePatterns`. Pass `fill` (with a sized, relative parent) or
 * explicit `width`/`height`; always pass an accurate `sizes` for fill images.
 */
export function StoreImage({ sizes, alt, ...props }: ImageProps) {
  // Direct host (supplier media in `link` mode, PHASE5-DESIGN 16.2): the
  // browser fetches the source file itself, so our optimizer never downloads
  // or caches it. `unoptimized` keeps next/image's layout, lazy loading,
  // async decoding, priority and placeholder behaviour, with no srcSet. Only
  // taken when NEXT_PUBLIC_DIRECT_IMAGE_HOSTS lists the host (empty by default).
  if (isDirectImageSrc(props.src)) {
    return (
      <Image
        alt={alt}
        sizes={sizes ?? '100vw'}
        {...props}
        unoptimized
        referrerPolicy="no-referrer"
      />
    );
  }
  return <Image alt={alt} sizes={sizes ?? '100vw'} {...props} />;
}
