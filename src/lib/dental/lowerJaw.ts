import type { ToothInstance } from '../case/types';
import { fdiArch } from '../case/toothSelection';

/** Rows of teeth from two jaws are at least this far apart, centre to centre. */
const JAW_GAP_MM = 8;

/**
 * Ids of the lower teeth. Numbered teeth say so themselves; unnumbered ones
 * are split at a clear vertical gap. With no such gap only one jaw was
 * scanned, and nothing is called lower. `upMm` is the slice spacing, negative
 * when slices run downwards.
 */
export function lowerJaw(
  teeth: Array<Pick<ToothInstance, 'id' | 'centroid'> & { shownFdi: number | null }>,
  upMm: number,
): Set<string> {
  const height = (tooth: (typeof teeth)[number]) => tooth.centroid[2] * upMm;
  const sorted = [...teeth].sort((a, b) => height(a) - height(b));
  let limit = -Infinity;
  let widest = JAW_GAP_MM;
  for (let i = 1; i < sorted.length; i += 1) {
    const gap = height(sorted[i]) - height(sorted[i - 1]);
    if (gap > widest) {
      widest = gap;
      limit = height(sorted[i]);
    }
  }
  return new Set(
    teeth
      .filter((tooth) => {
        const arch = fdiArch(tooth.shownFdi);
        return arch ? arch === 'lower' : height(tooth) < limit;
      })
      .map((tooth) => tooth.id),
  );
}
