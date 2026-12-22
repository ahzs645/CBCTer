import { unzipSync, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { LoadedVolume, Vec3 } from '../../../types';
import { packScan, scanKey } from '../../project/libraryScan';
import { displaySample } from '../../volume/native';
import { makeNativeVolume } from './fixture';
import { encodeChunk, sha256 } from './codec';
import { chunkFile, previewFile, type ChunkedManifest } from './manifest';
import { buildChunkedPackage } from './package';
import { openChunkedReader } from './reader';

/** The package as CBCTer wrote it before version 3. */
async function buildVersion2(volume: LoadedVolume): Promise<Blob> {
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

describe('packages from before version 3', () => {
  it.each([false, true])(
    'open unchanged and are stored in the library as version 3 (unsigned: %s)',
    async (unsigned) => {
      const volume = makeNativeVolume([129, 67, 65] as Vec3, unsigned);
      const blob = await buildVersion2(volume);
      const before = await openChunkedReader({ blob });
      expect(before.manifest.version).toBe(2);
      const words = await before.materialize();
      expect(await sha256(words)).toBe(await sha256(volume.native!.voxels));

      const saved = await packScan({ name: 'old', source: { blob } });
      expect(saved.manifest.version).toBe(3);
      expect(saved.key).toBe(
        await scanKey(before.manifest.volume.sha256, before.manifest.volume),
      );
      const names = Object.keys(
        unzipSync(new Uint8Array(await saved.blob.arrayBuffer())),
      );
      expect(names.some((name) => /\.(zst|i16)$/.test(name))).toBe(false);
      const after = await openChunkedReader({ blob: saved.blob });
      expect(await sha256(await after.materialize())).toBe(await sha256(words));
      expect(await sha256(await after.preview())).toBe(
        await sha256(await before.preview()),
      );
    },
  );
});
