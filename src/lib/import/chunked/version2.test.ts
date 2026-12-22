import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { packScan, scanKey } from '../../project/libraryScan';
import { sha256 } from './codec';
import { buildVersion2, makeNativeVolume } from './fixture';
import { openChunkedReader } from './reader';

describe('packages from before version 3', () => {
  it.each([false, true])(
    'open unchanged and are stored in the library as version 3 (unsigned: %s)',
    async (unsigned) => {
      const volume = makeNativeVolume([129, 67, 65], unsigned);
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
