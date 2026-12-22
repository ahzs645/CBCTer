import { geometryHash } from '../case/binding';
import type { ChunkedManifest } from '../import/chunked/manifest';
import {
  createEncodePool,
  type EncodeBlock,
} from '../import/chunked/encodePool';
import { buildChunkedPackage } from '../import/chunked/package';
import type { PackageSourceDescriptor } from '../import/chunked/reader';
import { repackScan } from '../import/chunked/repack';
import type { NativeVoxelMetadata } from '../volume/native';
import type { LoadedVolume } from '../../types';

export interface LibraryScan {
  key: string;
  blob: Blob;
  manifest: ChunkedManifest;
}

// Equal voxel bytes with a different orientation or calibration are different scans.
export async function scanKey(hash: string, v: NativeVoxelMetadata) {
  const fields = [
    v.dtype,
    v.bitsStored,
    v.highBit ?? null,
    v.paddingValue,
    v.calibration.divisor,
    v.calibration.slope,
    v.calibration.intercept,
  ];
  return [hash, await geometryHash(v), JSON.stringify(fields)].join('/');
}

export type ScanInput =
  | { source: PackageSourceDescriptor }
  | { volume: Pick<LoadedVolume, 'meta' | 'voxels' | 'native'>; name: string };

/** Separate a streamable archive without materializing its native grid or
 * persisting the original, potentially mixed scan + analysis ZIP. Older
 * version 2 scans are repacked block by block into the smaller version 3. */
export async function packScan(input: ScanInput): Promise<LibraryScan> {
  const pool = createEncodePool();
  try {
    return await pack(input, pool.encode);
  } finally {
    pool.dispose();
  }
}

async function pack(
  input: ScanInput,
  encode: EncodeBlock,
): Promise<LibraryScan> {
  if ('volume' in input) {
    const { volume, name } = input;
    const { blob, manifest } = await buildChunkedPackage(
      volume,
      { name, windowLevel: volume.meta.initialWindowLevel },
      { encode },
    );
    return {
      blob,
      manifest,
      key: await scanKey(manifest.volume.sha256, manifest.volume),
    };
  }
  const { blob, manifest } = await repackScan(input.source, { encode });
  return {
    blob,
    manifest,
    key: await scanKey(manifest.volume.sha256, manifest.volume),
  };
}
