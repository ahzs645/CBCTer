import 'fake-indexeddb/auto';
import { it, beforeEach, expect, vi } from 'vitest';
import { db } from '../../local-dexie/db';
import { caseFixture } from '../case/fixture';
import { readCaseMetadata } from '../case/archive';
import { bindVolume } from '../case/binding';
import { buildChunkedPackage } from '../import/chunked/package';
import { openChunkedReader } from '../import/chunked/reader';
import type { ChunkedSession } from '../import/chunked/session';
import {
  saveEditorVersion,
  saveStreamVersion,
  latestForVolume,
  savedSource,
  versionPackage,
  deleteLibraryScan,
  openVersionWorkspace,
  initialStreamState,
} from './scanLibrary';
import { buildVersion2 } from '../import/chunked/fixture';
import { packScan } from './libraryScan';
import { loadCaseEdits, saveCaseEdits } from '../case/caseEdits';

beforeEach(async () => {
  await db.savedScans.clear();
  await db.caseVersions.clear();
  await db.resultBlocks.clear();
  await db.caseEdits.clear();
});

it('keeps one scan, immutable predictions, and independent review and voxel edits', async () => {
  const { volume, workspace } = await caseFixture();
  const first = await saveEditorVersion(volume, workspace);
  const key = first.version.scanKey;
  const scan = await db.savedScans.get(key);
  const reader = await openChunkedReader({ blob: scan!.blob });
  expect(await readCaseMetadata(reader)).toBeFalsy();
  expect(await reader.materialize()).toEqual(volume.native!.voxels);
  expect((await saveEditorVersion(volume, workspace)).addedBytes).toBe(0);
  const originalBlocks = await db.resultBlocks.count();
  workspace.state.toothInstances![0].review = 'accepted';
  const review = await saveEditorVersion(volume, workspace);
  expect(review.scanAdded).toBe(false);
  expect(review.writtenBlocks).toBe(0);
  expect(review.addedBytes).toBe(review.version.index.byteLength);
  workspace.labelmaps![0].data[0] = 11;
  const edit = await saveEditorVersion(volume, workspace);
  expect(edit.writtenBlocks).toBe(2); // One new tile and its directory.
  expect(await db.resultBlocks.count()).toBe(originalBlocks + 2);
  expect(await db.caseVersions.count()).toBe(3);
  expect(await db.savedScans.count()).toBe(1);
  const earlier = await openVersionWorkspace(first.version.id, volume);
  const latest = await openVersionWorkspace(edit.version.id, volume);
  expect(earlier.state.toothInstances![0].review).toBe('unreviewed');
  expect(earlier.labelmaps![0].data[0]).toBe(0);
  expect(latest.labelmaps![0].data[0]).toBe(11);
  expect(latest.predictions![0].data[0]).toBe(0);
  expect(latest.state.toothInstances![0].review).toBe('accepted');
  expect(latest.masks).toEqual(workspace.masks);
  expect(latest.predictions).toEqual(workspace.predictions);
  expect((await latestForVolume(volume))!.id).toBe(edit.version.id);
});

it('stores an older scan in the smaller format after the next save', async () => {
  const { volume: flat, workspace } = await caseFixture();
  const volume = structuredClone(flat); // A fingerprint is kept per volume.
  // Scanner noise: the format is made for scans, not for flat test shapes.
  const { voxels } = volume.native!;
  for (let i = 0, seed = 1; i < voxels.length; i++) {
    seed = (seed * 48271) % 2147483647;
    voxels[i] += seed % 200;
  }
  workspace.binding = await bindVolume(volume);
  const first = await saveEditorVersion(volume, workspace);
  const key = first.version.scanKey;
  const blob = await buildVersion2(volume);
  const old = await openChunkedReader({ blob });
  await db.savedScans.put({ key, blob, manifest: old.manifest });

  workspace.state.toothInstances![0].review = 'accepted';
  await saveEditorVersion(volume, workspace);
  await vi.waitFor(async () =>
    expect((await db.savedScans.get(key))!.manifest.version).toBe(3),
  );
  const stored = (await db.savedScans.get(key))!;
  expect(stored.blob.size).toBeLessThan(blob.size);
  const reader = await openChunkedReader({ blob: stored.blob });
  expect(await reader.materialize()).toEqual(volume.native!.voxels);
  const versions = await db.caseVersions.toArray();
  expect(versions.map((v) => v.scanBytes)).toEqual([
    stored.blob.size,
    stored.blob.size,
  ]);
  const reopened = await openVersionWorkspace(first.version.id, volume);
  expect(reopened.state.toothInstances![0].review).toBe('unreviewed');
});

it('separates equal names with different voxels or calibration and deletes only the requested scan', async () => {
  const { volume, workspace } = await caseFixture();
  const one = await saveEditorVersion(volume, workspace);
  const changed = structuredClone(volume);
  changed.native!.voxels[0] = 245;
  const two = await saveEditorVersion(changed, {
    ...workspace,
    binding: await bindVolume(changed),
  });
  const recalibrated = structuredClone(volume);
  recalibrated.native!.metadata.calibration.intercept = 125;
  await saveEditorVersion(recalibrated, workspace);
  expect(await db.savedScans.count()).toBe(3);
  await expect(openVersionWorkspace(one.version.id, changed)).rejects.toThrow(
    /Wrong scan/,
  );
  await expect(
    openVersionWorkspace(one.version.id, recalibrated),
  ).rejects.toThrow(/Wrong scan/);
  await deleteLibraryScan(one.version.scanKey);
  expect(await db.savedScans.count()).toBe(2);
  expect(await db.caseVersions.count()).toBe(2);
  expect(
    await db.resultBlocks.where('scanKey').equals(one.version.scanKey).count(),
  ).toBe(0);
  await expect(savedSource(one.version.id)).rejects.toThrow(/no longer/);
  expect(
    (await openVersionWorkspace(two.version.id, changed)).state.caseNotes,
  ).toBe(workspace.state.caseNotes);
});

it('rolls back an interrupted save and coalesces concurrent identical commits', async () => {
  const { volume, workspace } = await caseFixture();
  const fail = vi
    .spyOn(db.caseVersions, 'add')
    .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  await expect(saveEditorVersion(volume, workspace)).rejects.toThrow(/full/);
  fail.mockRestore();
  expect(await db.savedScans.count()).toBe(0);
  expect(await db.resultBlocks.count()).toBe(0);
  const [one, two] = await Promise.all([
    saveEditorVersion(volume, workspace),
    saveEditorVersion(volume, workspace),
  ]);
  expect(one.version.id).toBe(two.version.id);
  expect(await db.caseVersions.count()).toBe(1);
  const size = await db.resultBlocks.count();
  workspace.labelmaps![0].data[0] = 11;
  const again = vi
    .spyOn(db.caseVersions, 'add')
    .mockRejectedValueOnce(new Error('quota'));
  await expect(saveEditorVersion(volume, workspace)).rejects.toThrow(/quota/);
  again.mockRestore();
  expect(await db.resultBlocks.count()).toBe(size);
  expect(
    (await openVersionWorkspace(one.version.id, volume)).labelmaps![0].data[0],
  ).toBe(0);
});

it('rejects missing and corrupt results before opening a version', async () => {
  const { volume, workspace } = await caseFixture();
  const { version } = await saveEditorVersion(volume, workspace);
  const block = (await db.resultBlocks.toArray())[0];
  await db.resultBlocks.delete([block.scanKey, block.hash]);
  await expect(savedSource(version.id)).rejects.toThrow(/Missing or damaged/);
  await db.resultBlocks.add({ ...block, data: new Uint8Array([2]) });
  await expect(savedSource(version.id)).rejects.toThrow(/Missing or damaged/);
  await db.caseVersions.update(version.id, { index: new Uint8Array([1]) });
  await expect(savedSource(version.id)).rejects.toThrow(/checksum/);
});

it('shares a scan across streaming and editing and keeps draft corrections out of old versions', async () => {
  const { volume, workspace } = await caseFixture();
  const { blob, manifest } = await buildChunkedPackage(volume, {
    name: 'Combined',
    windowLevel: volume.meta.initialWindowLevel,
    analysis: workspace,
  });
  const source = { blob };
  const metadata = await readCaseMetadata(await openChunkedReader(source));
  const session = {
    source,
    manifest,
    caseMetadata: metadata,
  } as ChunkedSession;
  const initial = initialStreamState(session);
  const first = await saveStreamVersion(session, initial, {});
  const corrected = await saveStreamVersion(session, initial, {
    swapSides: true,
    hiddenTeeth: ['stable-tooth-11'],
  });
  expect(corrected.writtenBlocks).toBe(0);
  const before = await savedSource(first.version.id);
  const after = await savedSource(corrected.version.id);
  expect('blob' in before && before.library?.edits).toEqual({});
  expect('blob' in after && after.library?.edits?.swapSides).toBe(true);
  const packed = await versionPackage(corrected.version.id);
  const reader = await openChunkedReader({ blob: packed });
  expect((await readCaseMetadata(reader))?.edits).toEqual({
    swapSides: true,
    hiddenTeeth: ['stable-tooth-11'],
  });
  expect((await reader.materialize()).length).toBe(volume.voxels.length);
  const reopened = await openVersionWorkspace(first.version.id, volume);
  expect(reopened.predictions).toEqual(workspace.predictions);
  await saveEditorVersion(volume, {
    ...reopened,
    state: { ...reopened.state, caseNotes: 'New note' },
  });
  expect(await db.savedScans.count()).toBe(1);
  expect(await db.caseVersions.count()).toBe(3);
  await saveCaseEdits('old', { swapSides: true });
  expect(await loadCaseEdits('run1', 'old')).toEqual({ swapSides: true });
  expect(await loadCaseEdits('run2', 'old')).toEqual({});
});

it('splits a scan with a short final slab, including packages without any model results', async () => {
  const { volume } = await caseFixture();
  const words = Int16Array.from({ length: 71 * 5 * 65 }, (_, i) => i % 173);
  const meta = {
    ...volume.meta,
    dimensions: [71, 5, 65] as [number, number, number],
    sliceCount: 65,
  };
  const { blob, manifest } = await buildChunkedPackage(
    { voxels: words, meta },
    { name: 'Scan', windowLevel: meta.initialWindowLevel },
  );
  const source = { blob };
  const packed = await packScan({ source });
  expect(
    await (await openChunkedReader({ blob: packed.blob })).materialize(),
  ).toEqual(words);
  const session = { source, manifest } as ChunkedSession;
  const { version } = await saveStreamVersion(
    session,
    initialStreamState(session),
    {},
  );
  const opened = await readCaseMetadata(
    await openChunkedReader(await savedSource(version.id)),
  );
  expect(opened?.manifest.layers).toEqual([]);
});
