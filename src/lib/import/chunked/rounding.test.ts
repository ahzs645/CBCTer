import { describe, expect, it } from 'vitest';
import { createEmptyStudyState } from '../../../domain/studyState';
import type { LoadedVolume, Vec3 } from '../../../types';
import { readCaseMetadata } from '../../case/archive';
import { displayVoxels } from '../../volume/native';
import { makeNativeVolume } from './fixture';
import { buildChunkedPackage } from './package';
import { openChunkedReader } from './reader';
import { repackScan } from './repack';
import { fromSteps, roundWords, toSteps, validStep } from './rounding';

const options = { name: 'test', windowLevel: { window: 3000, level: 600 } };

/** A smooth object in scanner-like noise, with an outside where padded. */
function noisyVolume(unsigned: boolean, noise = 200): LoadedVolume {
  const volume = makeNativeVolume([129, 67, 65] as Vec3, unsigned);
  const { voxels, metadata } = volume.native!;
  let seed = 7;
  for (let i = 0; i < voxels.length; i++) {
    seed = (seed * 48271) % 2147483647;
    const x = i % 129;
    voxels[i] =
      !unsigned && x < 9
        ? -32768
        : 3000 + 900 * Math.sin(x / 20) + (noise * seed) / 2147483647;
  }
  volume.voxels = displayVoxels(voxels, metadata);
  return volume;
}

describe('rounded copies', () => {
  it('is off by at most half a step and never touches the ends of the range', () => {
    for (const v of [
      { dtype: 'int16' as const, paddingValue: -32768 },
      { dtype: 'uint16' as const, paddingValue: 65535 },
      { dtype: 'uint16' as const, paddingValue: 0 },
    ])
      for (const step of [2, 8, 64, 1024]) {
        if (!validStep(step, v.paddingValue)) continue;
        const words = Uint16Array.from({ length: 65536 }, (_, i) => i);
        const exact = v.dtype === 'int16' ? new Int16Array(words) : words;
        const rounded = roundWords(exact, v, step);
        const meta = { ...v, rounding: { step } };
        expect(fromSteps(toSteps(rounded, meta), meta)).toEqual(rounded);
        let worst = 0;
        exact.forEach((value, i) => {
          if ((value === v.paddingValue) !== (rounded[i] === v.paddingValue))
            worst = Infinity;
          else worst = Math.max(worst, Math.abs(rounded[i] - value));
        });
        expect(worst).toBe(step / 2);
      }
    // With this step the middle of a step would read as "outside".
    expect(validStep(16, 8)).toBe(false);
    expect(validStep(6, null)).toBe(false);
  });

  it.each([false, true])(
    'repacks a scan smaller and verifiable (unsigned: %s)',
    async (unsigned) => {
      const volume = noisyVolume(unsigned);
      const { blob } = await buildChunkedPackage(volume, options);
      const { blob: small, manifest } = await repackScan(
        { blob },
        { round: true, name: 'smaller' },
      );
      const step = manifest.volume.rounding!.step;
      expect(step).toBe(8);
      expect(small.size).toBeLessThan(blob.size * 0.75);
      const reader = await openChunkedReader({ blob: small });
      expect(reader.manifest.name).toBe('smaller');
      const words = await reader.materialize();
      const exact = volume.native!.voxels;
      let off = 0;
      for (let i = 0; i < words.length; i++)
        off = Math.max(off, Math.abs(words[i] - exact[i]));
      expect(off).toBeLessThanOrEqual(step / 2);
      const preview = await reader.preview();
      const shown = displayVoxels(words, reader.manifest.volume);
      expect(preview[70]).toBe(shown[(2 * 129 + 2 * 5) as number]);
      // Not rounded a second time, and still rounded when written again.
      const again = await repackScan({ blob: small }, { round: true });
      expect(again.manifest.volume.sha256).toBe(manifest.volume.sha256);
      const rebuilt = await buildChunkedPackage(
        {
          ...volume,
          native: { voxels: words, metadata: reader.manifest.volume },
        },
        options,
      );
      expect(rebuilt.manifest.volume.sha256).toBe(manifest.volume.sha256);
      expect(rebuilt.blob.size).toBeLessThan(blob.size * 0.75);
    },
  );

  it('keeps outlines and corrections, or takes newer ones', async () => {
    const { blob } = await buildChunkedPackage(noisyVolume(false), options);
    const study = new TextEncoder().encode(
      JSON.stringify(createEmptyStudyState(null)),
    );
    const first = await repackScan(
      { blob },
      { analysis: { study, edits: { swapSides: true } } },
    );
    const read = async (copy: Blob) =>
      readCaseMetadata(await openChunkedReader({ blob: copy }));
    expect((await read(first.blob))?.edits?.swapSides).toBe(true);
    const small = await repackScan(
      { blob: first.blob },
      { round: true, analysis: true },
    );
    expect(small.manifest.volume.rounding).toBeDefined();
    const kept = await read(small.blob);
    expect(kept?.edits?.swapSides).toBe(true);
    expect(kept?.manifest.scanSha256).toBe(small.manifest.volume.sha256);
    const newer = await repackScan(
      { blob: first.blob },
      { analysis: { study, edits: {} } },
    );
    expect((await read(newer.blob))?.edits?.swapSides).toBeFalsy();
    const bare = await repackScan({ blob: first.blob });
    expect(await read(bare.blob)).toBeUndefined();
  });

  it('leaves a scan without noise exact', async () => {
    const { blob, manifest } = await buildChunkedPackage(
      noisyVolume(false, 4),
      options,
    );
    const copy = await repackScan({ blob }, { round: true });
    expect(copy.manifest.volume.rounding).toBeUndefined();
    expect(copy.manifest.volume.sha256).toBe(manifest.volume.sha256);
  });
});
