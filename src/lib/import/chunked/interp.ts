import Zstd from 'numcodecs/zstd';
import type { Vec3 } from '../../../types';
import type { NativeVoxelMetadata } from '../../volume/native';
import { INTERP_WASM } from './interpWasm';
import { zstdContentSize } from './zstdFrame';

/**
 * "interp-2x": lossless prediction from coarse to fine.
 *
 * Every second voxel in each direction is known first (for a scan block that
 * is the preview, so the preview is not stored twice). The voxels in between
 * are filled in seven passes. A pass predicts a voxel from seven pairs of
 * opposite neighbours that are already known, with weights fitted to the
 * block, and only the small difference is stored. Most of that is noise: its
 * low bits are written as they are, the rest as one byte per voxel for Zstd.
 *
 * Predictions are exact integers in doubles, so every device restores the
 * same words. `scripts/cbct_codec.py` is the Python reader and
 * docs/scan-package.md describes the bytes.
 */
type Words = Int16Array | Uint16Array;
type DType = NativeVoxelMetadata['dtype'];
type Zyx = [number, number, number];

const PASS_ORDER: Zyx[] = [
  [1, 1, 1],
  [0, 1, 1],
  [1, 0, 1],
  [1, 1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const PAIRS = 7;
/** Neighbours reach three voxels past a block edge; the edge is mirrored. */
const APRON = 3;
const UNIT = 4096;
const ESCAPE = 255;
/** At most this many voxels per pass are used to fit the weights. */
const FIT_SAMPLES = 6000;

const passId = (z: number, y: number, x: number) =>
  PASS_ORDER.findIndex(
    (p) => p[0] === (z & 1) && p[1] === (y & 1) && p[2] === (x & 1),
  );

/** The seven nearest known pairs per pass, ties in z, y, x order. */
const NEIGHBOURS: Zyx[][] = PASS_ORDER.map((at, pass) => {
  const found: Zyx[] = [];
  for (let z = -APRON; z <= APRON; z++)
    for (let y = -APRON; y <= APRON; y++)
      for (let x = -APRON; x <= APRON; x++) {
        const firstOfPair = z > 0 || (z === 0 && (y > 0 || (y === 0 && x > 0)));
        if (firstOfPair && passId(at[0] + z, at[1] + y, at[2] + x) < pass)
          found.push([z, y, x]);
      }
  const far = (o: Zyx) => o[0] * o[0] + o[1] * o[1] + o[2] * o[2];
  // Array.sort is stable, so equal distances keep the loop order.
  return found.sort((a, b) => far(a) - far(b)).slice(0, PAIRS);
});

interface Grid {
  shape: Vec3;
  sy: number;
  sz: number;
  origin: number;
  size: number;
  /** Mirrored edge copies, grouped by the pass that fills their source. */
  edges: Array<{ to: Int32Array; from: Int32Array }>;
}
const grids = new Map<string, Grid>();

function mirror(i: number, n: number): number {
  if (n === 1) return 0;
  while (i < 0 || i >= n) i = i < 0 ? -i : 2 * (n - 1) - i;
  return i;
}

function gridFor(shape: Vec3): Grid {
  const key = shape.join();
  const known = grids.get(key);
  if (known) return known;
  const [w, h, d] = shape;
  const sy = w + 2 * APRON;
  const sz = sy * (h + 2 * APRON);
  const origin = APRON * (1 + sy + sz);
  const to: number[][] = Array.from({ length: 8 }, () => []);
  const from: number[][] = Array.from({ length: 8 }, () => []);
  for (let z = -APRON; z < d + APRON; z++)
    for (let y = -APRON; y < h + APRON; y++) {
      const inside = z >= 0 && z < d && y >= 0 && y < h;
      for (let x = -APRON; x < w + APRON; x++) {
        if (inside && x === 0) x = w;
        const mz = mirror(z, d);
        const my = mirror(y, h);
        const mx = mirror(x, w);
        const group = passId(mz, my, mx) + 1;
        to[group].push(origin + z * sz + y * sy + x);
        from[group].push(origin + mz * sz + my * sy + mx);
      }
    }
  const grid: Grid = {
    shape,
    sy,
    sz,
    origin,
    size: sz * (d + 2 * APRON),
    edges: to.map((list, i) => ({
      to: Int32Array.from(list),
      from: Int32Array.from(from[i]),
    })),
  };
  // A scan has at most a handful of block shapes.
  if (grids.size > 64) grids.clear();
  grids.set(key, grid);
  return grid;
}

function mirrorEdges(work: Int32Array, grid: Grid, group: number) {
  const { to, from } = grid.edges[group];
  for (let i = 0; i < to.length; i++) work[to[i]] = work[from[i]];
}

const halfOf = (n: number) => Math.ceil(n / 2);
const half = (shape: Vec3) => shape.map(halfOf) as Vec3;
const voxels = (shape: Vec3) => shape[0] * shape[1] * shape[2];

/** Every second element of an x-fastest block. */
export function everySecond<T extends Words | Uint8Array | Int32Array>(
  data: T,
  shape: Vec3,
): T {
  const [w, h, d] = shape;
  const out = new (data.constructor as new (n: number) => T)(
    voxels(half(shape)),
  );
  let i = 0;
  for (let z = 0; z < d; z += 2)
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) out[i++] = data[(z * h + y) * w + x];
  return out;
}

/** A work area with the coarse voxels set and everything else at `fill`. */
function startGrid(coarse: Int32Array, shape: Vec3, fill: number) {
  const grid = gridFor(shape);
  const work = workArea(grid.size).fill(fill);
  const [w, h, d] = shape;
  let i = 0;
  for (let z = 0; z < d; z += 2)
    for (let y = 0; y < h; y += 2) {
      const row = grid.origin + z * grid.sz + y * grid.sy;
      for (let x = 0; x < w; x += 2) work[row + x] = coarse[i++];
    }
  mirrorEdges(work, grid, 0);
  return { grid, work };
}

const offsets = (grid: Grid, pass: number) =>
  NEIGHBOURS[pass].map(([z, y, x]) => z * grid.sz + y * grid.sy + x);

function fitWeights(
  work: Int32Array,
  data: Int32Array,
  grid: Grid,
  pass: number,
  padding: Uint8Array | null,
): number[] {
  const [w, h, d] = grid.shape;
  const at = PASS_ORDER[pass];
  const o = offsets(grid, pass);
  const count = voxels(
    [w - at[2], h - at[1], d - at[0]].map((n) => Math.ceil(n / 2)) as Vec3,
  );
  // An odd step does not lock onto one column of the block.
  const step = Math.floor(count / FIT_SAMPLES) | 1;
  const m = Array.from({ length: PAIRS }, () => new Float64Array(PAIRS + 1));
  const v = new Float64Array(PAIRS);
  let n = 0;
  let used = 0;
  for (let z = at[0]; z < d; z += 2)
    for (let y = at[1]; y < h; y += 2)
      for (let x = at[2]; x < w; x += 2) {
        if (n++ % step) continue;
        const i = (z * h + y) * w + x;
        if (padding && padding[i]) continue;
        const p = grid.origin + z * grid.sz + y * grid.sy + x;
        for (let a = 0; a < PAIRS; a++) v[a] = work[p + o[a]] + work[p - o[a]];
        for (let a = 0; a < PAIRS; a++) {
          for (let b = a; b < PAIRS; b++) m[a][b] += v[a] * v[b];
          m[a][PAIRS] += v[a] * data[i];
        }
        used++;
      }
  if (!used) return new Array<number>(PAIRS).fill(0);
  for (let a = 0; a < PAIRS; a++) {
    for (let b = 0; b < a; b++) m[a][b] = m[b][a];
    m[a][a] += 1 + used * 0.01;
  }
  // The matrix is symmetric and positive definite, so no pivoting is needed.
  for (let a = 0; a < PAIRS; a++)
    for (let r = a + 1; r < PAIRS; r++) {
      const f = m[r][a] / m[a][a];
      for (let c = a; c <= PAIRS; c++) m[r][c] -= f * m[a][c];
    }
  const weights = new Array<number>(PAIRS).fill(0);
  for (let a = PAIRS - 1; a >= 0; a--) {
    let s = m[a][PAIRS];
    for (let b = a + 1; b < PAIRS; b++) s -= m[a][b] * weights[b];
    weights[a] = s / m[a][a];
  }
  return weights.map((c) =>
    Math.max(-32768, Math.min(32767, Math.round(c * UNIT) || 0)),
  );
}

/** Shared with the WebAssembly row, when the browser can run it. */
const WORK_AT = 4096;
const scratch: {
  memory?: WebAssembly.Memory;
  guessRow?: (p: number, count: number, out: number) => void;
  buffer: ArrayBuffer;
} = { buffer: new ArrayBuffer(0) };
let wasmTried = false;

/** Only for tests: `false` forces the plain JavaScript route. */
export function useInterpWasm(on: boolean) {
  scratch.memory = undefined;
  scratch.guessRow = undefined;
  wasmTried = !on;
}

/** The one work area; it is only used between two awaits. */
function workArea(size: number): Int32Array {
  if (!wasmTried) {
    wasmTried = true;
    try {
      const memory = new WebAssembly.Memory({ initial: 32 });
      const code = Uint8Array.from(atob(INTERP_WASM), (c) => c.charCodeAt(0));
      const { exports } = new WebAssembly.Instance(
        new WebAssembly.Module(code),
        { env: { memory } },
      );
      scratch.memory = memory;
      scratch.guessRow = exports.guessRow as typeof scratch.guessRow;
    } catch {
      // Older browsers without SIMD use the JavaScript row below.
    }
  }
  const bytes = WORK_AT + size * 4;
  const { memory } = scratch;
  if (memory) {
    const missing = bytes - memory.buffer.byteLength;
    if (missing > 0) memory.grow(Math.ceil(missing / 65536));
    scratch.buffer = memory.buffer;
  } else if (scratch.buffer.byteLength < bytes)
    scratch.buffer = new ArrayBuffer(bytes);
  return new Int32Array(scratch.buffer, WORK_AT, size);
}

/** Guesses for `count` voxels, two apart, from the known pairs around them. */
function guessRow(
  work: Int32Array,
  p: number,
  count: number,
  o: number[],
  c: number[],
  out: Int32Array,
) {
  for (let i = 0; i < count; i++, p += 2) {
    let sum = UNIT / 2;
    for (let k = 0; k < PAIRS; k++)
      sum += c[k] * (work[p + o[k]] + work[p - o[k]]);
    out[i] = Math.max(-32768, Math.min(65535, Math.floor(sum / UNIT)));
  }
}

/**
 * Fill one pass. Without `data`, `values` holds the differences and the
 * voxels are restored from them; with `data`, its voxels are taken and
 * `values` receives the differences.
 */
function runPass(
  work: Int32Array,
  grid: Grid,
  pass: number,
  weights: number[],
  mask: Uint8Array | null,
  values: Int32Array,
  data: Int32Array | null,
): number {
  const [w, h, d] = grid.shape;
  const at = PASS_ORDER[pass];
  const o = offsets(grid, pass);
  const count = halfOf(w - at[2]);
  // The guesses sit between the weights and the work area.
  const guess = new Int32Array(scratch.buffer, 64, 256);
  // 16-bit words are at most 65535 from zero. The WebAssembly row adds up in
  // 32 bits, so weights that could overflow it take the JavaScript route.
  const fits =
    count <= 256 &&
    2 * 65535 * weights.reduce((sum, c) => sum + Math.abs(c), 0) + UNIT <
      2 ** 31;
  const fast = fits ? scratch.guessRow : undefined;
  if (fast) {
    const setup = new Int32Array(scratch.buffer, 0, 16);
    setup.set(weights);
    setup.set(
      o.map((n) => n * 4),
      8,
    );
  }
  let n = 0;
  for (let z = at[0]; z < d; z += 2)
    for (let y = at[1]; y < h; y += 2) {
      let i = (z * h + y) * w + at[2];
      let p = grid.origin + z * grid.sz + y * grid.sy + at[2];
      if (fast) fast(WORK_AT + p * 4, count, 64);
      else guessRow(work, p, count, o, weights, guess);
      if (mask) {
        for (let k = 0; k < count; k++, p += 2, i += 2) {
          if (mask[i]) continue; // already `fill`
          if (data) {
            work[p] = data[i];
            values[n++] = data[i] - guess[k];
          } else work[p] = guess[k] + values[n++];
        }
      } else if (data) {
        for (let k = 0; k < count; k++, p += 2, i += 2) {
          work[p] = data[i];
          values[n++] = data[i] - guess[k];
        }
      } else
        for (let k = 0; k < count; k++, p += 2)
          work[p] = guess[k] + values[n++];
    }
  return n;
}

const packers = new Map<number, ReturnType<typeof Zstd.fromConfig>>();
function zstd(level: number) {
  let codec = packers.get(level);
  if (!codec)
    packers.set(level, (codec = Zstd.fromConfig({ id: 'zstd', level })));
  return codec;
}

class Bytes {
  data: Uint8Array;
  length = 0;
  constructor(size: number) {
    this.data = new Uint8Array(size);
  }
  push(value: number) {
    if (this.length === this.data.length) {
      const bigger = new Uint8Array(this.data.length * 2 + 64);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = value;
  }
  word(value: number, bytes: number) {
    for (let i = 0; i < bytes; i++) this.push((value >> (8 * i)) & 255);
  }
  done() {
    return this.data.subarray(0, this.length);
  }
}

/** `levels` halvings are stored; with `known`, the coarsest one is not. */
export interface InterpOptions {
  shape: Vec3;
  levels: number;
  /** The reader already has every second voxel (from the preview). */
  known: boolean;
  paddingValue: number | null;
}

export async function encodeInterp(
  words: Words,
  { shape, levels, known, paddingValue }: InterpOptions,
): Promise<Uint8Array> {
  const count = voxels(shape);
  if (words.length !== count) throw new Error('Block size mismatch.');
  const data = Int32Array.from(words);
  let padding: Uint8Array | null = null;
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < count; i++)
    if (data[i] === paddingValue) (padding ??= new Uint8Array(count))[i] = 1;
    else {
      sum += data[i];
      valid++;
    }
  // Voxels outside the scanned area take a plain value for the prediction.
  const fill = valid ? Math.round(sum / valid) : 0;
  if (padding) for (let i = 0; i < count; i++) if (padding[i]) data[i] = fill;

  const head = new Bytes(count + (padding ? count >> 3 : 0) + 4096);
  head.push(padding ? 1 : 0);
  head.word(fill, 4);
  if (padding)
    for (let i = 0; i < count; i += 8) {
      let byte = 0;
      for (let b = 0; b < 8 && i + b < count; b++) byte |= padding[i + b] << b;
      head.push(byte);
    }

  const steps = [{ shape, data, padding }];
  for (let i = 1; i <= levels; i++) {
    const last = steps[i - 1];
    steps.push({
      shape: half(last.shape),
      data: everySecond(last.data, last.shape),
      padding: last.padding && everySecond(last.padding, last.shape),
    });
  }
  if (!known) for (const value of steps[levels].data) head.word(value, 4);

  const symbols = new Bytes(count);
  const escapes: number[] = [];
  const low = new Bytes(count);
  let bits = 0;
  let held = 0;
  const difference = new Int32Array(count);
  for (let level = levels - 1; level >= 0; level--) {
    const step = steps[level];
    const [w, h, d] = step.shape;
    const { grid, work } = startGrid(steps[level + 1].data, step.shape, fill);
    for (let pass = 0; pass < PASS_ORDER.length; pass++) {
      const at = PASS_ORDER[pass];
      if (at[0] >= d || at[1] >= h || at[2] >= w) continue;
      const weights = fitWeights(work, step.data, grid, pass, step.padding);
      const n = runPass(
        work,
        grid,
        pass,
        weights,
        step.padding,
        difference,
        step.data,
      );
      let total = 0;
      for (let i = 0; i < n; i++) total += Math.abs(difference[i]);
      mirrorEdges(work, grid, pass + 1);
      const k = n ? Math.max(0, Math.floor(Math.log2(total / n + 1)) - 3) : 0;
      head.push(k);
      for (const c of weights) head.word(c, 2);
      const mask = (1 << k) - 1;
      for (let i = 0; i < n; i++) {
        const value = (difference[i] << 1) ^ (difference[i] >> 31);
        const top = value >>> k;
        if (top >= ESCAPE) {
          symbols.push(ESCAPE);
          escapes.push(value);
          continue;
        }
        symbols.push(top);
        held |= (value & mask) << bits;
        bits += k;
        while (bits >= 8) {
          low.push(held & 255);
          held >>>= 8;
          bits -= 8;
        }
      }
    }
  }
  if (bits) low.push(held & 255);
  for (const byte of symbols.done()) head.push(byte);
  for (const value of escapes) head.word(value, 4);
  const packed = await zstd(1).encode(head.done().slice());
  const out = new Uint8Array(4 + packed.length + low.length);
  new DataView(out.buffer).setUint32(0, packed.length, true);
  out.set(packed, 4);
  out.set(low.done(), 4 + packed.length);
  return out;
}

const damaged = () => new Error('Damaged scan block.');

export async function decodeInterp(
  bytes: Uint8Array,
  { shape, levels, known, paddingValue }: InterpOptions,
  dtype: DType,
  coarse?: Words,
): Promise<Words> {
  const count = voxels(shape);
  const shapes = [shape];
  for (let i = 1; i <= levels; i++) shapes.push(half(shapes[i - 1]));
  const rootCount = voxels(shapes[levels]);
  if (bytes.length < 5 || (known && coarse?.length !== rootCount))
    throw damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packedLength = view.getUint32(0, true);
  if (packedLength > bytes.length - 4) throw damaged();
  const packed = bytes.subarray(4, 4 + packedLength);
  // Check the declared size before the decoder allocates it.
  if (zstdContentSize(packed) > 7 * count + 4096) throw damaged();
  const head = await zstd(1).decode(packed);
  const headView = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (head.length < 5) throw damaged();
  const fill = headView.getInt32(1, true);
  let at = 5;
  let padding: Uint8Array | null = null;
  if (head[0] & 1) {
    if (paddingValue === null) throw damaged();
    padding = new Uint8Array(count);
    for (let i = 0; i < count; i++)
      padding[i] = (head[at + (i >> 3)] >> (i & 7)) & 1;
    at += Math.ceil(count / 8);
  }
  const masks = [padding];
  for (let i = 1; i <= levels; i++) {
    const last = masks[i - 1];
    masks.push(last && everySecond(last, shapes[i - 1]));
  }
  let current = new Int32Array(rootCount);
  if (known) {
    const mask = masks[levels];
    for (let i = 0; i < rootCount; i++)
      current[i] = mask && mask[i] ? fill : coarse![i];
  } else {
    if (at + 4 * rootCount > head.length) throw damaged();
    for (let i = 0; i < rootCount; i++, at += 4)
      current[i] = headView.getInt32(at, true);
  }

  // The settings of all passes come first, then all symbols, then escapes.
  const passes = PASS_ORDER.map((_, pass) => pass);
  const fits = (level: number, pass: number) =>
    PASS_ORDER[pass].every((n, axis) => n < shapes[level][2 - axis]);
  let settings = at;
  for (let level = 0; level < levels; level++)
    at += passes.filter((pass) => fits(level, pass)).length * (1 + 2 * PAIRS);
  let symbol = at;
  let stored = 0;
  for (let i = 0; i < count; i++) if (!padding || !padding[i]) stored++;
  const root = masks[levels];
  for (let i = 0; i < rootCount; i++) if (!root || !root[i]) stored--;
  let escape = symbol + stored;
  if (escape > head.length) throw damaged();

  let low = 4 + packedLength;
  const difference = new Int32Array(count);
  let bits = 0;
  let held = 0;
  for (let level = levels - 1; level >= 0; level--) {
    const [w, h, d] = shapes[level];
    const mask = masks[level];
    const { grid, work } = startGrid(current, shapes[level], fill);
    for (const pass of passes) {
      if (!fits(level, pass)) continue;
      const at = PASS_ORDER[pass];
      const k = head[settings];
      if (k > 16) throw damaged();
      const weights = passes.map((i) =>
        headView.getInt16(settings + 1 + 2 * i, true),
      );
      settings += 1 + 2 * PAIRS;
      let n = voxels([w - at[2], h - at[1], d - at[0]].map(halfOf) as Vec3);
      if (mask) {
        n = 0;
        for (let z = at[0]; z < d; z += 2)
          for (let y = at[1]; y < h; y += 2)
            for (let x = at[2]; x < w; x += 2)
              if (!mask[(z * h + y) * w + x]) n++;
      }
      const lowMask = (1 << k) - 1;
      for (let i = 0; i < n; i++) {
        let value = head[symbol++];
        if (value === ESCAPE) {
          if (escape + 4 > head.length) throw damaged();
          value = headView.getInt32(escape, true);
          escape += 4;
        } else {
          while (bits < k) {
            held |= bytes[low++] << bits;
            bits += 8;
          }
          value = (value << k) | (held & lowMask);
          held >>>= k;
          bits -= k;
        }
        difference[i] = (value >>> 1) ^ -(value & 1);
      }
      runPass(work, grid, pass, weights, mask, difference, null);
      mirrorEdges(work, grid, pass + 1);
    }
    current = new Int32Array(w * h * d);
    for (let z = 0, i = 0; z < d; z++)
      for (let y = 0; y < h; y++, i += w) {
        const row = grid.origin + z * grid.sz + y * grid.sy;
        current.set(work.subarray(row, row + w), i);
      }
  }
  if (escape !== head.length || low !== bytes.length) throw damaged();
  const out =
    dtype === 'int16' ? new Int16Array(count) : new Uint16Array(count);
  out.set(current);
  if (padding)
    for (let i = 0; i < count; i++) if (padding[i]) out[i] = paddingValue!;
  return out;
}
