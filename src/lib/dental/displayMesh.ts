import type { Vec3 } from '../../types';
import { maskToSurface, orientMesh } from '../surface/maskSurface';
import { simplifyClosedMesh, type IndexedMesh } from '../surface/simplifyClosed';

const TARGET_TRIANGLES = 6000;
/** Grid meshed; finer scans are reduced to about this. Outlines come from
 * models that work at 0.3 mm, so a finer grid only shows their steps. */
const GRID_MM = 0.3;

/**
 * One tooth as a mesh light enough to draw 32 of on a phone. Positions are in
 * scan millimetres. Fine scans are reduced first: a cell is kept when at least
 * half of its voxels belong to the tooth, which keeps the size right.
 */
export function displayMesh(input: {
  labels: Uint16Array;
  shape: Vec3;
  start: Vec3;
  spacing: Vec3;
  values: number[];
}): IndexedMesh {
  const { labels, shape, start, spacing } = input;
  const values = new Set(input.values);
  const step = spacing.map((mm) =>
    Math.max(1, Math.round(GRID_MM / mm)),
  ) as Vec3;
  // One empty cell all round closes the surface at the edge of the crop.
  const out = shape.map((n, a) => Math.ceil(n / step[a]) + 2) as Vec3;
  const counts = new Uint16Array(out[0] * out[1] * out[2]);
  for (let z = 0, i = 0; z < shape[2]; z += 1)
    for (let y = 0; y < shape[1]; y += 1) {
      const row =
        ((Math.floor(z / step[2]) + 1) * out[1] + Math.floor(y / step[1]) + 1) *
        out[0];
      for (let x = 0; x < shape[0]; x += 1, i += 1)
        if (values.has(labels[i])) counts[row + Math.floor(x / step[0]) + 1] += 1;
    }
  const half = (step[0] * step[1] * step[2]) / 2;
  const mask = Uint8Array.from(counts, (n) => (n > 0 && n >= half ? 1 : 0));
  const cell = spacing.map((mm, a) => mm * step[a]) as Vec3;
  // Centre of cell k (after padding) in scan voxels, expressed in cells.
  const origin = start.map(
    (s, a) => (s + (step[a] - 1) / 2) / step[a] - 1,
  ) as Vec3;
  const mesh = maskToSurface(mask, out, cell, origin, 10);
  if (!mesh.indices.length) return mesh;
  orientMesh(mesh);
  const light = simplifyClosedMesh(mesh, {
    targetTriangles: TARGET_TRIANGLES,
    maxErrorMm: 0.15,
  });
  return { positions: light.positions, indices: light.indices };
}
