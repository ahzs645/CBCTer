import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../types';
import { FDI_CLASSES, numberFromVotes, type VotedRegion } from './networkNumbering';

const axes = {
  leftAxis: [1, 0, 0] as Vec3,
  anteriorAxis: [0, -1, 0] as Vec3,
  superiorAxis: [0, 0, 1] as Vec3,
};
const away = [4, 11, 16, 20, 23, 26, 29, 31];
/** Half the evidence lands on the mirrored tooth, as the real models do. */
function region(fdi: number, value: number, centre = 100): VotedRegion {
  const quadrant = Math.floor(fdi / 10);
  const place = (fdi % 10) - 1;
  const votes = new Float32Array(32);
  votes[FDI_CLASSES.indexOf(fdi)] = 4;
  const mirror = { 1: 2, 2: 1, 3: 4, 4: 3 }[quadrant]!;
  votes[FDI_CLASSES.indexOf(mirror * 10 + place + 1)] = 6;
  const side = quadrant === 2 || quadrant === 3 ? 1 : -1;
  return {
    value,
    centroid: [(centre + side * away[place]) / 0.5, 0, quadrant < 3 ? 90 : 40],
    votes,
  };
}
const number = (list: number[]) => {
  const out = numberFromVotes(
    list.map((fdi, i) => region(fdi, i + 1)),
    [0.5, 0.5, 0.5],
    axes,
  );
  return list.map((_, i) => out.get(i + 1)?.fdi ?? null);
};

describe('numbers from a 32-class detector', () => {
  it('takes the side from the scan, not from the mirrored class', () => {
    expect(number([...FDI_CLASSES])).toEqual([...FDI_CLASSES]);
  });
  it('numbers a scan of one side only, with a missing tooth', () => {
    expect(number([13, 14, 16, 17, 43, 45, 46])).toEqual([
      13, 14, 16, 17, 43, 45, 46,
    ]);
    expect(number([33, 34, 35, 36])).toEqual([33, 34, 35, 36]);
  });
  it('never repeats a number and skips unclear regions', () => {
    const list = [11, 12, 13, 14].map((fdi, i) => region(fdi, i + 1));
    const weaker = { ...region(12, 5), votes: region(12, 5).votes };
    (weaker.votes as Float32Array).forEach((v, i, a) => {
      a[i] = v / 2;
    });
    const unclear = { ...region(15, 6), votes: new Float32Array(32).fill(1) };
    const out = numberFromVotes(
      [...list, weaker, unclear],
      [0.5, 0.5, 0.5],
      axes,
    );
    expect(out.get(2)?.fdi).toBe(12);
    expect(out.has(5)).toBe(false);
    expect(out.has(6)).toBe(false);
  });
  it('gives nothing when too few teeth fix the midline', () => {
    expect(number([14, 15])).toEqual([null, null]);
  });
});
