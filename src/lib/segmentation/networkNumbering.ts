import type { Vec3 } from '../../types';
import type { ArchAxes } from './toothFdi';

/** Class order of the 32-class detectors: 11–18, 21–28, 31–38, 41–48. */
export const FDI_CLASSES = [1, 2, 3, 4].flatMap((quadrant) =>
  Array.from({ length: 8 }, (_, i) => quadrant * 10 + i + 1),
);

export interface VotedRegion {
  value: number;
  /** Centre in voxels, [x, y, z]. */
  centroid: Vec3;
  /** Evidence per class, in {@link FDI_CLASSES} order. */
  votes: ArrayLike<number>;
}
export interface NumberSuggestion {
  fdi: number;
  /** Share of the evidence that agrees with the tooth's place in its row. */
  share: number;
}

/** Typical distance of tooth 1..8 from the midline, in mm. */
const FROM_MIDLINE = [4, 11, 16, 20, 23, 26, 29, 31];
const MIN_TEETH = 3;
const MIN_SHARE = 0.4;

/**
 * Suggest FDI numbers from a 32-class detector.
 *
 * These detectors were trained with left-right flips, so they read a tooth's
 * place in the row and its jaw but cannot tell the two sides apart. Side comes
 * from the scan's orientation: the midline is placed where the distances of
 * all teeth best match their place in the row. That also works when only one
 * side was scanned.
 *
 * A region without clear evidence, or one that would repeat a number already
 * given to a better-supported region, gets no suggestion.
 */
export function numberFromVotes(
  regions: VotedRegion[],
  spacing: Vec3,
  axes: ArchAxes,
): Map<number, NumberSuggestion> {
  const read = regions.flatMap((region) => {
    const place = new Float64Array(8);
    let upper = 0;
    let total = 0;
    for (let c = 0; c < 32; c += 1) {
      const vote = region.votes[c] || 0;
      place[c % 8] += vote;
      if (c < 16) upper += vote;
      total += vote;
    }
    if (!(total > 0)) return [];
    const index = place.indexOf(Math.max(...place));
    const share = place[index] / total;
    if (share < MIN_SHARE) return [];
    const left = region.centroid.reduce(
      (sum, v, a) => sum + v * spacing[a] * axes.leftAxis[a],
      0,
    );
    return [
      {
        value: region.value,
        index,
        share,
        weight: place[index],
        upper: upper * 2 >= total,
        left,
      },
    ];
  });
  if (read.length < MIN_TEETH) return new Map();

  const reach = FROM_MIDLINE[7];
  const lefts = read.map((r) => r.left);
  let midline = 0;
  let best = Infinity;
  for (
    let x = Math.min(...lefts) - reach;
    x <= Math.max(...lefts) + reach;
    x += 0.25
  ) {
    let cost = 0;
    for (const r of read)
      cost += Math.min(
        8,
        Math.abs(Math.abs(r.left - x) - FROM_MIDLINE[r.index]),
      );
    if (cost < best) {
      best = cost;
      midline = x;
    }
  }

  const result = new Map<number, NumberSuggestion>();
  const used = new Set<number>();
  for (const r of read.sort((a, b) => b.weight - a.weight)) {
    const onLeft = r.left >= midline;
    const quadrant = r.upper ? (onLeft ? 2 : 1) : onLeft ? 3 : 4;
    const fdi = quadrant * 10 + r.index + 1;
    if (used.has(fdi)) continue;
    used.add(fdi);
    result.set(r.value, { fdi, share: r.share });
  }
  return result;
}
