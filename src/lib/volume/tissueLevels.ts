/**
 * Where soft tissue, hard tissue and enamel begin in a scan's own greys.
 * Many CBCT machines are not calibrated, so fixed Hounsfield values fail; the
 * two cuts that best split the histogram into air, soft and hard tissue do not.
 */
export interface TissueLevels {
  soft: number;
  hard: number;
  enamel: number;
  /** The usual grey of soft tissue itself. */
  flesh?: number;
}

/** `histogram` covers `range` evenly; its first bin is unscanned space. */
export function tissueLevels(
  histogram: ArrayLike<number>,
  range: [number, number],
): TissueLevels {
  const bins = histogram.length;
  // Zeroth and first moments up to each bin (Otsu's method, two cuts).
  const weight = new Float64Array(bins + 1);
  const moment = new Float64Array(bins + 1);
  for (let i = 0; i < bins; i += 1) {
    const n = i ? histogram[i] : 0;
    weight[i + 1] = weight[i] + n;
    moment[i + 1] = moment[i] + n * i;
  }
  const spread = (from: number, to: number) => {
    const n = weight[to] - weight[from];
    return n > 0 ? (moment[to] - moment[from]) ** 2 / n : 0;
  };
  let best = -1;
  let cuts = [Math.round(bins * 0.3), Math.round(bins * 0.55)];
  for (let a = 2; a < bins - 2; a += 1)
    for (let b = a + 1; b < bins - 1; b += 1) {
      const score = spread(1, a) + spread(a, b) + spread(b, bins);
      if (score > best) {
        best = score;
        cuts = [a, b];
      }
    }
  // Enamel is the densest part of the hard tissue; the last 1% is metal.
  // Put each level midway between the tissues either side of it. A scan with
  // fewer than three kinds of tissue leaves some classes empty.
  const means = [
    [1, cuts[0]],
    [cuts[0], cuts[1]],
    [cuts[1], bins],
  ]
    .filter(([from, to]) => weight[to] > weight[from])
    .map(
      ([from, to]) => (moment[to] - moment[from]) / (weight[to] - weight[from]),
    );
  // Only one grey besides the empty space: that space is the other class.
  if (means.length === 1) means.unshift(0);
  if (means.length > 1) {
    const hard = (means[means.length - 2] + means[means.length - 1]) / 2;
    cuts = [
      means.length > 2 ? (means[0] + means[1]) / 2 : (means[0] + hard) / 2,
      hard,
    ].map(Math.round);
  }
  const total = weight[bins] - weight[cuts[1]];
  const flesh = means[means.length - 2] ?? cuts[0];
  let top = bins - 1;
  while (top > cuts[1] + 1 && weight[bins] - weight[top] < 0.01 * total)
    top -= 1;
  const at = (bin: number) =>
    range[0] + (bin / (bins - 1)) * (range[1] - range[0]);
  return {
    soft: at(cuts[0]),
    hard: at(cuts[1]),
    enamel: at(cuts[1] + (top - cuts[1]) * 0.62),
    flesh: at(flesh),
  };
}
