import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { caseFixture } from '../case/fixture';
import { db } from '../../local-dexie/db';
import { BLOCK_BYTES } from './projectBlocks';
import { saveLatestProject, loadLatestProject } from './localProjectStore';

beforeEach(async () => {
  await db.projects.clear();
  await db.projectBlocks.clear();
});
it('local saving restores labelmaps, immutable predictions and scan binding along with the case state', async () => {
  const { workspace } = await caseFixture();
  await saveLatestProject(workspace);
  const restored = await loadLatestProject();
  expect(restored!.labelmaps).toEqual(workspace.labelmaps);
  expect(restored!.predictions).toEqual(workspace.predictions);
  expect(restored!.masks).toEqual(workspace.masks);
  expect(restored!.manifest.binding).toEqual(workspace.binding);
  expect(restored!.manifest.state.toothInstances).toEqual(
    workspace.state.toothInstances,
  );
  expect(
    restored!.manifest.dataSources.filter((s) => s.role === 'labelmap'),
  ).toHaveLength(2);
});

it('stores sparse data once and only rewrites a changed block', async () => {
  const { workspace } = await caseFixture();
  const data = new Uint8Array(BLOCK_BYTES * 2 + 11);
  data[3] = 5;
  const input = {
    ...workspace,
    masks: [],
    surfaces: [],
    labelmaps: [{ id: 'm', data }],
    predictions: [{ id: 'p', data: data.slice() }],
  };
  const saved = await saveLatestProject(input);
  expect(saved.writtenBlocks).toBe(1);
  expect(saved.storedBytes).toBeLessThan(5000);
  expect((await saveLatestProject(input)).writtenBlocks).toBe(0);
  data[BLOCK_BYTES + 2] = 10;
  expect((await saveLatestProject(input)).writtenBlocks).toBe(1);
  const restored = await loadLatestProject();
  expect(restored!.labelmaps[0].data[BLOCK_BYTES + 2]).toBe(10);
  expect(restored!.predictions![0].data[BLOCK_BYTES + 2]).toBe(0);
  restored!.labelmaps[0].data[3] = 0;
  expect(restored!.predictions![0].data[3]).toBe(5);
  await saveLatestProject({ ...input, labelmaps: [], predictions: [] });
  expect(await db.projectBlocks.count()).toBe(0);
});

it('keeps the previous snapshot when the new metadata write fails', async () => {
  const { workspace } = await caseFixture();
  await saveLatestProject(workspace);
  const spy = vi
    .spyOn(db.projects, 'put')
    .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  await expect(
    saveLatestProject({
      ...workspace,
      masks: [],
      labelmaps: [],
      predictions: [],
      surfaces: [],
    }),
  ).rejects.toThrow('full');
  spy.mockRestore();
  expect((await loadLatestProject())!.labelmaps).toEqual(workspace.labelmaps);
  await db.projectBlocks.clear();
  await expect(loadLatestProject()).rejects.toThrow('Missing local');
  await saveLatestProject(workspace);
  expect((await loadLatestProject())!.labelmaps).toEqual(workspace.labelmaps);
});

it('opens a version 3 raw save before upgrading it on the next explicit save', async () => {
  const { workspace } = await caseFixture();
  await db.projects.put({
    ...workspace,
    id: 'latest',
    name: 'legacy',
    createdAt: 1,
    updatedAt: 2,
  });
  expect((await loadLatestProject())!.predictions).toEqual(
    workspace.predictions,
  );
  await saveLatestProject(workspace);
  expect((await db.projects.get('latest'))?.packed?.version).toBe(1);
});

it('keeps unaligned views and detects altered data', async () => {
  const { workspace } = await caseFixture();
  const data = new Uint8Array(15).subarray(1);
  data[13] = 99;
  const input = {
    ...workspace,
    masks: [{ id: 'mask', data }],
    predictions: [],
    surfaces: [],
    labelmaps: [],
  };
  expect((await saveLatestProject(input)).storedBytes).toBe(14);
  expect((await loadLatestProject())!.masks[0].data).toEqual(data);
  const [block] = await db.projectBlocks.toArray();
  block.data[0] = 12;
  await db.projectBlocks.put(block);
  await expect(loadLatestProject()).rejects.toThrow(/checksum/);
});
