import { prepareBlocks, unpackBlocks } from './projectBlocks';
import type { ScanBinding } from '../case/types';
import { db, type LocalProjectRecord } from '../../local-dexie/db';
import { PROJECT_ARCHIVE_VERSION, type ProjectArchive } from './exportProject';
import type { StudyState } from '../../domain/types';
import { normalizeStudyState } from '../../domain/studyState';
import { sanitizePathSegment } from '../import/fileTypes';

export interface LocalProjectInput {
  state: StudyState;
  binding?: ScanBinding;
  labelmaps?: Array<{ id: string; data: Uint8Array }>;
  predictions?: Array<{ id: string; data: Uint8Array }>;
  masks: Array<{ id: string; data: Uint8Array }>;
  surfaces: Array<{ id: string; data: Uint8Array }>;
}

const LOCAL_PROJECT_ID = 'latest';

export async function saveLatestProject(input: LocalProjectInput) {
  const { state, binding } = input;
  const previous = await db.transaction(
    'r',
    db.projects,
    db.projectBlocks,
    async () => {
      const record = await db.projects.get(LOCAL_PROJECT_ID);
      if (record?.packed) {
        // Rebuild missing blocks from the open case on the next explicit save.
        const present = new Set(
          await db.projectBlocks.toCollection().primaryKeys(),
        );
        for (const hash of Object.keys(record.packed.sizes)) {
          if (!present.has(hash)) delete record.packed.sizes[hash];
        }
      }
      return record;
    },
  );
  const { index, additions, rawBytes, storedBytes } = await prepareBlocks(
    input,
    previous?.packed,
  );
  const now = Date.now();
  const record: LocalProjectRecord = {
    id: LOCAL_PROJECT_ID,
    name: state.study?.name ?? 'CBCTer project',
    state,
    binding,
    masks: [],
    surfaces: [],
    packed: index,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  // Only the 'latest' slot owns this table. Discard replaced blocks and commit
  // the new index together. A quota error rolls the entire replacement back.
  await db.transaction('rw', db.projects, db.projectBlocks, async () => {
    const keys = new Set(await db.projectBlocks.toCollection().primaryKeys());
    const incoming = new Set(additions.map((b) => b.hash));
    if (
      Object.keys(index.sizes).some(
        (hash) => !keys.has(hash) && !incoming.has(hash),
      )
    ) {
      throw new Error(
        'Local storage changed during save. Retry saving this case.',
      );
    }
    await db.projectBlocks.bulkDelete(
      [...keys].filter((hash) => index.sizes[hash] === undefined),
    );
    await db.projectBlocks.bulkPut(additions);
    await db.projects.put(record);
  });
  return { rawBytes, storedBytes, writtenBlocks: additions.length };
}

export async function loadLatestProject(): Promise<ProjectArchive | null> {
  const snapshot = await db.transaction(
    'r',
    db.projects,
    db.projectBlocks,
    async () => {
      const meta = await db.projects.get(LOCAL_PROJECT_ID);
      if (!meta) return null;
      return {
        meta,
        blocks: meta.packed ? await db.projectBlocks.toArray() : [],
      };
    },
  );
  if (!snapshot) return null;
  const { meta, blocks } = snapshot;
  const record = meta.packed
    ? { ...meta, ...(await unpackBlocks(meta.packed, blocks)) }
    : meta;
  return {
    manifest: {
      version: PROJECT_ARCHIVE_VERSION,
      app: 'CBCTer',
      binding: record.binding,
      exportedAt: new Date(record.updatedAt).toISOString(),
      predictions: (record.predictions ?? []).map((p) => ({
        id: p.id,
        path: `predictions/${sanitizePathSegment(p.id)}.uint16.raw`,
        bytes: p.data.length,
      })),
      dataSources: [
        ...(record.labelmaps ?? []).map((p) => ({
          id: p.id,
          kind: 'embedded' as const,
          role: 'labelmap' as const,
          path: `labelmaps/${sanitizePathSegment(p.id)}.uint16.raw`,
          bytes: p.data.length,
        })),
        ...(record.predictions ?? []).map((p) => ({
          id: p.id,
          kind: 'embedded' as const,
          role: 'prediction' as const,
          path: `predictions/${sanitizePathSegment(p.id)}.uint16.raw`,
          bytes: p.data.length,
        })),
        ...record.masks.map((mask) => ({
          id: mask.id,
          kind: 'embedded' as const,
          role: 'mask' as const,
          path: `masks/${sanitizePathSegment(mask.id)}.bin`,
          bytes: mask.data.byteLength,
        })),
        ...record.surfaces.map((surface) => ({
          id: surface.id,
          kind: 'embedded' as const,
          role: 'surface' as const,
          path: `surfaces/${sanitizePathSegment(surface.id)}.stl`,
          bytes: surface.data.byteLength,
        })),
      ],
      state: normalizeStudyState(record.state),
      masks: record.masks.map((mask) => ({
        id: mask.id,
        path: `masks/${sanitizePathSegment(mask.id)}.bin`,
        bytes: mask.data.byteLength,
      })),
      labelmaps: (record.labelmaps ?? []).map((labelmap) => ({
        id: labelmap.id,
        path: `labelmaps/${sanitizePathSegment(labelmap.id)}.uint16.raw`,
        bytes: labelmap.data.byteLength,
      })),
      surfaces: record.surfaces.map((surface) => ({
        id: surface.id,
        path: `surfaces/${sanitizePathSegment(surface.id)}.stl`,
        bytes: surface.data.byteLength,
      })),
    },
    predictions: record.predictions ?? [],
    masks: record.masks,
    labelmaps: record.labelmaps ?? [],
    surfaces: record.surfaces,
  };
}
