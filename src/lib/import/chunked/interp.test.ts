import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../types';
import { decodeInterp, encodeInterp, useInterpWasm } from './interp';

const count = (s: Vec3) => s[0] * s[1] * s[2];
function noise(
  shape: Vec3,
  make: (x: number, y: number, z: number, r: number) => number,
) {
  const out = new Int16Array(count(shape));
  let seed = 7;
  let i = 0;
  for (let z = 0; z < shape[2]; z++)
    for (let y = 0; y < shape[1]; y++)
      for (let x = 0; x < shape[0]; x++) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        out[i++] = make(x, y, z, (seed >>> 8) / 2 ** 24);
      }
  return out;
}
function everySecond(words: Int16Array | Uint16Array, [w, h, d]: Vec3) {
  const out: number[] = [];
  for (let z = 0; z < d; z += 2)
    for (let y = 0; y < h; y += 2)
      for (let x = 0; x < w; x += 2) out.push(words[(z * h + y) * w + x]);
  return words instanceof Int16Array
    ? Int16Array.from(out)
    : Uint16Array.from(out);
}
const tissue = (x: number, y: number, z: number, r: number) =>
  900 * Math.sin(x / 9) + 500 * Math.cos((y + z) / 11) + 90 * (r - 0.5);

/** `toEqual` walks a quarter of a million voxels one by one. */
function expectSame(a: Int16Array | Uint16Array, b: Int16Array | Uint16Array) {
  expect(a.constructor).toBe(b.constructor);
  expect(a.length).toBe(b.length);
  expect(a.findIndex((value, i) => value !== b[i])).toBe(-1);
}

describe('interp-2x blocks', () => {
  it.each<
    [
      string,
      Vec3,
      number | null,
      (x: number, y: number, z: number, r: number) => number,
    ]
  >([
    ['tissue', [64, 64, 64], null, tissue],
    ['odd edges', [21, 33, 7], null, tissue],
    ['one voxel wide', [1, 9, 4], null, tissue],
    ['a flat slab', [5, 1, 1], null, tissue],
    ['a single voxel', [1, 1, 1], null, tissue],
    [
      'full-range noise',
      [32, 17, 12],
      null,
      (_x, _y, _z, r) => r * 65535 - 32768,
    ],
    ['all padding', [16, 16, 16], -32768, () => -32768],
    ['no padding value', [16, 16, 16], null, (x) => (x < 5 ? -32768 : 32767)],
    [
      'a round field of view',
      [48, 48, 20],
      -32768,
      (x, y, z, r) =>
        Math.hypot(x - 24, y - 24) > 22 ? -32768 : tissue(x, y, z, r),
    ],
  ])('restores every word: %s', async (_name, shape, paddingValue, make) => {
    const signed = noise(shape, make);
    const unsigned = Uint16Array.from(signed);
    for (const words of [signed, unsigned]) {
      const dtype = words === signed ? 'int16' : 'uint16';
      const pad =
        paddingValue === null || words === signed ? paddingValue : 32768;
      const detail = { shape, levels: 1, known: true, paddingValue: pad };
      const base = { shape, levels: 2, known: false, paddingValue: pad };
      expectSame(
        await decodeInterp(
          await encodeInterp(words, detail),
          detail,
          dtype,
          everySecond(words, shape),
        ),
        words,
      );
      expectSame(
        await decodeInterp(await encodeInterp(words, base), base, dtype),
        words,
      );
    }
  });
  it('gives the same bytes with and without WebAssembly', async () => {
    const shape: Vec3 = [61, 64, 23];
    const options = { shape, levels: 2, known: false, paddingValue: null };
    const words = noise(shape, tissue);
    const fast = await encodeInterp(words, options);
    useInterpWasm(false);
    try {
      expect(await encodeInterp(words, options)).toEqual(fast);
      expectSame(await decodeInterp(fast, options, 'int16'), words);
    } finally {
      useInterpWasm(true);
    }
  });
  it('is much smaller than the plain words and rejects damaged data', async () => {
    const shape: Vec3 = [64, 64, 64];
    const words = noise(shape, tissue);
    const options = { shape, levels: 1, known: true, paddingValue: null };
    const packed = await encodeInterp(words, options);
    expect(packed.length).toBeLessThan(words.byteLength * 0.45);
    const coarse = everySecond(words, shape);
    await expect(
      decodeInterp(packed.subarray(0, -1), options, 'int16', coarse),
    ).rejects.toThrow();
    await expect(decodeInterp(packed, options, 'int16')).rejects.toThrow(
      /Damaged/,
    );
  });
});
