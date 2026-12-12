import { describe, expect, it } from 'vitest';
import { buildTagCloud, tagCloudStep, TAG_CLOUD_CLASSES } from './tagCloud';

describe('tag cloud', () => {
  it('five steps on a log scale between the smallest and largest count', () => {
    expect(tagCloudStep(1, 1, 100)).toBe(0);
    expect(tagCloudStep(100, 1, 100)).toBe(4);
    expect(tagCloudStep(10, 1, 100)).toBe(2);
    expect(TAG_CLOUD_CLASSES).toHaveLength(5);
  });

  it('equal counts are all the middle step; out-of-range values are clamped', () => {
    expect(tagCloudStep(3, 3, 3)).toBe(2);
    expect(tagCloudStep(0, 1, 10)).toBe(0);
    expect(tagCloudStep(50, 1, 10)).toBe(4);
  });

  it('is shown in name order (locale collation), whatever the API order', () => {
    const cloud = buildTagCloud(
      [
        { slug: 'zeta', name: 'Zeta', post_count: 9 },
        { slug: 'alfa', name: 'alfa', post_count: 1 },
        { slug: 'ae', name: 'Äpple', post_count: 3 },
      ],
      'sv',
    );
    expect(cloud.map((t) => t.slug)).toEqual(['alfa', 'zeta', 'ae']);
    expect(cloud.find((t) => t.slug === 'zeta')!.step).toBe(4);
    expect(cloud.find((t) => t.slug === 'alfa')!.step).toBe(0);
  });

  it('empty and malformed input', () => {
    expect(buildTagCloud(null, 'en')).toEqual([]);
    expect(buildTagCloud([{ slug: '', name: 'x', post_count: 1 }], 'en')).toEqual([]);
  });
});
