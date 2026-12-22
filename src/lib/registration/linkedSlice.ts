import type { Vec3 } from "../../types";
import { invertPose, movePoint, scanGreys, type ScanGrid } from "./alignScans";

/** Pictures of two lined-up scans, in the first ("fixed") scan's frame (mm). */

export type LinkedMode = "blend" | "squares" | "colours";
export type LinkedPlane = "axial" | "coronal" | "sagittal";

export interface LinkedScan extends ScanGrid {
  /** Greys shown as black and white. */
  low: number;
  high: number;
  /** Voxels at or below this were not scanned. */
  empty: number;
}

export function linkedScan(scan: ScanGrid): LinkedScan {
  return { ...scan, ...scanGreys(scan) };
}

/** Column and row axis of each plane; the remaining axis is the slice. */
export const PLANE_AXES: Record<LinkedPlane, [number, number, number]> = {
  axial: [0, 1, 2],
  coronal: [0, 2, 1],
  sagittal: [1, 2, 0],
};

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** Smallest box around both scans. `matrix` maps the other scan's mm here. */
export function unionBox(
  fixed: ScanGrid,
  moving: ScanGrid,
  matrix: number[],
): Box {
  const corners = (scan: ScanGrid) =>
    [0, 1, 2, 3, 4, 5, 6, 7].map(
      (bits) =>
        scan.dimensions.map(
          (n, a) =>
            (scan.origin?.[a] ?? 0) +
            ((bits >> a) & 1 ? (n - 1) * scan.spacing[a] : 0),
        ) as Vec3,
    );
  const own = corners(fixed);
  // Scans are cylinders, so a turned scan's box corners are empty. Its middle
  // cross reaches as far as its tissue does.
  const c = corners(moving);
  const mid = c[0].map((v, a) => (v + c[7][a]) / 2) as Vec3;
  const reach = Math.max(c[7][0] - c[0][0], c[7][1] - c[0][1]) / 2;
  const centre = movePoint(matrix, mid);
  const tilt = (c[7][2] - c[0][2]) / 2;
  const spread = [0, 4, 8].map(
    (r) =>
      Math.hypot(matrix[r], matrix[r + 1]) * reach +
      Math.abs(matrix[r + 2]) * tilt,
  );
  return {
    min: [0, 1, 2].map((a) =>
      Math.min(own[0][a], centre[a] - spread[a]),
    ) as Vec3,
    max: [0, 1, 2].map((a) =>
      Math.max(own[7][a], centre[a] + spread[a]),
    ) as Vec3,
  };
}

/** Trilinear brightness 0..255, or −1 where the scan has nothing. */
export function linkedGrey(s: LinkedScan, x: number, y: number, z: number) {
  const { dimensions: d, spacing, origin, voxels } = s;
  const fx = (x - (origin?.[0] ?? 0)) / spacing[0];
  const fy = (y - (origin?.[1] ?? 0)) / spacing[1];
  const fz = (z - (origin?.[2] ?? 0)) / spacing[2];
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  if (ix < 0 || iy < 0 || iz < 0) return -1;
  if (ix >= d[0] - 1 || iy >= d[1] - 1 || iz >= d[2] - 1) return -1;
  let sum = 0;
  const i = (iz * d[1] + iy) * d[0] + ix;
  for (let c = 0; c < 8; c += 1) {
    const v =
      voxels[i + (c & 1) + (c & 2 ? d[0] : 0) + (c & 4 ? d[0] * d[1] : 0)];
    if (v <= s.empty) return -1;
    sum +=
      v *
      (c & 1 ? fx - ix : 1 - fx + ix) *
      (c & 2 ? fy - iy : 1 - fy + iy) *
      (c & 4 ? fz - iz : 1 - fz + iz);
  }
  return Math.min(255, Math.max(0, ((sum - s.low) / (s.high - s.low)) * 255));
}

const SQUARE_MM = 8;

export function linkedSlice(options: {
  fixed: LinkedScan;
  moving: LinkedScan;
  /** Moving mm → fixed mm. */
  matrix: number[];
  plane: LinkedPlane;
  /** Position along the plane's normal (mm, fixed scan). */
  at: number;
  box: Box;
  mmPerPixel: number;
  mode: LinkedMode;
  /** 0 = only the fixed scan, 1 = only the moving one (blend mode). */
  mix: number;
  /** Rows run from the box's high end to its low end. */
  flipRows: boolean;
}): { width: number; height: number; data: Uint8ClampedArray } {
  const { fixed, moving, plane, box, mmPerPixel: step, mode, mix } = options;
  const [u, v, w] = PLANE_AXES[plane];
  const width = Math.max(1, Math.round((box.max[u] - box.min[u]) / step));
  const height = Math.max(1, Math.round((box.max[v] - box.min[v]) / step));
  const data = new Uint8ClampedArray(width * height * 4);
  const back = invertPose(options.matrix);
  const p: Vec3 = [0, 0, 0];
  p[w] = options.at;
  for (let row = 0, i = 0; row < height; row += 1) {
    p[v] = options.flipRows
      ? box.max[v] - (row + 0.5) * step
      : box.min[v] + (row + 0.5) * step;
    for (let column = 0; column < width; column += 1, i += 4) {
      p[u] = box.min[u] + (column + 0.5) * step;
      const a = linkedGrey(fixed, p[0], p[1], p[2]);
      const q = movePoint(back, p);
      const b = linkedGrey(moving, q[0], q[1], q[2]);
      data[i + 3] = 255;
      if (a < 0 && b < 0) continue;
      // Where only one scan reaches, show that one plainly.
      let red: number;
      let green: number;
      if (a < 0 || b < 0) {
        red = green = Math.max(a, b) * (mode === "blend" ? 0.75 : 1);
      } else if (mode === "colours") {
        // Agreement comes out grey; what differs is green or violet.
        green = a;
        red = b;
      } else if (mode === "squares") {
        const odd =
          (Math.floor(p[u] / SQUARE_MM) + Math.floor(p[v] / SQUARE_MM)) & 1;
        red = green = odd ? b : a;
      } else {
        red = green = a + (b - a) * mix;
      }
      data[i] = red;
      data[i + 1] = green;
      data[i + 2] = red;
    }
  }
  return { width, height, data };
}

/**
 * Surface points well inside both scans. Where a scan's edge cuts a tooth,
 * the cut face is not tooth surface and would look like a change of shape.
 */
export function sharedPoints(
  points: Float32Array,
  own: LinkedScan,
  other: LinkedScan,
  /** This scan's mm → the other's. */
  toOther: number[],
  marginMm = 0.8,
): Float32Array {
  const inside = (scan: LinkedScan, p: ArrayLike<number>) => {
    for (let k = 0; k < 6; k += 1) {
      const q = [p[0], p[1], p[2]];
      q[k >> 1] += k & 1 ? marginMm : -marginMm;
      if (linkedGrey(scan, q[0], q[1], q[2]) < 0) return false;
    }
    return true;
  };
  const kept: number[] = [];
  for (let i = 0; i + 2 < points.length; i += 3) {
    const p = points.subarray(i, i + 3);
    if (inside(own, p) && inside(other, movePoint(toOther, p)))
      kept.push(p[0], p[1], p[2]);
  }
  return Float32Array.from(kept);
}

/** Points of the other scan placed in this one. */
export function placePoints(points: Float32Array, matrix: number[]) {
  const out = new Float32Array(points.length);
  for (let i = 0; i + 2 < points.length; i += 3)
    out.set(movePoint(matrix, points.subarray(i, i + 3)), i);
  return out;
}
