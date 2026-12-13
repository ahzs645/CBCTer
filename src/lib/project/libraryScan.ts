import { sha256 as incrementalHash } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { geometryHash } from '../case/binding';
import { decodeChunk, sha256 } from '../import/chunked/codec';
import {
  openChunkedReader,
  type PackageSourceDescriptor,
} from '../import/chunked/reader';
import { buildChunkedPackage } from '../import/chunked/package';
import type { ChunkedManifest } from '../import/chunked/manifest';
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
 * persisting the original, potentially mixed scan + analysis ZIP. */
export async function packScan(input: ScanInput): Promise<LibraryScan> {
  if ('volume' in input) {
    const { volume, name } = input;
    const { blob, manifest } = await buildChunkedPackage(volume, {
      name,
      windowLevel: volume.meta.initialWindowLevel,
    });
    return {
      blob,
      manifest,
      key: await scanKey(manifest.volume.sha256, manifest.volume),
    };
  }
  const reader = await openChunkedReader(input.source, 0);
  const manifest = { ...reader.manifest };
  delete manifest.extensions;
  const v = manifest.volume;
  const parts: BlobPart[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  function add(name: string, data: Uint8Array, deflate = false) {
    const entry = deflate
      ? new ZipDeflate(name, { level: 6 })
      : new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  add(
    'cbct-scan.json',
    new TextEncoder().encode(JSON.stringify(manifest)),
    true,
  );
  add(
    manifest.preview.file,
    new Uint8Array((await reader.preview()).buffer),
    true,
  );
  // Hash in native x-fastest order, even though the file is tiled.
  const [width, height, depth] = v.dimensions;
  const hasher = incrementalHash.create();
  const slab = new Uint16Array(width * height * Math.min(depth, 64));
  let base = 0;
  for (const c of v.chunks) {
    const [x, y, z] = c.start;
    if (z !== base) {
      hasher.update(new Uint8Array(slab.buffer));
      base = z;
    }
    const encoded = await reader.fileBytes(c.file, c.bytes);
    const words = await decodeChunk(encoded, c.shape, v.dtype);
    if ((await sha256(words)) !== c.sha256)
      throw new Error('Scan block checksum mismatch.');
    const [w, h, d] = c.shape;
    for (let k = 0; k < d; k++)
      for (let j = 0; j < h; j++) {
        const offset = (k * h + j) * w;
        slab.set(
          words.subarray(offset, offset + w),
          (k * height + y + j) * width + x,
        );
      }
    add(c.file, encoded);
  }
  hasher.update(
    new Uint8Array(slab.buffer, 0, (depth - base) * width * height * 2),
  );
  if (bytesToHex(hasher.digest()) !== v.sha256)
    throw new Error('Scan checksum mismatch.');
  zip.end();
  return {
    manifest,
    blob: new Blob(parts, { type: 'application/zip' }),
    key: await scanKey(v.sha256, v),
  };
}
