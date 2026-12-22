import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../types";
import { alignScans, invertPose, movePoint, type ScanGrid } from "./alignScans";
import { fft3 } from "./fft3";
import { linkedScan, linkedSlice, sharedPoints, unionBox } from "./linkedSlice";

/** A lopsided "jaw": blobs of different size along an arch, plus a bar. */
const BLOBS: Array<[number, number, number, number, number]> = [
  [10, 30, 16, 4, 1],
  [13, 21, 17, 3.4, 0.9],
  [19, 14, 15, 3, 1],
  [27, 10, 17, 2.6, 0.8],
  [35, 11, 18, 3.6, 1],
  [42, 16, 14, 2.4, 0.7],
  [47, 24, 17, 4.2, 1],
  [49, 33, 20, 3, 0.8],
  [30, 30, 30, 6, 0.4],
  [16, 36, 30, 4, 0.5],
  [44, 40, 9, 3, 0.9],
  [24, 20, 28, 2.5, 0.6],
];
const tissue = (x: number, y: number, z: number) => {
  let v = 0.15 + 0.1 * Math.sin(x / 5) * Math.cos(y / 7 + z / 9);
  for (const [a, b, c, r, s] of BLOBS) {
    const d = Math.hypot(x - a, y - b, (z - c) * 0.7);
    if (d < r) v = Math.max(v, s * Math.min(1, (r - d) * 1.5));
  }
  return v;
};
function scan(
  size: Vec3,
  step: number,
  toWorld: (p: Vec3) => Vec3,
  grey: (v: number) => number,
): ScanGrid {
  const dims = size.map((s) => Math.round(s / step)) as Vec3;
  const voxels = new Int16Array(dims[0] * dims[1] * dims[2]);
  let noise = 7;
  for (let z = 0, i = 0; z < dims[2]; z += 1)
    for (let y = 0; y < dims[1]; y += 1)
      for (let x = 0; x < dims[0]; x += 1, i += 1) {
        noise = (Math.imul(noise, 1103515245) + 12345) & 0x7fffffff;
        const p = [x * step, y * step, z * step] as Vec3;
        voxels[i] = grey(
          tissue(...toWorld(p)) + ((noise % 1000) / 1000 - 0.5) * 0.1,
        );
      }
  return { voxels, dimensions: dims, spacing: [step, step, step] };
}
const whole = scan(
  [60, 50, 40],
  0.5,
  (p) => p,
  (v) => 2000 * v - 500,
);
const [c, s] = [Math.cos(0.2), Math.sin(0.2)];
/** The later scan: turned 11°, shifted, seeing only one side of the jaw. */
const place = ([x, y, z]: Vec3): Vec3 => [
  c * x - s * y + 26,
  s * x + c * y + 1,
  z + 6,
];
const worst = (matrix: number[], truth: (p: Vec3) => Vec3) =>
  Math.max(
    ...(
      [
        [2, 2, 2],
        [28, 4, 20],
        [5, 30, 25],
        [28, 30, 3],
      ] as Vec3[]
    ).map((p) => {
      const a = movePoint(matrix, p);
      const b = truth(p);
      return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }),
  );

describe("alignScans", () => {
  it("finds a small scan with other greys inside a larger one", () => {
    const part = scan([32, 34, 28], 0.4, place, (v) => 9000 * v - 7000);
    const found = alignScans(whole, part);
    expect(found.mirrored).toBe(false);
    expect(found, JSON.stringify(found)).toMatchObject({ quality: "good" });
    expect(worst(found.matrix, place)).toBeLessThan(0.3);
    // Asked the other way round, the answer is the inverse.
    const back = alignScans(part, whole);
    expect(worst(invertPose(back.matrix), place)).toBeLessThan(0.3);
  }, 60_000);

  it("lines up two scans that each see something the other does not", () => {
    const left = scan(
      [38, 50, 40],
      0.5,
      (p) => p,
      (v) => 2000 * v,
    );
    const found = alignScans(
      left,
      scan(
        [34, 46, 34],
        0.5,
        ([x, y, z]) => [x + 20, y + 2, z + 3],
        (v) => 1500 * v,
      ),
    );
    expect(
      worst(found.matrix, ([x, y, z]) => [x + 20, y + 2, z + 3]),
    ).toBeLessThan(0.3);
    expect(found.overlap).toBeLessThan(0.75);
  }, 60_000);

  it("notices that one scan is stored as a mirror image", () => {
    const flipped = ([x, y, z]: Vec3) => place([32 - x, y, z]);
    const found = alignScans(
      whole,
      scan([32, 34, 28], 0.4, flipped, (v) => 3000 * v),
    );
    expect(found.mirrored).toBe(true);
    expect(worst(found.matrix, flipped)).toBeLessThan(0.3);
  }, 60_000);

  it("does not vouch for scans of different things", () => {
    const other = scan(
      [32, 34, 28],
      0.5,
      ([x, y, z]) => [z * 2.1, 50 - x, y],
      (v) => 2000 * v,
    );
    expect(alignScans(whole, other).quality).not.toBe("good");
  }, 60_000);
});

it("fft3 undoes itself", () => {
  const re = Float32Array.from({ length: 8 * 4 * 2 }, (_, i) =>
    Math.sin(i * 1.7),
  );
  const grid = { re: re.slice(), im: new Float32Array(re.length) };
  fft3(grid, [8, 4, 2]);
  fft3(grid, [8, 4, 2], true);
  grid.re.forEach((v, i) => expect(v).toBeCloseTo(re[i], 5));
});

describe("linked pictures", () => {
  const block = (at: number, size: number): ScanGrid => ({
    voxels: Int16Array.from({ length: size ** 3 }, (_, i) => {
      const [x, y, z] = [
        i % size,
        Math.floor(i / size) % size,
        Math.floor(i / size ** 2),
      ];
      return x === 0
        ? -1000
        : [x, y, z].every((v) => Math.abs(v - at) <= 2)
          ? 1000
          : 0;
    }),
    dimensions: [size, size, size],
    spacing: [1, 1, 1],
  });
  const shift = [1, 0, 0, 10, 0, 1, 0, 5, 0, 0, 1, 0, 0, 0, 0, 1];

  it("covers both scans and shows each where only it reaches", () => {
    const fixed = linkedScan(block(12, 20));
    const moving = linkedScan(block(7, 20));
    const box = unionBox(fixed, moving, shift);
    expect(box.max[0]).toBeCloseTo(29);
    expect(box.min[1]).toBeCloseTo(0);
    const image = linkedSlice({
      fixed,
      moving,
      matrix: shift,
      plane: "axial",
      at: 12,
      box,
      mmPerPixel: 1,
      mode: "colours",
      mix: 0.5,
      flipRows: false,
    });
    const at = (x: number, y: number) =>
      Array.from(
        image.data.slice(
          (y * image.width + x) * 4,
          (y * image.width + x) * 4 + 3,
        ),
      );
    // The fixed block sits in both scans but only it is bright there.
    expect(at(11, 11)[1]).toBeGreaterThan(200);
    expect(at(11, 11)[0]).toBeLessThan(80);
    expect(at(29 - 1, 1)).toEqual([0, 0, 0]);
  });

  it("drops tooth surface where either scan ends", () => {
    const scan = linkedScan(block(10, 20));
    const points = Float32Array.from([
      10, 10, 10, 1.2, 10, 10, 18.7, 10, 10, 11, 10, 10,
    ]);
    // The other scan starts at x = 10 here, and its own first column is empty.
    expect(
      Array.from(sharedPoints(points, scan, scan, invertPose(shift))),
    ).toEqual([]);
    const same = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(sharedPoints(points, scan, scan, same)).toHaveLength(6);
  });
});
