/**
 * Picks the grey-value window used to normalise a scan for the tooth detector.
 *
 * The detector was trained on scans whose voxels are close to Hounsfield units,
 * so a fixed CT window normally gives the best result. Many cone-beam exports
 * are not calibrated that way: their values can be shifted by thousands, and
 * the fixed window then turns the whole scan nearly black and no tooth is
 * found. For those scans the window comes from the scan's own values instead.
 */

/** Window the bundled detector was trained with. */
export const CT_WINDOW: readonly [number, number] = [-113.8, 4021];

export interface ScanStats {
  /** 0.5th percentile. */
  low: number;
  median: number;
  /** 99.5th percentile. */
  high: number;
}

export interface DetectorWindow {
  low: number;
  high: number;
  /** `ct` = fixed training window, `scan` = taken from this scan's values. */
  kind: 'ct' | 'scan';
}

/** Percentiles of every voxel, ignoring the scanner's out-of-view filler. */
export function scanStats(
  voxels: Int16Array,
  padding?: number | null,
): ScanStats {
  const bins = new Uint32Array(65536);
  for (let i = 0; i < voxels.length; i += 1) bins[voxels[i] + 32768] += 1;
  if (padding != null && padding >= -32768 && padding <= 32767)
    bins[Math.round(padding) + 32768] = 0;
  let total = 0;
  for (let i = 0; i < bins.length; i += 1) total += bins[i];
  const at = (fraction: number) => {
    const target = Math.max(1, Math.ceil(total * fraction));
    let seen = 0;
    for (let i = 0; i < bins.length; i += 1) {
      seen += bins[i];
      if (seen >= target) return i - 32768;
    }
    return 0;
  };
  return { low: at(0.005), median: at(0.5), high: at(0.995) };
}

/** Air near -1000, soft tissue near 0, enamel and metal well above 700. */
export function looksCalibrated({ low, median, high }: ScanStats): boolean {
  return (
    low >= -1500 &&
    low < 0 &&
    median >= -1100 &&
    median <= 900 &&
    high >= 700 &&
    high <= 4500
  );
}

/**
 * `prefer: 'scan'` always uses the scan's own values, for checkpoints that were
 * trained on percentile-normalised slices.
 */
export function chooseDetectorWindow(
  voxels: Int16Array,
  padding?: number | null,
  prefer: 'auto' | 'scan' = 'auto',
): DetectorWindow {
  const stats = scanStats(voxels, padding);
  if (prefer === 'auto' && looksCalibrated(stats))
    return { low: CT_WINDOW[0], high: CT_WINDOW[1], kind: 'ct' };
  // A flat scan has no usable range; keep a valid window either way.
  return {
    low: stats.low,
    high: Math.max(stats.low + 1, stats.high),
    kind: 'scan',
  };
}
