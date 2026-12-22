import { buildCaseFiles } from '../../case/archive';
import { zipSync, type Zippable } from 'fflate';
import { VolumeAxis, type LoadedVolume, type Vec3 } from '../../../types';
import { displaySample, type NativeVoxelVolume } from '../../volume/native';
import type { ScanPackageOptions } from '../scanPackage';
import { encodeScanBlock, sha256 } from './codec';
import { inOrder, type EncodeBlock } from './encodePool';
import {
  blockDescriptors,
  chunkFile,
  previewFile,
  parseChunkedManifest,
  type ChunkedManifest,
} from './manifest';
export interface RepackProgress {
  /** Defaults to encoding on the current thread. */
  encode?: EncodeBlock;
  /** 0 to 1. */
  onProgress?: (done: number) => void;
}
export function joinBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
export async function buildChunkedPackage(
  volume: Pick<LoadedVolume, 'voxels' | 'meta' | 'native'>,
  options: ScanPackageOptions,
  progress?: RepackProgress,
): Promise<{ blob: Blob; manifest: ChunkedManifest }> {
  if (options.contents === 'half')
    throw new Error(
      'A streamable package includes the full volume and a preview. Use classic format for a preview-only export.',
    );
  const native: NativeVoxelVolume = volume.native ?? {
    voxels: volume.voxels,
    metadata: {
      dimensions: volume.meta.dimensions,
      spacing: volume.meta.spacing,
      dtype: 'int16',
      bitsStored: 16,
      paddingValue: volume.voxels.includes(-32768) ? -32768 : null,
      origin: [0, 0, 0],
      direction: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      coordinateSystem: 'unknown',
      representation: 'processed',
      calibration: { divisor: 1, slope: 1, intercept: 0 },
    },
  };
  const { metadata: m, voxels } = native;
  const [w, h, d] = m.dimensions;
  if (voxels.length !== w * h * d)
    throw new Error('Native voxel count does not match source geometry.');
  if ((m.dtype === 'int16') !== voxels instanceof Int16Array)
    throw new Error('Native voxel type does not match metadata.');
  let displayMin = Infinity,
    displayMax = -Infinity;
  const files: Zippable = {};
  const chunks: ChunkedManifest['volume']['chunks'] = [];
  const frames: Uint8Array[] = [];
  const encode = progress?.encode ?? encodeScanBlock;
  const descriptors = blockDescriptors(m.dimensions);
  const blocks = inOrder<
    Awaited<ReturnType<EncodeBlock>> & { start: Vec3; shape: Vec3; hash: string }
  >(8, ({ detail, base, start, shape, hash }) => {
    const file = chunkFile(3, chunks.length);
    // Already-compressed blocks are ZIP-stored for independent reads.
    files[file] = [detail, { level: 0 }];
    frames.push(base);
    chunks.push({ file, start, shape, bytes: detail.length, sha256: hash });
    progress?.onProgress?.(chunks.length / descriptors.length);
  });
  for (const { start, shape } of descriptors) {
    const words =
      m.dtype === 'int16'
        ? new Int16Array(shape[0] * shape[1] * shape[2])
        : new Uint16Array(shape[0] * shape[1] * shape[2]);
    let out = 0;
    for (let z = 0; z < shape[2]; z++)
      for (let y = 0; y < shape[1]; y++) {
        const from = ((z + start[2]) * h + y + start[1]) * w + start[0];
        words.set(voxels.subarray(from, from + shape[0]), out);
        out += shape[0];
      }
    for (const raw of words) {
      const value = displaySample(raw, m);
      if (value !== -32768) {
        displayMin = Math.min(displayMin, value);
        displayMax = Math.max(displayMax, value);
      }
    }
    await blocks.add(
      Promise.all([encode(words, shape, m), sha256(words)]).then(
        ([block, hash]) => ({ ...block, start, shape, hash }),
      ),
    );
  }
  await blocks.finish();
  const dimensions = m.dimensions.map((n) => Math.ceil(n / 2)) as Vec3;
  const preview = new Int16Array(dimensions[0] * dimensions[1] * dimensions[2]);
  for (let z = 0; z < dimensions[2]; z++)
    for (let y = 0; y < dimensions[1]; y++)
      for (let x = 0; x < dimensions[0]; x++) {
        preview[(z * dimensions[1] + y) * dimensions[0] + x] = displaySample(
          voxels[(2 * z * h + 2 * y) * w + 2 * x],
          m,
        );
      }
  const manifest: ChunkedManifest = {
    format: 'cbcter-scan',
    version: 3,
    name: options.name,
    createdAt: (options.createdAt ?? new Date()).toISOString(),
    generator: 'CBCTer',
    source: {
      format: volume.meta.format,
      formatLabel: volume.meta.formatLabel,
    },
    volume: {
      ...m,
      byteOrder: 'little-endian',
      layout: 'x-fastest',
      blockSize: [64, 64, 64],
      codec: 'zstd',
      filter: m.rounding ? 'interp-2x-rounded' : 'interp-2x',
      sha256: await sha256(voxels),
      chunks,
    },
    preview: {
      file: previewFile(3),
      dimensions,
      spacing: m.spacing.map((n) => 2 * n) as Vec3,
      dtype: 'int16',
      encoding: 'interp-2x',
      frames: frames.map((frame) => frame.length),
      sha256: await sha256(preview),
      sampling: 'nearest',
      step: 2,
    },
    display: options.windowLevel,
    scalarRange: Number.isFinite(displayMin)
      ? [displayMin, displayMax]
      : volume.meta.scalarRange,
    orientation: {
      nativeAxis: volume.meta.nativeAxis ?? VolumeAxis.Axial,
      ...(volume.meta.patientAxes
        ? { patientAxes: volume.meta.patientAxes }
        : {}),
    },
  };
  parseChunkedManifest(JSON.stringify(manifest));
  files[manifest.preview.file] = [joinBytes(frames), { level: 0 }];
  if (options.previewPng)
    files['preview.png'] = [options.previewPng, { level: 0 }];
  if (options.analysis) {
    const analysis = await buildCaseFiles(volume, manifest, options.analysis);
    Object.assign(files, analysis.files);
    manifest.extensions = {
      analysis: { version: 1, manifest: 'analysis/manifest.json' },
    };
  }
  files['cbct-scan.json'] = [
    new TextEncoder().encode(JSON.stringify(manifest)),
    { level: 6 },
  ];
  const data = zipSync(files, { level: 0 });
  return {
    blob: new Blob([data as Uint8Array<ArrayBuffer>], {
      type: 'application/zip',
    }),
    manifest,
  };
}
