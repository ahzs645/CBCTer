import type { Vec3 } from '../../types';
import type { ToothInstance } from '../case/types';
import { summarizeTeeth } from '../case/teeth';
import { watershedSplit } from './watershed';
import { sha256 } from '../import/chunked/codec';
import { numberFromVotes } from './networkNumbering';
import type { DetectorWindow } from './scanWindow';
import type { ArchAxes } from './toothFdi';

export interface DetectorInfo {
  name: string;
  version: string | null;
  hash: string;
  /** `scan`: trained on percentile slices, so never use the fixed CT window. */
  window: 'auto' | 'scan';
  /** Its classes are FDI numbers, so it can suggest numbers. */
  numbers?: boolean;
  /** False for a file this app has no record of. */
  known: boolean;
}
const known = (
  hash: string,
  name: string,
  version: string,
  window: DetectorInfo['window'] = 'scan',
  numbers?: boolean,
): DetectorInfo => ({ hash, name, version, window, numbers, known: true });

export const BUNDLED_DETECTOR = known(
  '1b0dbcf186f27cf397ac4afa458fc5cd3ca7358d4cbbcdd4aacc4649f2e46f10',
  'FDI 1-class',
  '2026-06-11',
  'auto',
);
/**
 * Checkpoints from this project's training runs, recognised by checksum when
 * loaded from a file. Measured results are in docs/model-lab.md.
 */
export const KNOWN_DETECTORS: DetectorInfo[] = [
  BUNDLED_DETECTOR,
  known('c32cd029765a7e7607dcd900822e314187f9c7718f97256882851fc61ec2764b', 'June multicase', '2026-06-16', 'auto'),
  known('8be86aed7d05c94c95f4afe86959e1eb28ca50d7998c8e6a9f0dc1d56c032a2f', 'ToothSeg single-class', 'toothseg-single-yolov8n-smoke', 'auto'),
  known('ceccd79314c2a9ec367ec9625636c786662ce59ea8a3d837ce7369b89a1c6280', 'ToothFairy4 pseudo-label', 'toothfairy4-pseudo-refine-yolov8n-5e'),
  known('2d1c0fdd5e1a19d407db7d59642573c3716122f13148e63dc2f5f63c0488893c', 'ToothFairy2 numbered', 'fdi-tf2-yolov8n', 'scan', true),
  known('feff49a32132b85a6f14bf262bd69c8dea636eefd3f70194793941f525c69b3f', 'FDI base', 'fdi-base-yolov8n'),
  known('b9488d037b9a34069c12c8d4408c63a3daf62a1675e0ba7923e36e75dd24e194', 'FDI refined, confidence 0.7', 'fdi-refine-conf07'),
  known('853954f5973bd59703df3ef51c9a5811fd27ff774b39e8331457fef5443534b4', 'FDI refined, ToothFairy4', 'fdi-refine-tf4-96'),
];
/** Largest model file accepted; a YOLOv8n segmentation export is about 13 MB. */
export const MAX_DETECTOR_BYTES = 128 * 1024 * 1024;
export type DetectorEvent =
  | { type: 'progress'; completed: number; total: number }
  | { type: 'error'; message: string }
  | {
      type: 'candidates';
      sizes: number[];
      detector: DetectorInfo;
      window: DetectorWindow;
    }
  | {
      type: 'proposals';
      labels: Uint16Array;
      instances: ToothInstance[];
      minimum: number;
    };

export type DetectorStatus = {
  /** Shown name: the file's name until the checksum identifies the model. */
  name: string;
  detector?: DetectorInfo;
  window?: DetectorWindow;
  progress: number;
  sizes?: number[];
  mapping?: boolean;
};
export const sizeOptions = [8000, 4000, 1500] as const;

/**
 * Work out which detector these bytes are. The bundled model must match its
 * checksum exactly; a file from the device may be unknown, and is then recorded
 * by its own checksum so results can always be traced to the weights.
 */
export async function identifyDetector(
  data: Uint8Array,
  fileName?: string,
): Promise<DetectorInfo> {
  const hash = await sha256(data);
  if (fileName === undefined) {
    if (hash !== BUNDLED_DETECTOR.hash)
      throw new Error(
        'The bundled detector did not download correctly. Reload and try again.',
      );
    return BUNDLED_DETECTOR;
  }
  return (
    KNOWN_DETECTORS.find((info) => info.hash === hash) ?? {
      name: fileName.replace(/\.onnx$/i, '').slice(0, 80) || 'Model file',
      version: null,
      hash,
      window: 'auto',
      known: false,
    }
  );
}

/** One detection on one slice of a multi-class model. */
export interface ClassHit {
  classId: number;
  weight: number;
  /** A few voxel indices of the detection in the detector grid. */
  samples: Int32Array;
}
/** Add up class evidence for each separated region. */
export function votesPerRegion(labels: ArrayLike<number>, hits: ClassHit[]) {
  const votes = new Map<number, Float32Array>();
  for (const hit of hits) {
    if (hit.classId > 31) continue;
    const seen = new Map<number, number>();
    for (const index of hit.samples) {
      const id = labels[index];
      if (id > 0) seen.set(id, (seen.get(id) ?? 0) + 1);
    }
    let region = 0;
    let most = 0;
    for (const [id, count] of seen)
      if (count > most) {
        most = count;
        region = id;
      }
    if (!region) continue;
    let row = votes.get(region);
    if (!row) votes.set(region, (row = new Float32Array(32)));
    row[hit.classId] += hit.weight;
  }
  return votes;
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
  numbering?: {
    votes: Map<number, Float32Array>;
    spacing: Vec3;
    axes: ArchAxes;
  },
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
  let instances = summarizeTeeth(labels, dims, groupId, [], 'model');
  if (numbering) {
    const regionOf = new Map([...lookup].map(([id, value]) => [value, id]));
    const numbers = numberFromVotes(
      instances.flatMap((tooth) => {
        const votes = numbering.votes.get(regionOf.get(tooth.value)!);
        return votes
          ? [{ value: tooth.value, centroid: tooth.centroid, votes }]
          : [];
      }),
      numbering.spacing,
      numbering.axes,
    );
    instances = instances.map((tooth) => {
      const found = numbers.get(tooth.value);
      return found
        ? { ...tooth, fdi: found.fdi, confidence: found.share }
        : tooth;
    });
  }
  return { labels, instances };
}
