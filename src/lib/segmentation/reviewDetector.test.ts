import { expect, it } from 'vitest';
import type { Vec3 } from '../../types';
import { FDI_CLASSES } from './networkNumbering';
import {
  identifyDetector,
  projectForReview,
  splitForReview,
  votesPerRegion,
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
it('requires the exact bundled model but records an unknown file by checksum', async () => {
  const bytes = new Uint8Array([0, 2]);
  await expect(identifyDetector(bytes)).rejects.toThrow(/bundled detector/);
  const info = await identifyDetector(bytes, 'my-model.onnx');
  expect(info).toMatchObject({ name: 'my-model', known: false, version: null });
  expect(info.hash).toMatch(/^[0-9a-f]{64}$/);
});
it('adds suggested numbers from class evidence to the kept regions', () => {
  // Three 20-wide slabs side by side, one tooth each: 21, 22 and 23.
  const dims: Vec3 = [10, 20, 60];
  const seeds = Uint16Array.from(
    { length: 12000 },
    (_, i) => Math.floor((i % 60) / 20) + 1,
  );
  const split = splitForReview(new Uint8Array(12000).fill(1), dims, seeds);
  const hits = [21, 22, 23].map((fdi, i) => ({
    classId: FDI_CLASSES.indexOf(fdi),
    weight: 5,
    samples: Int32Array.of(i * 20 + 8, i * 20 + 10, i * 20 + 12),
  }));
  const { instances } = projectForReview(
    split,
    [60, 20, 10],
    'test',
    1500,
    new Int16Array(12000),
    null,
    {
      votes: votesPerRegion(split.labels, hits),
      spacing: [0.35, 0.3, 0.3],
      axes: {
        leftAxis: [1, 0, 0],
        anteriorAxis: [0, -1, 0],
        superiorAxis: [0, 0, 1],
      },
    },
  );
  const byX = [...instances].sort((a, b) => a.centroid[0] - b.centroid[0]);
  expect(byX.map((tooth) => tooth.fdi)).toEqual([21, 22, 23]);
  expect(byX.every((tooth) => tooth.review === 'unreviewed')).toBe(true);
  expect(byX[0].confidence).toBe(1);
});
