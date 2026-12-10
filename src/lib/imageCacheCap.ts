/**
 * Optional disk cap of the image optimizer cache (PHASE5-DESIGN 16.3, plan
 * 4.2 row 6). Read from IMAGE_DISK_CACHE_MAX_MB at build time. Unset, empty
 * or not a whole number of megabytes from 1 to 1,048,576 (1 TB): no key is
 * returned, so next.config keeps today's behaviour (no cap). The value is in
 * megabytes; Next expects bytes. Zero is refused on purpose: Next reads 0 as
 * "no disk cache at all", which is not what a cap means.
 */
export const IMAGE_DISK_CACHE_MAX_MB_LIMIT = 1_048_576;

export function imageDiskCacheCap(raw: string | undefined): { maximumDiskCacheSize?: number } {
  const text = (raw ?? '').trim();
  if (!/^\d{1,7}$/.test(text)) return {};
  const mb = Number(text);
  if (!Number.isSafeInteger(mb) || mb < 1 || mb > IMAGE_DISK_CACHE_MAX_MB_LIMIT) return {};
  return { maximumDiskCacheSize: mb * 1024 * 1024 };
}
