import type { Vec3 } from "../../types";
import { movePoint } from "../registration/alignScans";
import { fillHoles, morph } from "./toothFocus";

/**
 * How one tooth's density differs between two lined-up scans. Machines use
 * different greys, so both are put on one scale first: 0 = soft tissue,
 * 1 = this tooth's own dentine.
 */

export interface DensityScan {
  /** A crop of the scan, x-fastest. */
  scan: ArrayLike<number>;
  shape: Vec3;
  /** The crop's first voxel in its scan. */
  start: Vec3;
  spacing: Vec3;
  /** Soft-tissue grey of the whole scan. */
  flesh: number;
  /** Greys at or below this were not scanned. */
  empty: number;
}

export interface DensityArea {
  volumeMm3: number;
  /** Voxel of the full scan, inside the area. */
  voxel: Vec3;
}

export interface DensityChange {
  /** Share of the tooth's inside both scans show well enough (0..1). */
  coverage: number;
  /** False when too little of the tooth could be compared. */
  compared: boolean;
  /** Dentine in the other scan, much darker in this one. */
  less: DensityArea | null;
  /** Dark in the other scan, dentine or denser in this one. */
  more: DensityArea | null;
}

const STEP = 0.3;
const DARK = 0.55;
const DENSE = 0.75;
/** Partial volume and small misfits blur the outermost part of a tooth. */
const SKIN_STEPS = 2;
/** Greys fade near the edge of the scanned field. */
const FIELD_MARGIN_MM = 2.5;
/** Unchanged teeth differ by up to about 5 mm³ between two machines. */
export const MIN_CHANGE_MM3 = 8;
const MIN_COVERAGE = 0.6;
const FURTHEST_MM = 3;

const FIELD_OFFSETS: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0.7, 0.7, 0],
  [-0.7, 0.7, 0],
  [0.7, -0.7, 0],
  [-0.7, -0.7, 0],
  [0, 0, 1],
  [0, 0, -1],
].map((o) => o.map((v) => v * FIELD_MARGIN_MM) as Vec3);

/** Trilinear grey at a point (mm); NaN where the scan has nothing. */
function sample(s: DensityScan, x: number, y: number, z: number): number {
  const [w, h, d] = s.shape;
  const fx = x / s.spacing[0] - s.start[0];
  const fy = y / s.spacing[1] - s.start[1];
  const fz = z / s.spacing[2] - s.start[2];
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  if (ix < 0 || iy < 0 || iz < 0 || ix >= w - 1 || iy >= h - 1 || iz >= d - 1)
    return NaN;
  let sum = 0;
  for (let c = 0; c < 8; c += 1) {
    const dx = c & 1;
    const dy = (c >> 1) & 1;
    const dz = c >> 2;
    const grey = s.scan[((iz + dz) * h + iy + dy) * w + ix + dx];
    if (grey <= s.empty) return NaN;
    sum +=
      grey *
      (dx ? fx - ix : 1 - fx + ix) *
      (dy ? fy - iy : 1 - fy + iy) *
      (dz ? fz - iz : 1 - fz + iz);
  }
  return sum;
}

/** Mean over a small cube: evens out noise and different voxel sizes. */
function smoothSample(s: DensityScan, p: Vec3): number {
  let sum = 0;
  for (let c = 0; c < 8; c += 1)
    sum += sample(
      s,
      p[0] + (c & 1 ? 0.17 : -0.17),
      p[1] + (c & 2 ? 0.17 : -0.17),
      p[2] + (c & 4 ? 0.17 : -0.17),
    );
  return sum / 8;
}

const inField = (s: DensityScan, p: Vec3) =>
  FIELD_OFFSETS.every(
    (o) => !Number.isNaN(sample(s, p[0] + o[0], p[1] + o[1], p[2] + o[2])),
  );

function median(values: number[]): number {
  const sorted = Float64Array.from(values).sort();
  return sorted[sorted.length >> 1];
}

/** A small turn (radians) about `centre` plus a shift, before `matrix`. */
function nudged(matrix: number[], centre: Vec3, pose: number[]) {
  const [ca, cb, cc] = pose.slice(3).map(Math.cos);
  const [sa, sb, sc] = pose.slice(3).map(Math.sin);
  const r = [
    cc * cb,
    cc * sb * sa - sc * ca,
    cc * sb * ca + sc * sa,
    sc * cb,
    sc * sb * sa + cc * ca,
    sc * sb * ca - cc * sa,
    -sb,
    cb * sa,
    cb * ca,
  ];
  return (p: Vec3): Vec3 => {
    const x = p[0] - centre[0];
    const y = p[1] - centre[1];
    const z = p[2] - centre[2];
    return movePoint(matrix, [
      r[0] * x + r[1] * y + r[2] * z + centre[0] + pose[0],
      r[3] * x + r[4] * y + r[5] * z + centre[1] + pose[1],
      r[6] * x + r[7] * y + r[8] * z + centre[2] + pose[2],
    ]);
  };
}

/** `matrix` maps this scan's mm to the other scan's mm (4×4 row-major). */
export function densityChange(input: {
  own: DensityScan;
  other: DensityScan;
  labels: Uint16Array;
  values: number[];
  matrix: number[];
}): DensityChange {
  const { own, other, labels, matrix } = input;
  const wanted = new Set(input.values);
  const nothing: DensityChange = {
    coverage: 0,
    compared: false,
    less: null,
    more: null,
  };
  // The tooth on an even grid, with holes the outline left out filled in.
  const grid = own.shape.map((n, a) =>
    Math.max(1, Math.floor((n * own.spacing[a]) / STEP)),
  ) as Vec3;
  const place = (x: number, y: number, z: number): Vec3 => [
    own.start[0] * own.spacing[0] + x * STEP,
    own.start[1] * own.spacing[1] + y * STEP,
    own.start[2] * own.spacing[2] + z * STEP,
  ];
  let hull: Uint8Array = new Uint8Array(grid[0] * grid[1] * grid[2]);
  const nearest = (v: number, a: number) =>
    Math.min(own.shape[a] - 1, Math.round((v * STEP) / own.spacing[a]));
  for (let z = 0, i = 0; z < grid[2]; z += 1)
    for (let y = 0; y < grid[1]; y += 1) {
      const row = (nearest(z, 2) * own.shape[1] + nearest(y, 1)) * own.shape[0];
      for (let x = 0; x < grid[0]; x += 1, i += 1)
        if (wanted.has(labels[row + nearest(x, 0)])) hull[i] = 1;
    }
  for (let k = 0; k < 4; k += 1) hull = morph(hull, grid, true, k % 2 === 1);
  for (let k = 0; k < 4; k += 1) hull = morph(hull, grid, false, k % 2 === 1);
  hull = fillHoles(hull, grid);
  let core = hull;
  for (let k = 0; k < SKIN_STEPS; k += 1) core = morph(core, grid, false);
  let around = hull;
  for (let k = 0; k < 3; k += 1) around = morph(around, grid, true);

  const at = (i: number): Vec3 =>
    place(
      i % grid[0],
      Math.floor(i / grid[0]) % grid[1],
      Math.floor(i / (grid[0] * grid[1])),
    );
  const greys = new Map<number, number>();
  const centre: Vec3 = [0, 0, 0];
  let inside = 0;
  const shell: number[] = [];
  for (let i = 0; i < hull.length; i += 1) {
    if (!around[i]) continue;
    const p = at(i);
    const v = smoothSample(own, p);
    if (!Number.isNaN(v)) {
      greys.set(i, v);
      shell.push(i);
    }
    if (!core[i]) continue;
    inside += 1;
    for (let a = 0; a < 3; a += 1) centre[a] += p[a];
  }
  if (inside < 100) return nothing;
  for (let a = 0; a < 3; a += 1) centre[a] /= inside;

  // Dentine of this tooth in each scan, from the part both show.
  const shared: Array<[number, number]> = [];
  const straight = nudged(matrix, centre, [0, 0, 0, 0, 0, 0]);
  for (const i of shell) {
    if (!core[i]) continue;
    const v = smoothSample(other, straight(at(i)));
    if (!Number.isNaN(v)) shared.push([greys.get(i)!, v]);
  }
  if (shared.length < 100) return nothing;
  const scaleOf = (s: DensityScan, dentine: number) => {
    const span = dentine - s.flesh;
    return span > 0 ? (v: number) => (v - s.flesh) / span : null;
  };
  const mine = scaleOf(own, median(shared.map((s) => s[0])));
  const theirs = scaleOf(other, median(shared.map((s) => s[1])));
  if (!mine || !theirs) return nothing;

  // Fit this tooth on its own: it may have moved, and the jaw's fit is only
  // good to a few tenths of a mm. Differences count up to a limit, so a real
  // change cannot drag the fit.
  const every = Math.max(1, Math.floor(shell.length / 2500));
  const probes = shell
    .filter((_, k) => k % every === 0)
    .map((i) => ({ p: at(i), v: mine(greys.get(i)!) }));
  const misfit = (pose: number[]) => {
    const map = nudged(matrix, centre, pose);
    let sum = 0;
    for (const { p, v } of probes) {
      const q = map(p);
      const w = sample(other, q[0], q[1], q[2]);
      sum += Number.isNaN(w) ? 0.4 : Math.min(0.4, Math.abs(v - theirs(w)));
    }
    return sum;
  };
  let pose = [0, 0, 0, 0, 0, 0];
  let best = misfit(pose);
  for (const step of [0.5, 0.25, 0.12])
    for (let round = 0, moved = true; moved && round < 12; round += 1) {
      moved = false;
      for (let k = 0; k < 6; k += 1)
        for (const sign of [1, -1]) {
          const next = [...pose];
          // A turn moves the root tip, some 8 mm away, by about one step.
          next[k] += sign * (k < 3 ? step : step / 8);
          if (Math.hypot(next[0], next[1], next[2]) > FURTHEST_MM) continue;
          const score = misfit(next);
          if (score < best) {
            best = score;
            pose = next;
            moved = true;
          }
        }
    }

  const map = nudged(matrix, centre, pose);
  const less = new Uint8Array(hull.length);
  const more = new Uint8Array(hull.length);
  let usable = 0;
  for (const i of shell) {
    if (!core[i]) continue;
    const p = at(i);
    const q = map(p);
    const w = smoothSample(other, q);
    if (Number.isNaN(w) || !inField(own, p) || !inField(other, q)) continue;
    usable += 1;
    const a = mine(greys.get(i)!);
    const b = theirs(w);
    if (a < DARK && b > DENSE) less[i] = 1;
    else if (b < DARK && a > DENSE) more[i] = 1;
  }
  const coverage = usable / inside;
  const area = (mask: Uint8Array): DensityArea | null => {
    const members = largestPart(mask, grid);
    const volumeMm3 = members.length * STEP ** 3;
    if (volumeMm3 < MIN_CHANGE_MM3) return null;
    const points = members.map(at);
    const middle = [0, 1, 2].map(
      (a) => points.reduce((sum, p) => sum + p[a], 0) / points.length,
    );
    const gap = (p: Vec3) =>
      Math.hypot(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]);
    const closest = points.reduce((x, y) => (gap(y) < gap(x) ? y : x));
    return {
      volumeMm3,
      voxel: closest.map((v, a) => Math.round(v / own.spacing[a])) as Vec3,
    };
  };
  return {
    coverage,
    // A change that was seen counts even when the rest was not covered.
    compared: coverage >= MIN_COVERAGE,
    less: area(less),
    more: area(more),
  };
}

function largestPart(mask: Uint8Array, [w, h, d]: Vec3): number[] {
  const seen = new Uint8Array(mask.length);
  const plane = w * h;
  let best: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    const members = [start];
    seen[start] = 1;
    for (let head = 0; head < members.length; head += 1) {
      const i = members[head];
      const x = i % w;
      const y = Math.floor(i / w) % h;
      const z = Math.floor(i / plane);
      for (const [ok, j] of [
        [x > 0, i - 1],
        [x < w - 1, i + 1],
        [y > 0, i - w],
        [y < h - 1, i + w],
        [z > 0, i - plane],
        [z < d - 1, i + plane],
      ] as Array<[boolean, number]>)
        if (ok && mask[j] && !seen[j]) {
          seen[j] = 1;
          members.push(j);
        }
    }
    if (members.length > best.length) best = members;
  }
  return best;
}
