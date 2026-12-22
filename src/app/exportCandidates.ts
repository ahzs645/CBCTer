import { anonymousScanName } from '../lib/import/scanPackage';
import type { ScanToExport } from '../lib/import/exportScans';
import { loadVolumeFromFolder } from '../lib/import/load-volume';
import { openChunkedReader } from '../lib/import/chunked/reader';
import { readScanSet } from '../lib/import/scanSet';
import { savedSource, scanFingerprint } from '../lib/project/scanLibrary';
import { db } from '../local-dexie/db';
import {
  ScanFolderSourceKind,
  type LoadedVolume,
  type ScanFolderEntry,
} from '../types';

/** Another scan that can go into the same exported file. */
export interface ExportCandidate {
  id: string;
  name: string;
  load: (analysis: boolean) => Promise<ScanToExport>;
}

const shortName = (file: string) => file.replace(/(\.cbct)?\.zip$/i, '');

/** A scan package, whatever its age, or a zipped scanner export. */
export function entryCandidate(
  entry: ScanFolderEntry,
  id: string = entry.relativePath,
): ExportCandidate {
  const name = shortName(entry.name);
  return {
    id: `file:${id}`,
    name,
    load: async (analysis) => {
      const source = entry.remoteUrl
        ? { url: entry.remoteUrl, part: entry.remotePart }
        : { blob: entry.file as Blob };
      const reader = await openChunkedReader(source, 0).catch(() => null);
      if (reader)
        return {
          name: anonymousScanName(reader.manifest.name),
          source,
          analysis,
        };
      const { volume } = await loadVolumeFromFolder(
        {
          kind: ScanFolderSourceKind.FileList,
          label: entry.name,
          entries: [entry],
        },
        undefined,
        { packageLevel: 'full' },
      );
      return {
        name: anonymousScanName(volume.meta.scanId),
        volume,
        options: {
          windowLevel: volume.meta.initialWindowLevel,
          storage: 'streamable',
        },
      };
    },
  };
}

export async function fileCandidates(file: File): Promise<ExportCandidate[]> {
  const entry = { name: file.name, relativePath: file.name, file };
  const scans = await readScanSet(entry).catch(() => null);
  return (scans ?? [entry]).map((scan) =>
    entryCandidate(scan, `${file.name}:${file.size}:${scan.relativePath}`),
  );
}

/** The other scans of the file that is open. */
export const groupCandidates = (group: LoadedVolume['scanGroup']) =>
  (group?.scans ?? [])
    .filter((_, index) => index !== group!.index)
    .map((scan) => entryCandidate(scan));

/** Saved scans, newest version of each, without the one that is open. */
export async function libraryCandidates(
  volume: LoadedVolume,
): Promise<ExportCandidate[]> {
  const open = await scanFingerprint(volume);
  const versions = await db.caseVersions
    .orderBy('createdAt')
    .reverse()
    .toArray();
  const seen = new Set([open]);
  return versions
    .filter(({ scanKey }) => !seen.has(scanKey) && seen.add(scanKey))
    .map((version) => ({
      id: `library:${version.scanKey}`,
      name: version.name,
      load: async (analysis) => ({
        name: anonymousScanName(version.name),
        source: await savedSource(version.id),
        analysis,
      }),
    }));
}

export const setFileName = (date = new Date()) =>
  `CBCT_scans_${date.toISOString().slice(0, 10).replace(/-/g, '')}`;
