import {
  Zip,
  ZipDeflate,
  ZipPassThrough,
  zipSync,
  unzipSync,
  type Zippable,
} from 'fflate';
import { db } from '../../local-dexie/db';
import {
  createEmptyStudyState,
  createStudyImageLayer,
} from '../../domain/studyState';
import type { StudyState } from '../../domain/types';
import type { LoadedVolume } from '../../types';
import {
  buildCaseFiles,
  readCaseMetadata,
  readCaseWorkspace,
} from '../case/archive';
import { bindVolume, geometryHash, identityAffine } from '../case/binding';
import { hasEdits, type CaseEdits } from '../case/caseEdits';
import type { AnalysisManifest, CaseWorkspace } from '../case/types';
import { blobSource } from '../import/byteSource';
import { scanPackageFileName } from '../import/scanPackage';
import { readZipEntry, readZipIndex } from '../import/zipIndex';
import { decodeChunk, sha256 } from '../import/chunked/codec';
import {
  openChunkedReader,
  type PackageSourceDescriptor,
} from '../import/chunked/reader';
import type { ChunkedSession } from '../import/chunked/session';
import { buildScanInWorker } from './buildScanInWorker';
import { scanKey, type LibraryScan } from './libraryScan';

export interface ResultBlock {
  scanKey: string;
  hash: string;
  data: Uint8Array;
}
export interface SavedVersion {
  id: string;
  scanKey: string;
  name: string;
  createdAt: number;
  modelNames: string[];
  toothCount: number;
  labelmapIds: string[];
  predictionCount: number;
  surfaceCount: number;
  hasStreamEdits: boolean;
  reviewed: number;
  scanBytes: number;
  resultBytes: number;
  addedBytes: number;
  digest: string;
  // Compressed study, edits, and a reference to the immutable result directory.
  index: Uint8Array;
}
const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x));
const parse = <T>(b: Uint8Array): T => JSON.parse(new TextDecoder().decode(b));
const asBlob = (b: Uint8Array) => new Blob([b as Uint8Array<ArrayBuffer>]);
const manifestName = 'analysis/manifest.json';
// A fixed timestamp makes identical saves byte-identical. The user-facing
// save time lives on the version, never inside a content-addressed block.
const pack = (files: Zippable) =>
  zipSync(files, { mtime: new Date(2000, 0, 1) });
const streamResults = new WeakMap<ChunkedSession, string>();

async function editorKey(volume: LoadedVolume) {
  const binding = await bindVolume(volume);
  return scanKey(
    binding.sha256,
    volume.native?.metadata ?? {
      ...binding.geometry,
      dtype: 'int16',
      bitsStored: 16,
      paddingValue: volume.voxels.includes(-32768) ? -32768 : null,
      representation: 'processed',
      calibration: { divisor: 1, slope: 1, intercept: 0 },
    },
  );
}

function unpackIndex(version: SavedVersion) {
  const files = unzipSync(version.index);
  return {
    root: parse<string>(files['root.json']),
    study: files['study.json'],
    edits: parse<CaseEdits>(files['edits.json']),
  };
}

async function descriptor(
  scan: LibraryScan,
  id: string,
  study: Uint8Array,
  edits: CaseEdits,
  root: string,
  blocks: Map<string, Uint8Array>,
) {
  const directory = unzipSync(blocks.get(root)!);
  const manifest = parse<AnalysisManifest>(directory[manifestName]);
  manifest.studySha256 = await sha256(study);
  const refs = parse<Record<string, string>>(directory['refs.json']);
  const files: Record<string, Blob> = { 'study.json': asBlob(study) };
  const blobs = new Map<string, Blob>();
  for (const [file, hash] of Object.entries(refs)) {
    const block = blocks.get(hash);
    if (!block)
      throw new Error('Missing saved result block. Reopen the original case.');
    if (!blobs.has(hash)) blobs.set(hash, asBlob(block));
    files[file] = blobs.get(hash)!;
  }
  files[manifestName] = asBlob(bytes(manifest));
  return { blob: scan.blob, library: { versionId: id, files, edits } };
}

/** Only a short IDB transaction touches persistent state. No partial version
 * or orphan scan becomes visible on quota failure or concurrent saves. */
async function commit(
  scan: LibraryScan,
  study: Uint8Array,
  manifest: AnalysisManifest,
  getFile: (name: string, size: number) => Promise<Uint8Array>,
  edits: CaseEdits,
  verify: boolean,
) {
  const refs: Record<string, string> = {};
  const blocks = new Map<string, Uint8Array>();
  const add = async (file: string, data: Uint8Array) => {
    const hash = await sha256(data);
    refs[file] = hash;
    if (!blocks.has(hash)) blocks.set(hash, data);
  };

  for (const layer of manifest.layers) {
    for (const chunk of layer.chunks) {
      const data = await getFile(chunk.file, chunk.bytes);
      if (
        verify &&
        (await sha256(await decodeChunk(data, chunk.shape, 'uint16'))) !==
          chunk.sha256
      )
        throw new Error('Invalid model result checksum.');
      await add(chunk.file, data);
    }
  }
  for (const surface of manifest.surfaces) {
    const data = await getFile(surface.file, surface.bytes);
    if ((await sha256(data)) !== surface.sha256)
      throw new Error('Invalid surface checksum.');
    await add(surface.file, data);
  }
  // Store the layer directory once. Edits and view changes reference its
  // hash instead of duplicating thousands of per-chunk paths and checksums.
  const directory = pack({
    [manifestName]: bytes({ ...manifest, studySha256: '' }),
    'refs.json': bytes(refs),
  });
  const root = await sha256(directory);
  blocks.set(root, directory);
  return writeVersion(scan, study, edits, root, blocks);
}

const compacting = new Set<string>();

/**
 * Replace a scan stored before package version 3 with the same scan in the
 * smaller format. The new copy is checked against the scan's hash before the
 * old one goes, and saved versions keep pointing to the same scan.
 */
export async function compactStoredScan(key: string): Promise<boolean> {
  if (compacting.has(key)) return false;
  compacting.add(key);
  try {
    const stored = await db.savedScans.get(key);
    if (stored?.manifest.version !== 2) return false;
    const scan = await buildScanInWorker({ source: { blob: stored.blob } });
if (scan.key !== key || scan.blob.size >= stored.blob.size) return false;
    return await db.transaction(
      'rw',
      db.savedScans,
      db.caseVersions,
      async () => {
        // It may have been deleted in the meantime.
        if (!(await db.savedScans.get(key))) return false;
        await db.savedScans.put(scan);
        await db.caseVersions
          .where('scanKey')
          .equals(key)
          .modify({ scanBytes: scan.blob.size });
        return true;
      },
    );
  } finally {
    compacting.delete(key);
  }
}

async function writeVersion(
  scan: LibraryScan,
  study: Uint8Array,
  edits: CaseEdits,
  root: string,
  blocks: Map<string, Uint8Array>,
) {
  const id = crypto.randomUUID();
  const reader = await openChunkedReader(
    await descriptor(scan, id, study, edits, root, blocks),
  );
  const metadata = await readCaseMetadata(reader);
  if (!metadata) throw new Error('Invalid saved analysis.');
  const { state, manifest } = metadata;
  const index = pack({
    'root.json': bytes(root),
    'study.json': study,
    'edits.json': bytes(edits),
  });
  const digest = await sha256(index);
  const resultBytes = [...blocks.values()].reduce((n, v) => n + v.length, 0);
  const key = scan.key;
  const saved = await db.transaction(
    'rw',
    db.savedScans,
    db.caseVersions,
    db.resultBlocks,
    async () => {
      const previous = await db.caseVersions
        .where('[scanKey+createdAt]')
        .between([key, 0], [key, Infinity])
        .last();
      if (previous?.digest === digest)
        return {
          version: previous,
          writtenBlocks: 0,
          addedBytes: 0,
          scanAdded: false,
        };
      const existing = await db.savedScans.get(key);
      if (!existing) await db.savedScans.add(scan);
      const hashes = new Set(
        (await db.resultBlocks.where('scanKey').equals(key).primaryKeys()).map(
          (k) => k[1],
        ),
      );
      const newBlocks = Array.from(blocks, ([hash, data]) => ({
        scanKey: key,
        hash,
        data,
      })).filter((block) => !hashes.has(block.hash));
      await db.resultBlocks.bulkAdd(newBlocks);
      const addedBytes = newBlocks.reduce(
        (n, v) => n + v.data.length,
        index.length,
      );
      const version: SavedVersion = {
        id,
        scanKey: key,
        name: state.study?.name || scan.manifest.name,
        createdAt: Math.max(Date.now(), (previous?.createdAt ?? 0) + 1),
        modelNames: state.analysisModels?.map((m) => m.name) ?? [],
        labelmapIds: manifest.layers
          .filter((l) => l.role !== 'mask' && l.role !== 'prediction')
          .map((l) => l.id),
        predictionCount: manifest.layers.filter((l) => l.role === 'prediction')
          .length,
        surfaceCount: manifest.surfaces.length,
        hasStreamEdits: hasEdits(edits),
        toothCount:
          (state.toothInstances?.length ?? 0) + (edits.addedTeeth?.length ?? 0),
        reviewed:
          state.toothInstances?.filter((t) => t.review !== 'unreviewed')
            .length ?? 0,
        scanBytes: (existing ?? scan).blob.size,
        resultBytes,
        addedBytes,
        index,
        digest,
      };
      await db.caseVersions.add(version);
      return {
        version,
        writtenBlocks: newBlocks.length,
        addedBytes,
        scanAdded: !existing,
      };
    },
  );
  void compactStoredScan(key).catch(() => {
    // The save itself is done; the larger copy stays and still opens.
  });
  return saved;
}

export async function saveEditorVersion(
  volume: LoadedVolume,
  workspace: CaseWorkspace,
) {
  const key = await editorKey(volume);
  const native = volume.native;
  const scan =
    (await db.savedScans.get(key)) ??
    (await buildScanInWorker({
      volume: {
        meta: volume.meta,
        voxels: native ? new Int16Array(0) : volume.voxels,
        native,
      },
      name: volume.meta.scanId,
    }));
  if (scan.key !== key) throw new Error('Scan changed while saving.');
  const { manifest, files } = await buildCaseFiles(
    volume,
    scan.manifest,
    workspace,
  );
  function data(name: string) {
    const value: Zippable[string] = files[name];
    if (!Array.isArray(value) || !(value[0] instanceof Uint8Array))
      throw new Error('Missing analysis data.');
    return value[0];
  }
  return commit(
    scan,
    data('study.json'),
    manifest,
    async (name) => data(name),
    {},
    false,
  );
}

export function initialStreamState(session: ChunkedSession) {
  if (session.caseMetadata) return session.caseMetadata.state;
  const { volume: v, name } = session.manifest;
  const now = Date.now();
  const state = createEmptyStudyState({
    id: crypto.randomUUID(),
    source: 'local-files',
    name,
    fileCount: 1,
    totalBytes: v.dimensions.reduce((n, x) => n * x, 2),
    status: 'indexed',
    createdAt: now,
    updatedAt: now,
  });
  const image = createStudyImageLayer(state.study!.id, {
    name,
    source: 'local-files',
    dimensions: v.dimensions,
    spacing: v.spacing,
  });
  state.images = [image];
  state.activeImageId = image.id;
  return state;
}

export async function saveStreamVersion(
  session: ChunkedSession,
  state: StudyState,
  edits: CaseEdits,
) {
  const v = session.manifest.volume;
  const key = await scanKey(v.sha256, v);
  // Streamed corrections never mutate model voxels. Reuse the verified
  // compressed results even if the original file is no longer accessible.
  const baseId =
    streamResults.get(session) ??
    ('blob' in session.source ? session.source.library?.versionId : undefined);
  if (baseId && (await db.caseVersions.get(baseId))) {
    const { scan, root, blocks } = await readVersion(baseId);
    if (scan.key !== key)
      throw new Error('This version belongs to another scan.');
    return writeVersion(scan, bytes(state), edits, root, blocks);
  }
  const reader = await openChunkedReader(session.source, 0);
  if (
    (await scanKey(reader.manifest.volume.sha256, reader.manifest.volume)) !==
    key
  )
    throw new Error('Scan changed while saving.');
  const scan =
    (await db.savedScans.get(key)) ??
    (await buildScanInWorker({ source: session.source }));
  if (scan.key !== key) throw new Error('Invalid scan fingerprint.');
  const manifest: AnalysisManifest = session.caseMetadata
    ? structuredClone(session.caseMetadata.manifest)
    : {
        format: 'cbcter-analysis',
        version: 1,
        scanSha256: v.sha256,
        geometrySha256: await geometryHash(v),
        studyFile: 'study.json',
        studySha256: '',
        layers: [],
        surfaces: [],
        sourceGrid: {
          dimensions: v.dimensions,
          spacing: v.spacing,
          toNative: identityAffine,
        },
      };
  const result = await commit(
    scan,
    bytes(state),
    manifest,
    (name, n) => reader.fileBytes(name, n),
    edits,
    true,
  );
  streamResults.set(session, result.version.id);
  return result;
}

async function readVersion(id: string) {
  const version = await db.caseVersions.get(id);
  if (!version) throw new Error('Saved version is no longer available.');
  if ((await sha256(version.index)) !== version.digest)
    throw new Error('Saved version checksum mismatch.');
  const { root, study, edits } = unpackIndex(version);
  const key = version.scanKey;
  const scan = await db.savedScans.get(key);
  if (!scan) throw new Error('Saved scan unavailable.');
  const directory = await db.resultBlocks.get([key, root]);
  if (!directory || (await sha256(directory.data)) !== root)
    throw new Error('Missing or damaged result directory.');
  const refs = parse<Record<string, string>>(
    unzipSync(directory.data)['refs.json'],
  );
  const hashes = [...new Set(Object.values(refs))];
  const rows = await db.resultBlocks.bulkGet(hashes.map((hash) => [key, hash]));
  const blocks = new Map<string, Uint8Array>([[root, directory.data]]);
  for (const [i, row] of rows.entries()) {
    if (!row || (await sha256(row.data)) !== hashes[i])
      throw new Error('Missing or damaged saved result block.');
    blocks.set(hashes[i], row.data);
  }
  return { scan, root, study, edits, blocks };
}

export async function savedSource(
  id: string,
): Promise<PackageSourceDescriptor> {
  const { scan, root, study, edits, blocks } = await readVersion(id);
  return descriptor(scan, id, study, edits, root, blocks);
}

/**
 * One version as a package file: the scan with this version's results and
 * corrections, readable by any copy of the viewer.
 */
export async function versionPackage(id: string): Promise<File> {
  const { scan, root, study, edits, blocks } = await readVersion(id);
  const { library } = await descriptor(scan, id, study, edits, root, blocks);
  const parts: BlobPart[] = [];
  let failed: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error) failed = error;
    else parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  const add = (name: string, data: Uint8Array) => {
    // Chunks must stay stored: they are read by byte range.
    const entry = /\.(zst|bin|png)$/.test(name)
      ? new ZipPassThrough(name)
      : new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    entry.push(data, true);
  };
  const source = blobSource(scan.blob);
  for (const entry of await readZipIndex(source))
    if (entry.name !== 'cbct-scan.json')
      add(entry.name, await readZipEntry(source, entry));
  for (const [name, blob] of Object.entries(library.files))
    add(name, new Uint8Array(await blob.arrayBuffer()));
  const withEdits = hasEdits(edits);
  const editsData = bytes(edits);
  if (withEdits) add('analysis/edits.json', editsData);
  add(
    'cbct-scan.json',
    bytes({
      ...scan.manifest,
      extensions: {
        analysis: {
          version: 1,
          manifest: manifestName,
          ...(withEdits
            ? { edits: 'analysis/edits.json', editsBytes: editsData.length }
            : {}),
        },
      },
    }),
  );
  zip.end();
  if (failed) throw failed;
  return new File(parts, scanPackageFileName(scan.manifest.name), {
    type: 'application/zip',
  });
}

export async function latestForVolume(volume: LoadedVolume) {
  const key = await editorKey(volume);
  return db.caseVersions
    .where('[scanKey+createdAt]')
    .between([key, 0], [key, Infinity])
    .last();
}

export async function openVersionWorkspace(id: string, volume: LoadedVolume) {
  const source = await savedSource(id);
  const reader = await openChunkedReader(source, 0);
  const metadata = await readCaseMetadata(reader);
  const v = reader.manifest.volume;
  if (!metadata || (await scanKey(v.sha256, v)) !== (await editorKey(volume)))
    throw new Error('Wrong scan for this version.');
  const binding = await bindVolume(volume);
  if (
    binding.displayToNative.some((n, i) => n !== identityAffine[i]) ||
    binding.displayDimensions.some((n, i) => n !== v.dimensions[i])
  )
    throw new Error('Open this version on its native grid.');
  const workspace = await readCaseWorkspace(reader, metadata);
  return { ...workspace, binding };
}

export async function deleteLibraryScan(key: string) {
  await db.transaction(
    'rw',
    db.savedScans,
    db.caseVersions,
    db.resultBlocks,
    async () => {
      await db.caseVersions.where('scanKey').equals(key).delete();
      await db.resultBlocks.where('scanKey').equals(key).delete();
      await db.savedScans.delete(key);
    },
  );
}
