import { expect, it } from 'vitest';
import {
  projectForReview,
  splitForReview,
  verifyDetector,
} from './reviewDetector';

it('tries several cutoffs on one split and maps a non-cubic grid with padding excluded', () => {
  const seeds = Uint16Array.from({ length: 8000 }, (_, i) =>
    i % 40 < 20 ? 1 : 2,
  );
  const split = splitForReview(
    new Uint8Array(8000).fill(1),
    [10, 20, 40],
    seeds,
  );
  expect(split.regions.map((r) => r.voxels)).toEqual([4000, 4000]);
  const scan = new Int16Array(24);
  scan[0] = -2000;
  const result = projectForReview(split, [4, 3, 2], 'test', 4000, scan, -2000);
  expect(result.instances).toHaveLength(2);
  expect(result.instances[0]).toMatchObject({
    source: 'model',
    review: 'unreviewed',
    fdi: null,
    voxelCount: 11,
  });
  expect([...result.labels]).toEqual([
    0,
    1,
    2,
    2,
    ...Array(5).fill([1, 1, 2, 2]).flat(),
  ]);
  expect(
    projectForReview(split, [4, 3, 2], 'test', 8000, scan).instances,
  ).toHaveLength(0);
  expect(() => projectForReview(split, [4, 3, 2], 'test', 12, scan)).toThrow(
    /minimum/,
  );
  expect(() => projectForReview(split, [4, 3, 3], 'test', 1500, scan)).toThrow(
    /grid/,
  );
});
it('rejects unknown model bytes before inference', async () => {
  for (const checkpoint of ['current', 'june'] as const)
    await expect(
      verifyDetector(new Uint8Array([0, 2]), checkpoint),
    ).rejects.toThrow(/checksum/);
});
