import type { StudyState } from '../../domain/types';
import {
  VolumeAxis,
  type Vec3,
  type VolumeCursor,
  type SliceImage,
} from '../../types';
import {
  overlayDisplayAspect,
  overlayShape,
} from '../segmentation/maskOperations';
import { toothValues } from './toothSelection';
import type { ToothInstance } from './types';

export type ComparisonMode = NonNullable<StudyState['outlineComparison']>;
type Region = {
  tooth: ToothInstance;
  labels: Uint16Array;
  values: Set<number>;
};
export interface OutlinePair {
  a: Region;
  b: Region;
  mode: ComparisonMode;
}

export function readLabels(bytes: Uint8Array) {
  const aligned = bytes.byteOffset % 2 ? bytes.slice() : bytes;
  return new Uint16Array(
    aligned.buffer,
    aligned.byteOffset,
    aligned.byteLength / 2,
  );
}

export function outlinePair(
  state: StudyState,
  buffers: Record<string, Uint8Array>,
  voxels: number,
): OutlinePair | null {
  const ids = state.toothSelection,
    mode = state.outlineComparison;
  if (
    !mode ||
    !['both', 'difference', 'a', 'b'].includes(mode) ||
    state.toothVisibility !== 'selected' ||
    ids?.length !== 2
  )
    return null;
  const region = (id: string) => {
    const tooth = state.toothInstances?.find((t) => t.id === id);
    if (!tooth || tooth.review === 'rejected') return null;
    const bytes = buffers[tooth.groupId];
    if (bytes?.byteLength !== voxels * 2) return null;
    return {
      tooth,
      labels: readLabels(bytes),
      values: new Set(toothValues(tooth)),
    };
  };
  const a = region(ids[0]),
    b = region(ids[1]);
  return a && b && a.tooth.groupId !== b.tooth.groupId ? { a, b, mode } : null;
}

/** Compare binary memberships on the bound display grid. Label numbers are run-local. */
function membership({ a, b }: OutlinePair, index: number) {
  return (
    (a.values.has(a.labels[index]) ? 1 : 0) |
    (b.values.has(b.labels[index]) ? 2 : 0)
  );
}

export function compareCounts(pair: OutlinePair, dims: Vec3) {
  const { a, b } = pair;
  const low = dims.map((_, i) =>
    Math.max(0, Math.min(a.tooth.bounds.min[i], b.tooth.bounds.min[i])),
  );
  const high = dims.map((d, i) =>
    Math.min(d - 1, Math.max(a.tooth.bounds.max[i], b.tooth.bounds.max[i])),
  );
  // Limit work on the UI thread when two proposals are far apart.
  if (high.reduce((n, v, i) => n * (v - low[i] + 1), 1) > 8000000) return null;
  const counts = [0, 0, 0, 0];
  let largest = 0,
    slice = -1;
  for (let z = low[2]; z <= high[2]; z++) {
    const before = counts[1] + counts[2];
    for (let y = low[1]; y <= high[1]; y++) {
      let i = (z * dims[1] + y) * dims[0] + low[0];
      for (let x = low[0]; x <= high[0]; x++) counts[membership(pair, i++)]++;
    }
    const changed = counts[1] + counts[2] - before;
    if (changed > largest) {
      largest = changed;
      slice = z;
    }
  }
  const union = counts[1] + counts[2] + counts[3];
  return {
    onlyA: counts[1],
    onlyB: counts[2],
    both: counts[3],
    slice,
    iou: union ? counts[3] / union : null,
  };
}

const colors = [
  [0, 0, 0],
  [34, 211, 238],
  [251, 146, 60],
  [216, 180, 254],
];

/** Sample only the displayed plane. No full-volume difference mask is allocated. */
export function comparisonSlice(
  pair: OutlinePair,
  axis: VolumeAxis,
  cursor: VolumeCursor,
  dims: Vec3,
  spacing: Vec3,
): SliceImage {
  const { width, height } = overlayShape(axis, dims);
  const data = new Uint8ClampedArray(width * height * 4);
  const [w, h, d] = dims;
  for (let y = 0; y < height; y++) {
    const start =
      axis === VolumeAxis.Axial
        ? (cursor.z * h + y) * w
        : axis === VolumeAxis.Coronal
          ? ((d - 1 - y) * h + cursor.y) * w
          : (d - 1 - y) * w * h + cursor.x;
    const step = axis === VolumeAxis.Sagittal ? w : 1;
    for (let x = 0, i = start; x < width; x++, i += step) {
      let key = membership(pair, i);
      if (pair.mode === 'a') key &= 1;
      if (pair.mode === 'b') key &= 2;
      if (!key || (key === 3 && pair.mode === 'difference')) continue;
      const p = (y * width + x) * 4;
      data.set(colors[key], p);
      data[p + 3] = key === 3 ? 110 : 190;
    }
  }
  return {
    width,
    height,
    data,
    pixelated: true,
    displayAspect: overlayDisplayAspect(axis, spacing),
  };
}
