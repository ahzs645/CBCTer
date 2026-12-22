import Zstd from 'numcodecs/zstd';
import type { Vec3 } from '../../../types';
import type { NativeVoxelMetadata } from '../../volume/native';
import { zstdContentSize } from './zstdFrame';
import { codedMeta, toSteps } from './rounding';
import { decodeInterp, encodeInterp, everySecond } from './interp';
let codec: ReturnType<typeof Zstd.fromConfig> | undefined;
function zstd() {
  return (codec ??= Zstd.fromConfig({ id: 'zstd', level: 3 }));
}
/** Modular uint16 differences restart on every row inside every block. */
export function predictAndShuffle(
  words: Int16Array | Uint16Array,
  width: number,
): Uint8Array {
  const out = new Uint8Array(words.length * 2);
  for (let i = 0; i < words.length; i++) {
    const delta = (words[i] - (i % width ? words[i - 1] : 0)) & 65535;
    out[i] = delta & 255;
    out[words.length + i] = delta >>> 8;
  }
  return out;
}
export function restoreWords(
  bytes: Uint8Array,
  width: number,
  dtype: NativeVoxelMetadata['dtype'],
): Int16Array | Uint16Array {
  if (bytes.length % 2) throw new Error('Invalid chunk word length.');
  const n = bytes.length / 2;
  const out = dtype === 'int16' ? new Int16Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++)
    out[i] =
      ((bytes[i] | (bytes[n + i] << 8)) + (i % width ? out[i - 1] : 0)) & 65535;
  return out;
}
export async function encodeChunk(
  words: Int16Array | Uint16Array,
  width: number,
) {
  return await zstd().encode(predictAndShuffle(words, width));
}
export async function decodeChunk(
  bytes: Uint8Array,
  shape: number[],
  dtype: NativeVoxelMetadata['dtype'],
) {
  const n = shape.reduce((a, b) => a * b, 1);
  // Inspect the frame's declared content size before WASM can allocate it.
  // The reader additionally constrains encoded length and canonical block shape.
  if (zstdContentSize(bytes) !== n * 2)
    throw new Error('Zstd frame content size does not match its chunk.');
  const decoded = await zstd().decode(bytes);
  if (decoded.length !== n * 2)
    throw new Error('Decoded chunk size does not match its geometry.');
  return restoreWords(decoded, shape[0], dtype);
}
/**
 * A version 3 block: `base` holds every second voxel and goes into the
 * preview file, `detail` the voxels in between.
 */
export async function encodeScanBlock(
  native: Int16Array | Uint16Array,
  shape: Vec3,
  v: Pick<NativeVoxelMetadata, 'dtype' | 'paddingValue' | 'rounding'>,
) {
  const words = toSteps(native, v);
  const { paddingValue } = codedMeta(v);
  const [detail, base] = await Promise.all([
    encodeInterp(words, { shape, levels: 1, known: true, paddingValue }),
    encodeInterp(everySecond(words, shape), {
      shape: baseShape(shape),
      levels: 2,
      known: false,
      paddingValue,
    }),
  ]);
  return { detail, base };
}
export const baseShape = (shape: Vec3) =>
  shape.map((n) => Math.ceil(n / 2)) as Vec3;
/** Both decoders return step numbers for a rounded scan (`fromSteps`). */
export const decodeBase = (
  frame: Uint8Array,
  shape: Vec3,
  v: Pick<NativeVoxelMetadata, 'dtype' | 'paddingValue' | 'rounding'>,
) =>
  decodeInterp(
    frame,
    {
      shape: baseShape(shape),
      levels: 2,
      known: false,
      paddingValue: codedMeta(v).paddingValue,
    },
    v.dtype,
  );
export const decodeDetail = (
  bytes: Uint8Array,
  base: Int16Array | Uint16Array,
  shape: Vec3,
  v: Pick<NativeVoxelMetadata, 'dtype' | 'paddingValue' | 'rounding'>,
) =>
  decodeInterp(
    bytes,
    { shape, levels: 1, known: true, paddingValue: codedMeta(v).paddingValue },
    v.dtype,
    base,
  );
export async function sha256(data: ArrayBufferView): Promise<string> {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (!globalThis.crypto?.subtle)
    throw new Error('Streamable scan packages require HTTPS or localhost.');
  const hash = await crypto.subtle.digest(
    'SHA-256',
    bytes as Uint8Array<ArrayBuffer>,
  );
  return Array.from(new Uint8Array(hash), (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('');
}
