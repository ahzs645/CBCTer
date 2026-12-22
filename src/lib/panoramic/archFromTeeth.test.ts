import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../types';
import { archFromTeeth } from './archFromTeeth';
import { panoramaWindow } from './autoWindow';
import { reformat } from './reformation';
import { resampleArch } from './spline';

/** Teeth of both jaws on a parabola open towards +y (posterior), in mm. */
const arch: Vec3[] = [-26, -23, -18, -13, -8, -3, 3, 8, 13, 18, 23, 26].flatMap(
  (x) => [20, 32].map((z): Vec3 => [40 + x, 15 + (x * x) / 17, z]),
);
const distance = (curve: ReturnType<typeof resampleArch>, p: Vec3) =>
  Math.min(...curve.samples.map((s) => Math.hypot(s.x - p[0], s.y - p[1])));

describe('panoramic curve from teeth', () => {
  it('passes close to every tooth and runs on past the last ones', () => {
    const curve = archFromTeeth(arch, [0.5, 0.5, 0.5])!;
    const line = resampleArch(curve, [0.5, 0.5, 0.5], 0.3);
    for (const p of arch) expect(distance(line, p)).toBeLessThan(2.5);
    const [first, last] = [line.samples[0], line.samples.at(-1)!];
    expect(first.x).toBeLessThan(last.x);
    expect(first.y).toBeGreaterThan(15 + (26 * 26) / 17 + 5);
    expect(last.y).toBeGreaterThan(15 + (26 * 26) / 17 + 5);
  });
  it('is not bent by one displaced tooth', () => {
    const line = resampleArch(
      archFromTeeth([...arch, [45, 40, 30]], [1, 1, 1])!,
      [1, 1, 1],
      0.3,
    );
    const misses = arch.filter((p) => distance(line, p) > 5);
    expect(misses.length).toBeLessThanOrEqual(2);
  });
  it('follows a scan of one side', () => {
    const side = arch.filter((p) => p[0] > 47);
    const line = resampleArch(archFromTeeth(side, [1, 1, 1])!, [1, 1, 1], 0.3);
    for (const p of side) expect(distance(line, p)).toBeLessThan(2);
  });
  it('needs enough teeth', () => {
    expect(archFromTeeth(arch.slice(0, 3), [1, 1, 1])).toBeNull();
  });
});

describe('panorama of a scan with empty corners', () => {
  const dims: Vec3 = [40, 40, 10];
  // Filler everywhere except a band of tissue around the curve.
  const voxels = new Int16Array(16000).fill(-32768);
  for (let z = 0; z < 10; z += 1)
    for (let y = 16; y <= 24; y += 1)
      for (let x = 0; x < 40; x += 1)
        voxels[(z * 40 + y) * 40 + x] = x < 20 ? -200 : 1200;
  const curve = { controlPoints: [{ x: 2, y: 20 }, { x: 20, y: 20 }, { x: 37, y: 20 }] };
  const options = { zMin: 0, zMax: 9, depthMm: 12, projection: 'mean' as const };

  it('leaves the filler out of the average and the window', () => {
    const window = panoramaWindow(voxels, dims, [1, 1, 1], curve, options)!;
    expect(window.level - window.window / 2).toBeCloseTo(-200, -1);
    expect(window.window).toBeGreaterThan(1300);
    const image = reformat(
      voxels,
      dims,
      [1, 1, 1],
      resampleArch(curve, [1, 1, 1], 1),
      { ...options, ...window, depthStepMm: 1, archStepMm: 1 },
    );
    const row = 5 * image.width * 4;
    expect(image.data[row + 4 * 4]).toBeLessThan(10);
    expect(image.data[row + 30 * 4]).toBeGreaterThan(230);
  });
});
