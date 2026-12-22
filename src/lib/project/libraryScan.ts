import { sha256 as incrementalHash } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { geometryHash } from '../case/binding';
import { encodeScanBlock } from '../import/chunked/codec';
import {
  openChunkedReader,
  type PackageSourceDescriptor,
} from '../import/chunked/reader';
import { buildChunkedPackage, joinBytes } from '../import/chunked/package';
import {
  chunkFile,
  parseChunkedManifest,
  previewFile,
  type ChunkedManifest,
} from '../import/chunked/manifest';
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
  const manifest = structuredClone(reader.manifest);
  const repack = manifest.version === 2;
  const frames: Uint8Array[] = [];
  // Checks the preview against its hash before anything is stored.
  await reader.preview();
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
  // Hash in native x-fastest order, even though the file is tiled.
  const [width, height, depth] = v.dimensions;
  const hasher = incrementalHash.create();
  const slab = new Uint16Array(width * height * Math.min(depth, 64));
  let slabStart = 0;
  for (const [index, c] of reader.manifest.volume.chunks.entries()) {
    const [x, y, z] = c.start;
    if (z !== slabStart) {
      hasher.update(new Uint8Array(slab.buffer));
      slabStart = z;
    }
    const words = await reader.chunk(c);
    const [w, h, d] = c.shape;
    for (let k = 0; k < d; k++)
      for (let j = 0; j < h; j++) {
        const offset = (k * h + j) * w;
        slab.set(
          words.subarray(offset, offset + w),
          (k * height + y + j) * width + x,
        );
      }
    if (repack) {
      const { detail, base } = await encodeScanBlock(
        words,
        c.shape,
        v.paddingValue,
      );
      const file = chunkFile(3, index);
      v.chunks[index] = { ...c, file, bytes: detail.length };
      frames.push(base);
      add(file, detail);
    } else add(c.file, await reader.fileBytes(c.file, c.bytes));
  }
  hasher.update(
    new Uint8Array(slab.buffer, 0, (depth - slabStart) * width * height * 2),
  );
  if (bytesToHex(hasher.digest()) !== v.sha256)
    throw new Error('Scan checksum mismatch.');
  if (repack) {
    manifest.version = 3;
    v.filter = 'interp-2x';
    manifest.preview = {
      ...manifest.preview,
      file: previewFile(3),
      encoding: 'interp-2x',
      frames: frames.map((frame) => frame.length),
    };
    parseChunkedManifest(JSON.stringify(manifest));
    add(manifest.preview.file, joinBytes(frames));
  } else {
    const { file, frames: sizes } = manifest.preview;
    add(
      file,
      await reader.fileBytes(
        file,
        sizes!.reduce((a, b) => a + b, 0),
      ),
    );
  }
  add(
    'cbct-scan.json',
    new TextEncoder().encode(JSON.stringify(manifest)),
    true,
  );
  zip.end();
  return {
    manifest,
    blob: new Blob(parts, { type: 'application/zip' }),
    key: await scanKey(v.sha256, v),
  };
}
