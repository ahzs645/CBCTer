import { zipSync, type Zippable } from 'fflate';
import { VolumeAxis, type LoadedVolume, type Vec3 } from '../../../types';
import { displaySample, displayVoxels } from '../../volume/native';
import { encodeChunk } from './codec';
import { chunkFile, previewFile, type ChunkedManifest } from './manifest';
import { buildChunkedPackage } from './package';

/** A small synthetic scan that uses the whole 16-bit range, for tests. */
export function makeNativeVolume(
  dimensions: Vec3 = [129, 67, 65],
  unsigned = false,
): LoadedVolume {
  const words = unsigned
    ? new Uint16Array(dimensions.reduce((a, b) => a * b, 1))
    : new Int16Array(dimensions.reduce((a, b) => a * b, 1));
  for (let i = 0; i < words.length; i++) words[i] = i * 1837;
  const native = {
    voxels: words,
    metadata: {
      dimensions,
      spacing: [0.125, 0.16, 0.2] as Vec3,
      dtype: unsigned ? ('uint16' as const) : ('int16' as const),
      bitsStored: 16,
      paddingValue: unsigned ? null : -32768,
      origin: [-40, -50, 30] as Vec3,
      direction: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as [Vec3, Vec3, Vec3],
      coordinateSystem: 'LPS' as const,
      representation: 'native' as const,
      calibration: { divisor: 1, slope: 1, intercept: unsigned ? -32768 : 0 },
    },
  };
  return {
    native,
    voxels: displayVoxels(words, native.metadata),
    histogram: new Uint32Array(65536),
    meta: {
      dimensions,
      spacing: native.metadata.spacing,
      format: 'dicom',
      formatLabel: 'DICOM CT',
      scanId: 'test',
      scalarRange: [-32767, 32767],
      initialWindowLevel: { window: 3000, level: 600 },
      sliceCount: dimensions[2],
      bytesPerVoxel: 2,
      headerFileName: '',
      slicePrefix: '',
      sliceFiles: [],
      nativeAxis: VolumeAxis.Axial,
    },
  };
}

/** The package as CBCTer wrote it before version 3. */
export async function buildVersion2(volume: LoadedVolume): Promise<Blob> {
  const { manifest } = await buildChunkedPackage(volume, {
    name: 'old',
    windowLevel: { window: 3000, level: 600 },
  });
  const old: ChunkedManifest = structuredClone(manifest);
  const { voxels, metadata } = volume.native!;
  const [w, h] = metadata.dimensions;
  const files: Zippable = {};
  for (const [i, { start, shape }] of manifest.volume.chunks.entries()) {
    const words = new (metadata.dtype === 'int16' ? Int16Array : Uint16Array)(
      shape[0] * shape[1] * shape[2],
    );
    for (let z = 0, at = 0; z < shape[2]; z++)
      for (let y = 0; y < shape[1]; y++, at += shape[0]) {
        const from = ((z + start[2]) * h + y + start[1]) * w + start[0];
        words.set(voxels.subarray(from, from + shape[0]), at);
      }
    const data = await encodeChunk(words, shape[0]);
    const file = chunkFile(2, i);
    files[file] = [data, { level: 0 }];
    old.volume.chunks[i] = {
      ...old.volume.chunks[i],
      file,
      bytes: data.length,
    };
  }
  const [pw, ph, pd] = manifest.preview.dimensions;
  const preview = new Int16Array(pw * ph * pd);
  for (let z = 0, i = 0; z < pd; z++)
    for (let y = 0; y < ph; y++)
      for (let x = 0; x < pw; x++)
        preview[i++] = displaySample(
          voxels[(2 * z * h + 2 * y) * w + 2 * x],
          metadata,
        );
  files[previewFile(2)] = new Uint8Array(preview.buffer);
  old.version = 2;
  old.volume.filter = 'x-delta-byte-shuffle';
  old.preview.file = previewFile(2);
  old.preview.encoding = 'raw';
  delete old.preview.frames;
  files['cbct-scan.json'] = new TextEncoder().encode(JSON.stringify(old));
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>]);
}
