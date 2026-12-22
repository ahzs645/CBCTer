import { expect, it } from 'vitest';
import type { Vec3 } from '../../types';
import { displayMesh } from './displayMesh';

/** A ball of radius 4 mm on a 0.15 mm grid, cut out of a larger scan. */
const shape: Vec3 = [70, 70, 70];
const start: Vec3 = [100, 20, 7];
const labels = new Uint16Array(70 ** 3);
for (let i = 0; i < labels.length; i += 1) {
  const p = [i % 70, Math.floor(i / 70) % 70, Math.floor(i / 4900)];
  const r = Math.hypot(...p.map((v) => (v - 35) * 0.15));
  if (r <= 4) labels[i] = r < 2 ? 9 : 3;
}

it('keeps the size and place of a tooth while cutting the triangles', () => {
  const spacing: Vec3 = [0.15, 0.15, 0.15];
  const mesh = displayMesh({ labels, shape, start, spacing, values: [3, 9] });
  expect(mesh.indices.length / 3).toBeGreaterThan(200);
  expect(mesh.indices.length / 3).toBeLessThanOrEqual(6100);
  for (let a = 0; a < 3; a += 1) {
    const values = Array.from(mesh.positions).filter((_, i) => i % 3 === a);
    const low = Math.min(...values);
    const high = Math.max(...values);
    expect((low + high) / 2).toBeCloseTo((start[a] + 35) * 0.15, 0);
    expect(Math.abs((low + high) / 2 - (start[a] + 35) * 0.15)).toBeLessThan(0.16);
    expect(Math.abs(high - low - 8)).toBeLessThan(0.5);
  }
});
it('returns an empty mesh when the label is not in the box', () => {
  const mesh = displayMesh({
    labels: new Uint16Array(1000), shape: [10, 10, 10], start: [0, 0, 0], spacing: [0.3, 0.3, 0.3], values: [1],
  });
  expect(mesh.indices.length).toBe(0);
});
