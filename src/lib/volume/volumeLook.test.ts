import { describe, expect, it } from "vitest";
import { blockMaxima, denoise, lookAt } from "./three-preview/volume-object";
import { tissueLevels } from "./tissueLevels";

/** Air, soft tissue and bone humps with the given centres and sizes. */
function humps(parts: [centre: number, width: number, size: number][]) {
  const histogram = new Float64Array(256);
  for (const [centre, width, size] of parts)
    for (let i = 0; i < 256; i += 1)
      histogram[i] += (size / width) * Math.exp(-(((i - centre) / width) ** 2));
  return histogram;
}

describe("tissueLevels", () => {
  const parts: [number, number, number][] = [
    [40, 8, 5],
    [100, 9, 6],
    [170, 16, 2],
  ];
  it("separates air, soft tissue and bone", () => {
    const { soft, hard, enamel } = tissueLevels(humps(parts), [0, 255]);
    expect(soft).toBeGreaterThan(50);
    expect(soft).toBeLessThan(92);
    expect(hard).toBeGreaterThan(112);
    expect(hard).toBeLessThan(155);
    expect(enamel).toBeGreaterThan(hard);
  });
  it("follows an uncalibrated grey scale", () => {
    const plain = tissueLevels(humps(parts), [0, 255]);
    const shifted = tissueLevels(humps(parts), [-8000, -8000 + 255 * 40]);
    expect(shifted.hard).toBeCloseTo(-8000 + plain.hard * 40, 3);
  });
  it("ignores unscanned space, however large", () => {
    const histogram = humps(parts);
    const plain = tissueLevels(histogram, [0, 255]);
    histogram[0] = 1e6;
    expect(tissueLevels(histogram, [0, 255])).toEqual(plain);
  });
  it("puts bone between the two greys of a two-grey scan", () => {
    for (const low of [0, 1, 12, 60]) {
      const histogram = new Uint32Array(256);
      histogram[low] = 9000;
      histogram[250] = 1000;
      const { soft, hard } = tissueLevels(histogram, [0, 255]);
      expect(hard).toBeGreaterThan(low + 60);
      expect(hard).toBeLessThan(200);
      expect(soft).toBeGreaterThan(low + 20);
    }
  });
  it("gives ordered, finite levels for an empty scan", () => {
    const levels = tissueLevels(new Uint32Array(256), [0, 100]);
    expect(Object.values(levels).every(Number.isFinite)).toBe(true);
    expect(levels.soft).toBeLessThan(levels.hard);
  });
});

describe("volume looks", () => {
  const levels = { soft: 0.3, hard: 0.5, enamel: 0.8 };
  it("keeps bone see-through and enamel solid in the glass look", () => {
    expect(lookAt("glass", 0.65, levels)[3]).toBeLessThan(0.1);
    expect(lookAt("glass", 0.95, levels)[3]).toBeGreaterThan(0.5);
  });
  it("shows soft tissue only in the skin look", () => {
    expect(lookAt("natural", 0.4, levels)[3]).toBe(0);
    expect(lookAt("skin", 0.4, levels)[3]).toBeGreaterThan(0.05);
    expect(lookAt("skin", 0.1, levels)[3]).toBe(0);
  });
});

describe("volume textures", () => {
  it("never lets a block hide a dense voxel in or next to it", () => {
    const dims = [19, 10, 9];
    const voxels = new Uint8Array(19 * 10 * 9);
    voxels[(8 * 10 + 7) * 19 + 16] = 200;
    const { data, dims: size } = blockMaxima(voxels, dims);
    expect(size).toEqual([3, 2, 2]);
    const at = (x: number, y: number, z: number) =>
      data[(z * size[1] + y) * size[0] + x];
    expect(at(2, 0, 1)).toBe(200);
    expect(at(1, 1, 0)).toBe(200);
    expect(at(0, 0, 0)).toBe(0);
  });
  it("blurs without shifting or changing flat areas", () => {
    const flat = new Uint8Array(27).fill(90);
    expect([...denoise(flat, [3, 3, 3])]).toEqual([...flat]);
    const dot = new Uint8Array(27);
    dot[13] = 255;
    const out = denoise(dot, [3, 3, 3]);
    expect(out[13]).toBe(Math.max(...out));
    expect(out[12]).toBe(out[14]);
  });
});
