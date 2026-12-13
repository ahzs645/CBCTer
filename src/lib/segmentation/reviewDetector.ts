import type { Vec3 } from '../../types';
import type { ToothInstance } from '../case/types';
import { summarizeTeeth } from '../case/teeth';
import { watershedSplit } from './watershed';
import { sha256 } from '../import/chunked/codec';

export const CHECKPOINTS = {
  current: {
    name: 'FDI 1-class',
    hash: '1b0dbcf186f27cf397ac4afa458fc5cd3ca7358d4cbbcdd4aacc4649f2e46f10',
  },
  june: {
    name: 'June multicase',
    hash: 'c32cd029765a7e7607dcd900822e314187f9c7718f97256882851fc61ec2764b',
  },
} as const;
export type Checkpoint = keyof typeof CHECKPOINTS;
export type DetectorEvent =
  | { type: 'progress'; completed: number; total: number }
  | { type: 'error'; message: string }
  | { type: 'candidates'; sizes: number[] }
  | {
      type: 'proposals';
      labels: Uint16Array;
      instances: ToothInstance[];
      minimum: number;
    };

export type DetectorStatus = {
  checkpoint: Checkpoint;
  progress: number;
  sizes?: number[];
  mapping?: boolean;
};
export const sizeOptions = [8000, 4000, 1500] as const;

export async function verifyDetector(data: Uint8Array, checkpoint: Checkpoint) {
  if ((await sha256(data)) !== CHECKPOINTS[checkpoint].hash)
    throw new Error(
      'Model checksum mismatch. Choose the matching ONNX checkpoint.',
    );
}

export function splitForReview(
  mask: Uint8Array,
  dims: Vec3,
  seeds?: Uint16Array,
) {
  const { labels, components } = watershedSplit(mask, dims, {
    markerLabels: seeds,
  });
  const regions = components
    .filter((c) => c.voxels >= 1500)
    .sort((a, b) => b.voxels - a.voxels);
  return { dims, labels, regions };
}

/** Source is x-fastest, detector dims are [z,y,x]. Invert the worker's
 * half-voxel resize with nearest labels. Never interpolate instance numbers. */
export function projectForReview(
  split: ReturnType<typeof splitForReview>,
  dims: Vec3,
  groupId: string,
  minimum: number,
  scan: Int16Array,
  padding?: number | null,
) {
  if (!sizeOptions.some((size) => size === minimum))
    throw new Error('Invalid minimum region size.');
  const [width, height, depth] = dims;
  if (scan.length !== width * height * depth)
    throw new Error('The scan grid changed.');
  const [d, h, w] = split.dims;
  const lookup = new Map(
    split.regions
      .filter((r) => r.voxels >= minimum)
      .slice(0, 64)
      .map((c, i) => [c.id, i + 1]),
  );
  const labels = new Uint16Array(scan.length);
  const cols = Uint32Array.from({ length: width }, (_, x) =>
    Math.floor(((x + 0.5) * w) / width),
  );
  let i = 0;
  for (let z = 0; z < depth; z++) {
    const base = Math.floor(((z + 0.5) * d) / depth) * h;
    for (let y = 0; y < height; y++) {
      const row = (base + Math.floor(((y + 0.5) * h) / height)) * w;
      for (let x = 0; x < width; x++, i++) {
        const id = split.labels[row + cols[x]];
        if (id > 0 && scan[i] !== padding) labels[i] = lookup.get(id) ?? 0;
      }
    }
  }
  const instances = summarizeTeeth(labels, dims, groupId, [], 'model');
  return { labels, instances };
}
