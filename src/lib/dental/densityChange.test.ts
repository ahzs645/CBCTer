import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../types";
import { invertPose } from "../registration/alignScans";
import { densityChange, type DensityScan } from "./densityChange";
import { findDarkAreas, toothAxes } from "./toothFocus";

type Spot = { at: Vec3; radius: number; density: number };

/** Density of a tooth in bone: 0 = soft tissue, 1 = dentine. Millimetres. */
function density([x, y, z]: Vec3, spots: Spot[]): number {
  for (const s of spots)
    if (Math.hypot(x - s.at[0], y - s.at[1], z - s.at[2]) < s.radius)
      return s.density;
  const r = Math.hypot((x - 9) / 3.6, (y - 8) / 3, (z - 12) / 9);
  if (Math.hypot(x - 9, y - 8) < 0.6 && z > 5 && z < 19) return 0.3;
  if (r < 1) return z < 8 && r > 0.75 ? 1.7 : 1;
  if (z > 10) return 0.45 + 0.2 * Math.sin(2 * x) * Math.sin(2 * y + z);
  return z < 9 ? -1 : 0;
}

/** A turn about z and a shift, as this scan's mm → the other's. */
const [c, s] = [Math.cos(0.3), Math.sin(0.3)];
const matrix = [c, -s, 0, 6, s, c, 0, 2, 0, 0, 1, 1.5, 0, 0, 0, 1];

function scan(
  sizeMm: Vec3,
  step: number,
  toTooth: (p: Vec3) => Vec3,
  spots: Spot[],
  [flesh, dentine]: [number, number],
  noise: number,
  unscanned: (p: Vec3) => boolean = () => false,
): DensityScan {
  const shape = sizeMm.map((n) => Math.round(n / step)) as Vec3;
  const voxels = new Int16Array(shape[0] * shape[1] * shape[2]);
  let seed = 11;
  for (let z = 0, i = 0; z < shape[2]; z += 1)
    for (let y = 0; y < shape[1]; y += 1)
      for (let x = 0; x < shape[0]; x += 1, i += 1) {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        const p: Vec3 = [x * step, y * step, z * step];
        const jitter = ((seed >> 8) % 1000) / 1000 - 0.5;
        voxels[i] = unscanned(p)
          ? -32768
          : flesh +
            (dentine - flesh) * (density(toTooth(p), spots) + jitter * noise);
      }
  return {
    scan: voxels,
    shape,
    start: [0, 0, 0],
    spacing: [step, step, step],
    flesh,
    empty: -32768,
  };
}

const back = invertPose(matrix);
const move =
  (m: number[]) =>
  ([x, y, z]: Vec3): Vec3 => [
    m[0] * x + m[1] * y + m[2] * z + m[3],
    m[4] * x + m[5] * y + m[6] * z + m[7],
    m[8] * x + m[9] * y + m[10] * z + m[11],
  ];

const ownScan = (spots: Spot[], unscanned?: (p: Vec3) => boolean) =>
  scan([18, 16, 24], 0.25, (p) => p, spots, [-1500, 1000], 0.3, unscanned);
/** Another machine: other greys and voxels, turned; the tooth can have moved. */
const otherScan = (spots: Spot[], moved: Vec3 = [0, 0, 0]) =>
  scan(
    [25, 26, 27],
    0.32,
    (p) => move(back)(p).map((v, a) => v - moved[a]) as Vec3,
    spots,
    [250, 1250],
    0.3,
  );
const labels = (() => {
  const { shape } = ownScan([]);
  const out = new Uint16Array(shape[0] * shape[1] * shape[2]);
  for (let z = 0, i = 0; z < shape[2]; z += 1)
    for (let y = 0; y < shape[1]; y += 1)
      for (let x = 0; x < shape[0]; x += 1, i += 1)
        if (
          Math.hypot((x / 4 - 9) / 3.6, (y / 4 - 8) / 3, (z / 4 - 12) / 9) < 1
        )
          out[i] = 4;
  return out;
})();
const compare = (own: DensityScan, other: DensityScan) =>
  densityChange({ own, other, labels, values: [4], matrix });

const hole: Spot = { at: [10.4, 8, 9], radius: 1.7, density: 0.1 };

describe("densityChange", () => {
  it("reports nothing for an unchanged tooth on two different machines", () => {
    const result = compare(ownScan([]), otherScan([]));
    expect(result).toMatchObject({ compared: true, less: null, more: null });
    expect(result.coverage).toBeGreaterThan(0.7);
  });

  it("finds and places a new hollow", () => {
    const { less, more } = compare(ownScan([hole]), otherScan([]));
    expect(more).toBeNull();
    // A 20 mm³ ball, less the part on the canal and its blurred rim.
    expect(less!.volumeMm3).toBeGreaterThan(9);
    expect(less!.volumeMm3).toBeLessThan(24);
    const place = less!.voxel.map((v) => v * 0.25);
    expect(
      Math.hypot(place[0] - 10.4, place[1] - 8, place[2] - 9),
    ).toBeLessThan(1);
  });

  it("reports the same place as denser the other way round", () => {
    const { less, more } = compare(ownScan([]), otherScan([hole]));
    expect(less).toBeNull();
    expect(more!.volumeMm3).toBeGreaterThan(9);
  });

  it("does not mistake a moved tooth for a changed one", () => {
    const shifted = otherScan([], [0.9, -0.6, 0.4]);
    expect(compare(ownScan([]), shifted)).toMatchObject({
      compared: true,
      less: null,
      more: null,
    });
    expect(compare(ownScan([hole]), shifted).less).not.toBeNull();
  });

  it("says so when most of the tooth was not scanned", () => {
    const cut = ownScan([], ([x]) => x > 8.5);
    expect(compare(cut, otherScan([]))).toMatchObject({
      compared: false,
      less: null,
      more: null,
    });
  });
});

describe("dark areas on uncalibrated greys", () => {
  it("finds the same areas whatever the grey scale", () => {
    const find = (own: DensityScan) => {
      const { scan: voxels, shape, spacing, flesh } = own;
      const axes = toothAxes(labels, shape, [4], spacing, -1)!;
      return findDarkAreas({
        scan: voxels,
        labels,
        shape,
        spacing,
        values: [4],
        axes,
        flesh,
      }).map((a) => [a.kind, Math.round(a.volumeMm3 * 10) / 10]);
    };
    const plain = scan([18, 16, 24], 0.25, (p) => p, [hole], [250, 1250], 0.1);
    const odd = scan([18, 16, 24], 0.25, (p) => p, [hole], [-1500, 1000], 0.1);
    const areas = find(plain);
    expect(areas.length).toBeGreaterThan(0);
    const other = find(odd);
    expect(other.map((a) => a[0])).toEqual(areas.map((a) => a[0]));
    other.forEach((a, i) =>
      expect(Number(a[1])).toBeCloseTo(Number(areas[i][1]), 0),
    );
  });
});
