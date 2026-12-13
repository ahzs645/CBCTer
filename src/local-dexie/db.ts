import type { LibraryScan } from '../lib/project/libraryScan';
import type { ResultBlock, SavedVersion } from '../lib/project/scanLibrary';
import type { BlockIndex, ProjectBlock } from '../lib/project/projectBlocks';
import type { ScanBinding } from '../lib/case/types';
import Dexie, { type Table } from 'dexie';
import type { ScanStudy, StudyState, ViewerPreset } from '../domain/types';

export interface LocalProjectRecord {
  packed?: BlockIndex;
  id: string;
  name: string;
  state: StudyState;
  binding?: ScanBinding;
  labelmaps?: Array<{ id: string; data: Uint8Array }>;
  predictions?: Array<{ id: string; data: Uint8Array }>;
  masks: Array<{ id: string; data: Uint8Array }>;
  surfaces: Array<{ id: string; data: Uint8Array }>;
  createdAt: number;
  updatedAt: number;
}

/** Edits to a streamed case, kept on this device (see lib/case/caseEdits). */
export interface CaseEditsRecord {
  key: string;
  updatedAt: number;
  edits: unknown;
}

export class CBCTerDexie extends Dexie {
  studies!: Table<ScanStudy, string>;
  presets!: Table<ViewerPreset, string>;
  savedScans!: Table<LibraryScan, string>;
  caseVersions!: Table<SavedVersion, string>;
  resultBlocks!: Table<ResultBlock, [string, string]>;
  projectBlocks!: Table<ProjectBlock, string>;
  projects!: Table<LocalProjectRecord, string>;
  caseEdits!: Table<CaseEditsRecord, string>;

  constructor() {
    super('cbcter-local');

    this.version(1).stores({
      studies:
        'id, source, status, updatedAt, deletedAt, studyInstanceUid, seriesInstanceUid',
      presets: 'id, studyId, updatedAt, deletedAt',
    });
    this.version(2).stores({
      studies:
        'id, source, status, updatedAt, deletedAt, studyInstanceUid, seriesInstanceUid',
      presets: 'id, studyId, updatedAt, deletedAt',
      projects: 'id, updatedAt',
    });
    this.version(3).stores({
      studies:
        'id, source, status, updatedAt, deletedAt, studyInstanceUid, seriesInstanceUid',
      presets: 'id, studyId, updatedAt, deletedAt',
      projects: 'id, updatedAt',
      caseEdits: 'key, updatedAt',
    });
    this.version(4).stores({ projectBlocks: 'hash' });
    this.version(5).stores({
      savedScans: 'key',
      caseVersions: 'id,scanKey,createdAt,[scanKey+createdAt]',
      resultBlocks: '[scanKey+hash],scanKey',
    });
  }
}

export const db = new CBCTerDexie();
