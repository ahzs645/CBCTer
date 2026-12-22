import type { Vec3 } from '../../types';
import { resampleArch } from './spline';
import type { ArchCurve, PanoramicOptions } from './types';

/** Outside the scanned cylinder; carries no picture information. */
const FILLER = -32768;

/**
 * Grey window that suits a panorama, measured on the panorama itself.
 *
 * Averaging through a slab lowers contrast, so the window that suits a slice
 * leaves a panorama washed out. This samples the projection sparsely and spans
 * the range that holds nearly all of it.
 */
export function panoramaWindow(
  voxels: Int16Array,
  dimensions: Vec3,
  spacing: Vec3,
  curve: ArchCurve,
  options: Pick<PanoramicOptions, 'zMin' | 'zMax' | 'depthMm' | 'projection'>,
): { window: number; level: number } | null {
  const [w, h, d] = dimensions;
  const arch = resampleArch(curve, spacing, 1.5).samples;
  const z0 = Math.max(0, Math.round(Math.min(options.zMin, options.zMax)));
  const z1 = Math.min(d - 1, Math.round(Math.max(options.zMin, options.zMax)));
  const zStep = Math.max(1, Math.round((z1 - z0) / 60));
  const found: number[] = [];
  for (let z = z0; z <= z1; z += zStep)
    for (const p of arch) {
      let sum = 0;
      let most = -Infinity;
      let count = 0;
      for (let off = -options.depthMm; off <= options.depthMm; off += 1) {
        const x = Math.round((p.x + p.nx * off) / spacing[0]);
        const y = Math.round((p.y + p.ny * off) / spacing[1]);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const value = voxels[(z * h + y) * w + x];
        if (value === FILLER) continue;
        sum += value;
        if (value > most) most = value;
        count += 1;
      }
      if (count) found.push(options.projection === 'mean' ? sum / count : most);
    }
  if (found.length < 50) return null;
  found.sort((a, b) => a - b);
  const at = (q: number) => found[Math.floor(q * (found.length - 1))];
  const low = at(0.05);
  const high = at(0.995);
  const window = Math.max(1, Math.round((high - low) * 1.05));
  return { window, level: Math.round(low + window / 2) };
}
