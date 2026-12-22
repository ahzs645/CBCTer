import type { Vec3 } from "../../types";
import { fft3, powerOfTwo, type ComplexGrid } from "./fft3";

/**
 * Line up two scans of the same mouth from their voxels alone. The scans may
 * differ in machine, grey scale, voxel size, position and field of view, as
 * long as part of the mouth is in both. No outlines or tooth numbers needed.
 *
 * 1. Search: at a coarse grid, every trial rotation (and its mirror image) is
 *    slid over the other scan with a masked normalised cross-correlation
 *    (Padfield 2012), which scores only the part the scans share.
 * 2. Refine: the best places are polished at finer and finer grids.
 * 3. Decide: jaws are close to symmetric, so a mirrored fit can win a coarse
 *    search. Handedness is only judged at the finest grid.
 *
 * Positions are mm in each scan's own frame (voxel index × spacing). Matrices
 * are 4×4 row-major and map the "moving" scan onto the "fixed" one.
 */

export interface ScanGrid {
  voxels: ArrayLike<number>;
  dimensions: Vec3;
  spacing: Vec3;
  /**
   * mm position of voxel 0's centre (default 0). A reduced copy of a scan
   * starts a little inside the full one.
   */
  origin?: Vec3;
}

export type AlignQuality = "good" | "doubtful" | "failed";

export interface ScanAlignment {
  /** Moving mm → fixed mm. Has determinant −1 when `mirrored`. */
  matrix: number[];
  /** Correlation (0..1) of the shared part at the finest grid. */
  score: number;
  /** The best score with the opposite handedness. */
  otherHandScore: number;
  /** One scan is stored as the mirror image of the other. */
  mirrored: boolean;
  /** Part of the moving scan that lies inside the fixed one (0..1). */
  overlap: number;
  quality: AlignQuality;
}

/**
 * Real scans of one mouth from two machines score about 0.8. A place that is
 * not in the other scan scores about 0.5, and equally for both hands.
 */
const GOOD_SCORE = 0.65;
const POOR_SCORE = 0.5;
/**
 * How much more of the picture the wrong hand must leave unexplained
 * (1 − score) before the hands count as told apart. On real scans the right
 * place gives 1.4, a wrong place 1.0.
 */
const HAND_RATIO = 1.15;
/** Least part of the smaller scan's tissue that must be shared. */
const MIN_SHARED = 0.25;
/** Edge of the coarse search grid (voxels per axis, power of two). */
const SEARCH_GRID = 64;
const YAW = [-40, -20, 0, 20, 40];
const PITCH = [-20, 0, 20];
const KEEP_PER_HAND = 6;
const RAD = Math.PI / 180;

/** Block-averaged copy: `data` 0..1, `mask` 1 where the scan has tissue. */
interface Level {
  data: Float32Array;
  mask: Uint8Array;
  dims: Vec3;
  /** mm per voxel, and the mm position of voxel 0's centre. */
  step: Vec3;
  origin: Vec3;
}

type Mat3 = number[];
interface Pose {
  /** Rotation, times a mirror in x when `flip`. */
  linear: Mat3;
  shift: Vec3;
}

interface Greys {
  low: number;
  high: number;
  /** Voxels at or below this lie outside the scanned cylinder. */
  empty: number;
}

/** Grey range from the scanned part only: air fill and metal are ignored. */
export function scanGreys(scan: ScanGrid): Greys {
  const { voxels } = scan;
  const n = voxels.length;
  const stride = Math.max(1, Math.floor(n / 400_000));
  let empty = Infinity;
  for (let i = 0; i < n; i += stride) if (voxels[i] < empty) empty = voxels[i];
  const values: number[] = [];
  for (let i = 0; i < n; i += stride)
    if (voxels[i] > empty) values.push(voxels[i]);
  if (values.length < 100) return { low: empty, high: empty + 1, empty };
  const sorted = Float64Array.from(values).sort();
  const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))];
  const low = at(0.01);
  return { low, high: Math.max(low + 1, at(0.997)), empty };
}

function level(scan: ScanGrid, greys: Greys, targetMm: number): Level {
  const { voxels, dimensions, spacing } = scan;
  const factor = spacing.map((s, a) =>
    Math.max(1, Math.min(dimensions[a], Math.round(targetMm / s))),
  );
  const dims = dimensions.map((n, a) => Math.floor(n / factor[a])) as Vec3;
  const sum = new Float32Array(dims[0] * dims[1] * dims[2]);
  const count = new Uint16Array(sum.length);
  const span = greys.high - greys.low;
  for (let z = 0; z < dims[2] * factor[2]; z += 1)
    for (let y = 0; y < dims[1] * factor[1]; y += 1) {
      const row = (z * dimensions[1] + y) * dimensions[0];
      const out =
        (Math.floor(z / factor[2]) * dims[1] + Math.floor(y / factor[1])) *
        dims[0];
      for (let x = 0; x < dims[0]; x += 1)
        for (let k = 0; k < factor[0]; k += 1) {
          const value = voxels[row + x * factor[0] + k];
          if (value <= greys.empty) continue;
          sum[out + x] += Math.min(1, Math.max(0, (value - greys.low) / span));
          count[out + x] += 1;
        }
    }
  const full = factor[0] * factor[1] * factor[2];
  const mask = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i += 1) {
    if (count[i]) sum[i] /= count[i];
    mask[i] = count[i] > 0.9 * full ? 1 : 0;
  }
  return {
    data: sum,
    mask,
    dims,
    step: spacing.map((s, a) => s * factor[a]) as Vec3,
    origin: spacing.map((s, a) => ((factor[a] - 1) / 2) * s) as Vec3,
  };
}

/**
 * Light blur (1-2-1 along each axis, tissue only). Interpolating between raw
 * voxels averages their noise away, which would favour half-voxel offsets.
 */
function soften(l: Level): Level {
  let data = l.data;
  const strides = [1, l.dims[0], l.dims[0] * l.dims[1]];
  for (let axis = 0; axis < 3; axis += 1) {
    const stride = strides[axis];
    const n = l.dims[axis];
    const out = new Float32Array(data.length);
    for (let i = 0; i < data.length; i += 1) {
      const at = Math.floor(i / stride) % n;
      const before = at > 0 && l.mask[i - stride] ? data[i - stride] : data[i];
      const after =
        at < n - 1 && l.mask[i + stride] ? data[i + stride] : data[i];
      out[i] = (before + 2 * data[i] + after) / 4;
    }
    data = out;
  }
  return { ...l, data };
}

/** Trilinear value at an mm position; −1 where any corner is unscanned. */
function sample(l: Level, x: number, y: number, z: number): number {
  const { dims, step, origin, data, mask } = l;
  const fx = (x - origin[0]) / step[0];
  const fy = (y - origin[1]) / step[1];
  const fz = (z - origin[2]) / step[2];
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  if (ix < 0 || iy < 0 || iz < 0) return -1;
  if (ix >= dims[0] - 1 || iy >= dims[1] - 1 || iz >= dims[2] - 1) return -1;
  const i = (iz * dims[1] + iy) * dims[0] + ix;
  const j = i + dims[0];
  const k = i + dims[0] * dims[1];
  const m = k + dims[0];
  if (
    !(mask[i] && mask[i + 1] && mask[j] && mask[j + 1]) ||
    !(mask[k] && mask[k + 1] && mask[m] && mask[m + 1])
  )
    return -1;
  const u = fx - ix;
  const v = fy - iy;
  const w = fz - iz;
  const a = data[i] + (data[i + 1] - data[i]) * u;
  const b = data[j] + (data[j + 1] - data[j]) * u;
  const c = data[k] + (data[k + 1] - data[k]) * u;
  const d = data[m] + (data[m + 1] - data[m]) * u;
  const e = a + (b - a) * v;
  return e + (c + (d - c) * v - e) * w;
}

const times = (a: Mat3, b: Mat3): Mat3 =>
  [0, 1, 2].flatMap((r) =>
    [0, 1, 2].map(
      (c) =>
        a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c],
    ),
  );
const turn = (m: Mat3, v: ArrayLike<number>): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const transpose = (m: Mat3): Mat3 =>
  [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => m[i]);

/** Rotation by small angles (radians) about z, then x, then y. */
function rotation(yaw: number, pitch: number, roll: number): Mat3 {
  const [cz, sz] = [Math.cos(yaw), Math.sin(yaw)];
  const [cx, sx] = [Math.cos(pitch), Math.sin(pitch)];
  const [cy, sy] = [Math.cos(roll), Math.sin(roll)];
  return times(
    [cy, 0, sy, 0, 1, 0, -sy, 0, cy],
    times([1, 0, 0, 0, cx, -sx, 0, sx, cx], [cz, -sz, 0, sz, cz, 0, 0, 0, 1]),
  );
}

const middle = (scan: ScanGrid): Vec3 =>
  scan.dimensions.map((n, a) => ((n - 1) / 2) * scan.spacing[a]) as Vec3;

interface Candidate {
  pose: Pose;
  mirrored: boolean;
  score: number;
}

/** Slide every trial rotation of `moving` over `fixed`; best places first. */
function search(
  fixed: ScanGrid,
  moving: ScanGrid,
  greys: [Greys, Greys],
  onProgress?: (part: number) => void,
): Candidate[] {
  const size = (scan: ScanGrid) =>
    scan.dimensions.map((n, a) => n * scan.spacing[a]);
  const fixedSize = size(fixed);
  // A rotated scan fits the cube of its longest edge once its corners, which
  // hold no tissue in a cylindrical scan, are let go.
  const movingEdge = Math.max(...size(moving));
  const step = Math.max(
    2,
    ...fixedSize.map((edge) => (edge + movingEdge) / (SEARCH_GRID - 2)),
  );
  const f = level(fixed, greys[0], step);
  const m = level(moving, greys[1], step);
  const fixedDims = fixedSize.map((edge) =>
    Math.max(1, Math.floor(edge / step)),
  );
  const edge = Math.max(1, Math.floor(movingEdge / step));
  const grid = fixedDims.map((n) => powerOfTwo(n + edge));
  const total = grid[0] * grid[1] * grid[2];
  const blank = (): ComplexGrid => ({
    re: new Float32Array(total),
    im: new Float32Array(total),
  });
  // Two real images ride in one transform: values + i·mask, and values².
  const load = (
    dims: number[],
    read: (x: number, y: number, z: number) => number,
  ) => {
    const pair = blank();
    const square = blank();
    let tissue = 0;
    for (let z = 0; z < dims[2]; z += 1)
      for (let y = 0; y < dims[1]; y += 1)
        for (let x = 0; x < dims[0]; x += 1) {
          const value = read(x, y, z);
          if (value < 0) continue;
          const i = (z * grid[1] + y) * grid[0] + x;
          pair.re[i] = value;
          pair.im[i] = 1;
          square.re[i] = value * value;
          tissue += 1;
        }
    fft3(pair, grid);
    fft3(square, grid);
    return { pair, square, tissue };
  };
  const F = load(fixedDims, (x, y, z) =>
    sample(f, x * step, y * step, z * step),
  );
  const centre = middle(moving);
  const half = ((edge - 1) / 2) * step;
  const found: Candidate[] = [];
  const trials = [false, true].flatMap((mirrored) =>
    YAW.flatMap((yaw) => PITCH.map((pitch) => ({ mirrored, yaw, pitch }))),
  );
  trials.forEach(({ mirrored, yaw, pitch }, index) => {
    const spin = rotation(yaw * RAD, pitch * RAD, 0);
    const linear = mirrored ? times(spin, [-1, 0, 0, 0, 1, 0, 0, 0, 1]) : spin;
    const back = transpose(linear);
    const G = load([edge, edge, edge], (x, y, z) => {
      const p = turn(back, [x * step - half, y * step - half, z * step - half]);
      return sample(m, p[0] + centre[0], p[1] + centre[1], p[2] + centre[2]);
    });
    if (!G.tissue) return;
    // Correlation = F · conj(G). `split` separates the two packed images.
    const one = blank();
    const two = blank();
    const three = blank();
    for (let z = 0; z < grid[2]; z += 1)
      for (let y = 0; y < grid[1]; y += 1) {
        const row = (z * grid[1] + y) * grid[0];
        const mirror =
          (((grid[2] - z) % grid[2]) * grid[1] + ((grid[1] - y) % grid[1])) *
          grid[0];
        for (let x = 0; x < grid[0]; x += 1) {
          const i = row + x;
          const j = mirror + ((grid[0] - x) % grid[0]);
          const P = F.pair;
          const Q = G.pair;
          // Unpack values (f, g) and masks (m, n) of both scans.
          const fr = (P.re[i] + P.re[j]) / 2;
          const fi = (P.im[i] - P.im[j]) / 2;
          const mr = (P.im[i] + P.im[j]) / 2;
          const mi = (P.re[j] - P.re[i]) / 2;
          const gr = (Q.re[i] + Q.re[j]) / 2;
          const gi = (Q.im[i] - Q.im[j]) / 2;
          const nr = (Q.im[i] + Q.im[j]) / 2;
          const ni = (Q.re[j] - Q.re[i]) / 2;
          const qr = F.square.re[i];
          const qi = F.square.im[i];
          const hr = G.square.re[i];
          const hi = G.square.im[i];
          // Each sum is a product a·conj(b); two real sums ride as p + i·q.
          one.re[i] = mr * nr + mi * ni - (fi * gr - fr * gi); // count
          one.im[i] = mi * nr - mr * ni + (fr * gr + fi * gi); // Σfg
          two.re[i] = fr * nr + fi * ni - (mi * gr - mr * gi); // Σf
          two.im[i] = fi * nr - fr * ni + (mr * gr + mi * gi); // Σg
          three.re[i] = qr * nr + qi * ni - (mi * hr - mr * hi); // Σf²
          three.im[i] = qi * nr - qr * ni + (mr * hr + mi * hi); // Σg²
        }
      }
    fft3(one, grid, true);
    fft3(two, grid, true);
    fft3(three, grid, true);
    const least = MIN_SHARED * Math.min(F.tissue, G.tissue);
    let best = 0;
    let at = -1;
    for (let i = 0; i < total; i += 1) {
      const n = one.re[i];
      if (n < least) continue;
      const vf = three.re[i] - two.re[i] ** 2 / n;
      const vg = three.im[i] - two.im[i] ** 2 / n;
      if (vf < 1e-3 * n || vg < 1e-3 * n) continue;
      const score =
        (one.im[i] - (two.re[i] * two.im[i]) / n) / Math.sqrt(vf * vg);
      if (score > best) {
        best = score;
        at = i;
      }
    }
    onProgress?.((index + 1) / trials.length);
    if (at < 0) return;
    const cell = [
      at % grid[0],
      Math.floor(at / grid[0]) % grid[1],
      Math.floor(at / (grid[0] * grid[1])),
    ].map((v, a) => (v >= fixedDims[a] ? v - grid[a] : v));
    found.push({
      pose: { linear, shift: cell.map((v) => v * step + half) as Vec3 },
      mirrored,
      score: best,
    });
  });
  return found.sort((a, b) => b.score - a.score);
}

/** Scattered tissue points of a level, relative to the scan's middle. */
function scatter(l: Level, centre: Vec3, most: number) {
  const inside: number[] = [];
  for (let i = 0; i < l.mask.length; i += 1) if (l.mask[i]) inside.push(i);
  const n = Math.min(most, inside.length);
  const points = new Float32Array(n * 3);
  const values = new Float32Array(n);
  // Fixed pseudo-random order, so the same scans always give the same answer.
  let seed = 12345;
  for (let k = 0; k < n; k += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    const pick = k + (seed % (inside.length - k));
    [inside[k], inside[pick]] = [inside[pick], inside[k]];
    const i = inside[k];
    const x = i % l.dims[0];
    const y = Math.floor(i / l.dims[0]) % l.dims[1];
    const z = Math.floor(i / (l.dims[0] * l.dims[1]));
    points[k * 3] = x * l.step[0] + l.origin[0] - centre[0];
    points[k * 3 + 1] = y * l.step[1] + l.origin[1] - centre[1];
    points[k * 3 + 2] = z * l.step[2] + l.origin[2] - centre[2];
    values[k] = l.data[i];
  }
  return { points, values };
}

function correlate(
  fixed: Level,
  moving: { points: Float32Array; values: Float32Array },
  { linear: q, shift }: Pose,
): { score: number; overlap: number } {
  const { points, values } = moving;
  let n = 0;
  let sf = 0;
  let sg = 0;
  let sff = 0;
  let sgg = 0;
  let sfg = 0;
  for (let k = 0; k < values.length; k += 1) {
    const x = points[k * 3];
    const y = points[k * 3 + 1];
    const z = points[k * 3 + 2];
    const f = sample(
      fixed,
      q[0] * x + q[1] * y + q[2] * z + shift[0],
      q[3] * x + q[4] * y + q[5] * z + shift[1],
      q[6] * x + q[7] * y + q[8] * z + shift[2],
    );
    if (f < 0) continue;
    const g = values[k];
    n += 1;
    sf += f;
    sg += g;
    sff += f * f;
    sgg += g * g;
    sfg += f * g;
  }
  const overlap = n / Math.max(1, values.length);
  if (n < 200) return { score: 0, overlap };
  const vf = sff - (sf * sf) / n;
  const vg = sgg - (sg * sg) / n;
  if (vf <= 1e-9 || vg <= 1e-9) return { score: 0, overlap };
  return { score: (sfg - (sf * sg) / n) / Math.sqrt(vf * vg), overlap };
}

/** Middle, in the fixed scan, of the points both scans contain. */
function sharedMiddle(
  fixed: Level,
  { points }: { points: Float32Array },
  { linear, shift }: Pose,
): Vec3 {
  const sum = [0, 0, 0];
  let n = 0;
  for (let k = 0; k + 2 < points.length; k += 30) {
    const p = turn(linear, points.subarray(k, k + 3));
    const q = p.map((v, a) => v + shift[a]);
    if (sample(fixed, q[0], q[1], q[2]) < 0) continue;
    q.forEach((v, a) => (sum[a] += v));
    n += 1;
  }
  return (n ? sum.map((v) => v / n) : shift) as Vec3;
}

/** Pattern search over three turns and three shifts, halving the steps. */
function polish(
  fixed: Level,
  moving: { points: Float32Array; values: Float32Array },
  start: Pose,
  mm: number,
  smallest: number,
  reachMm: number,
  leastOverlap: number,
): { pose: Pose; score: number; overlap: number } {
  const rate = (pose: Pose) => {
    const result = correlate(fixed, moving, pose);
    return result.overlap < leastOverlap ? { ...result, score: 0 } : result;
  };
  let pose = start;
  let best = rate(pose);
  let stepMm = mm;
  // Turn about the middle of the shared part: about a far-off point, every
  // turn also shifts it and the search crawls.
  const pivot = sharedMiddle(fixed, moving, start);
  const move = (axis: number, sign: number): Pose => {
    if (axis >= 3) {
      const shift = [...pose.shift] as Vec3;
      shift[axis - 3] += sign * stepMm;
      return { linear: pose.linear, shift };
    }
    const angle = [0, 0, 0];
    angle[axis] = (sign * stepMm) / reachMm;
    const spin = rotation(angle[0], angle[1], angle[2]);
    const arm = pose.shift.map((v, a) => v - pivot[a]);
    return {
      linear: times(spin, pose.linear),
      shift: turn(spin, arm).map((v, a) => v + pivot[a]) as Vec3,
    };
  };
  for (let round = 0; round < 60 && stepMm >= smallest; round += 1) {
    let improved = false;
    const from = pose;
    for (let axis = 0; axis < 6; axis += 1)
      for (const sign of [1, -1]) {
        const next = move(axis, sign);
        const result = rate(next);
        if (result.score <= best.score + 1e-6) continue;
        pose = next;
        best = result;
        improved = true;
        break;
      }
    if (!improved) {
      stepMm /= 2;
      continue;
    }
    // Keep going the way that just paid off.
    const further = rate({
      linear: pose.linear,
      shift: pose.shift.map((v, a) => 2 * v - from.shift[a]) as Vec3,
    });
    if (further.score > best.score + 1e-6) {
      pose = {
        linear: pose.linear,
        shift: pose.shift.map((v, a) => 2 * v - from.shift[a]) as Vec3,
      };
      best = further;
    }
  }
  return { pose, ...best };
}

export function alignScans(
  fixed: ScanGrid,
  moving: ScanGrid,
  onProgress?: (part: number) => void,
): ScanAlignment {
  // The smaller scan is slid over the larger one, whichever was asked for.
  const volumeOf = (s: ScanGrid) =>
    s.dimensions.reduce((v, n, a) => v * n * s.spacing[a], 1);
  if (volumeOf(moving) > volumeOf(fixed) * 1.05) {
    const back = alignScans(moving, fixed, onProgress);
    return {
      ...back,
      matrix: invertPose(back.matrix),
      overlap: (back.overlap * volumeOf(fixed)) / volumeOf(moving),
    };
  }
  const greys: [Greys, Greys] = [scanGreys(fixed), scanGreys(moving)];
  const found = search(fixed, moving, greys, (part) =>
    onProgress?.(part * 0.7),
  );
  const centre = middle(moving);
  const reach =
    Math.hypot(...moving.dimensions.map((n, a) => n * moving.spacing[a])) / 4;
  const stages = [
    { mm: 1.6, points: 6000, keep: 3, first: 3, last: 0.4 },
    { mm: 0.8, points: 15000, keep: 2, first: 0.8, last: 0.1 },
    { mm: 0.45, points: 40000, keep: 1, first: 0.2, last: 0.02 },
  ];
  const finals: Array<{
    pose: Pose;
    score: number;
    overlap: number;
    mirrored: boolean;
  }> = [];
  const levels = stages.map((stage) => ({
    ...stage,
    fixed: soften(level(fixed, greys[0], stage.mm)),
    moving: scatter(
      soften(level(moving, greys[1], stage.mm)),
      centre,
      stage.points,
    ),
  }));
  for (const mirrored of [false, true]) {
    let list = found
      .filter((c) => c.mirrored === mirrored)
      .slice(0, KEEP_PER_HAND)
      .map((c) => ({ pose: c.pose, score: c.score, overlap: 0 }));
    for (const stage of levels)
      list = list
        .map((c) =>
          polish(
            stage.fixed,
            stage.moving,
            c.pose,
            stage.first,
            stage.last,
            reach,
            MIN_SHARED * 0.8,
          ),
        )
        .sort((a, b) => b.score - a.score)
        .slice(0, stage.keep);
    if (list[0]) finals.push({ ...list[0], mirrored });
    onProgress?.(mirrored ? 1 : 0.85);
  }
  finals.sort((a, b) => b.score - a.score);
  const best = finals[0];
  if (!best) throw new Error("The two scans share too little to line them up.");
  const { linear: q, shift } = best.pose;
  const from = moving.origin ?? [0, 0, 0];
  const to = fixed.origin ?? [0, 0, 0];
  const offset = turn(
    q,
    centre.map((v, a) => v + from[a]),
  );
  const otherHandScore = finals[1]?.score ?? 0;
  const oneHand = 1 - otherHandScore >= HAND_RATIO * (1 - best.score);
  return {
    matrix: [0, 1, 2]
      .flatMap((r) => [
        q[r * 3],
        q[r * 3 + 1],
        q[r * 3 + 2],
        shift[r] - offset[r] + to[r],
      ])
      .concat([0, 0, 0, 1]),
    score: best.score,
    otherHandScore,
    mirrored: best.mirrored,
    overlap: best.overlap,
    quality:
      best.score < POOR_SCORE || (best.score < GOOD_SCORE && !oneHand)
        ? "failed"
        : best.score < GOOD_SCORE || !oneHand
          ? "doubtful"
          : "good",
  };
}

/** Inverse of a rotation (or mirror) plus shift, 4×4 row-major. */
export function invertPose(m: ArrayLike<number>): number[] {
  const q = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const t = turn(q, [m[3], m[7], m[11]]);
  return [
    q[0],
    q[1],
    q[2],
    -t[0],
    q[3],
    q[4],
    q[5],
    -t[1],
    q[6],
    q[7],
    q[8],
    -t[2],
    0,
    0,
    0,
    1,
  ];
}

export function movePoint(m: ArrayLike<number>, p: ArrayLike<number>): Vec3 {
  return [0, 4, 8].map(
    (r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3],
  ) as Vec3;
}
