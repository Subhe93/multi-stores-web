// Tag cloud of the blog sidebar (M184, plans/blog/BLOG-DESIGN.md 6.3): five
// size steps on a log scale of the post counts (WordPress draws its cloud the
// same way), shown in name order. Steps map to classes, never inline sizes.
//
// Pure module.

export const TAG_CLOUD_STEPS = 5;

/** Size step 0..4 of `count` between the smallest and largest count of the cloud. */
export function tagCloudStep(count: number, min: number, max: number): number {
  const c = Math.max(1, count);
  const lo = Math.max(1, min);
  const hi = Math.max(lo, max);
  if (hi === lo) return Math.floor(TAG_CLOUD_STEPS / 2);
  const ratio = (Math.log(c) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
  return Math.min(TAG_CLOUD_STEPS - 1, Math.max(0, Math.round(ratio * (TAG_CLOUD_STEPS - 1))));
}

export interface TagCloudEntry {
  slug: string;
  name: string;
  post_count: number;
  step: number;
}

/** The API's most-used tags with their step, sorted by name for display. */
export function buildTagCloud(
  tags: readonly { slug: string; name: string; post_count: number }[] | null | undefined,
  locale: string,
): TagCloudEntry[] {
  const list = (tags ?? []).filter((t) => t && t.slug && t.name);
  if (list.length === 0) return [];
  const counts = list.map((t) => t.post_count);
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  let collator: Intl.Collator;
  try {
    collator = new Intl.Collator(locale, { sensitivity: 'base' });
  } catch {
    collator = new Intl.Collator('en', { sensitivity: 'base' });
  }
  return list
    .map((t) => ({ slug: t.slug, name: t.name, post_count: t.post_count, step: tagCloudStep(t.post_count, min, max) }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

/** Tailwind classes of the five steps (smallest to largest). */
export const TAG_CLOUD_CLASSES = ['text-xs', 'text-sm', 'text-base', 'text-lg', 'text-xl'] as const;
