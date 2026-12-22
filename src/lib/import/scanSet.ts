import { Zip, ZipPassThrough } from 'fflate';
import type { ScanFolderEntry, Vec3 } from '../../types';
import { httpSource } from './byteSource';
import { scanPackageFileName } from './scanPackage';
import { readZipEntry, readZipIndex, zipEntryRange } from './zipIndex';

/**
 * Several scans in one `.cbct.zip`. The outer ZIP only stores the scans: each
 * is a complete scan package that opens on its own when the file is unzipped,
 * and that can be read in place, by byte range, when it is not.
 */
export const SCAN_SET_MANIFEST = 'cbct-scans.json';
const MAX_SCANS = 16;

export interface ScanSetItem {
  name: string;
  dimensions?: Vec3;
  spacing?: Vec3;
  /** Set when the values were rounded (see chunked/rounding.ts). */
  roundedStep?: number;
}
interface ScanSetManifest {
  format: 'cbcter-scan-set';
  version: 1;
  scans: Array<ScanSetItem & { file: string }>;
}

/** Fits a classic ZIP; larger archives would need ZIP64. */
const MAX_BYTES = 0xf0000000;

export async function buildScanSet(
  scans: Array<ScanSetItem & { blob: Blob }>,
): Promise<Blob> {
  if (!scans.length || scans.length > MAX_SCANS)
    throw new Error(`A file can hold 1 to ${MAX_SCANS} scans.`);
  if (scans.reduce((sum, s) => sum + s.blob.size, 0) > MAX_BYTES)
    throw new Error('These scans are too large for one file (4 GB).');
  const parts: BlobPart[] = [];
  let failed: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error) failed = error;
    else parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  const manifest: ScanSetManifest = {
    format: 'cbcter-scan-set',
    version: 1,
    scans: [],
  };
  for (const [i, { blob, ...item }] of scans.entries()) {
    const file = `scans/${i + 1}-${scanPackageFileName(item.name)}`;
    manifest.scans.push({ file, ...item });
    const entry = new ZipPassThrough(file);
    zip.add(entry);
    const size = 8 * 1024 * 1024;
    for (let at = 0; at < blob.size; at += size)
      entry.push(
        new Uint8Array(await blob.slice(at, at + size).arrayBuffer()),
        at + size >= blob.size,
      );
  }
  const text = new ZipPassThrough(SCAN_SET_MANIFEST);
  zip.add(text);
  text.push(new TextEncoder().encode(JSON.stringify(manifest)), true);
  zip.end();
  if (failed) throw failed;
  return new Blob(parts, { type: 'application/zip' });
}

/**
 * The scans in a file, as entries the importer opens one at a time. Null when
 * the file is not a scan set. Nothing is copied: each entry is a window onto
 * the file, or onto the link it is read from.
 */
export async function readScanSet(
  file: Pick<ScanFolderEntry, 'file' | 'remoteUrl'>,
): Promise<ScanFolderEntry[] | null> {
  const source = file.remoteUrl ? await httpSource(file.remoteUrl) : file.file;
  const index = await readZipIndex(source);
  const item = index.find((entry) => entry.name === SCAN_SET_MANIFEST);
  if (!item) return null;
  if (item.size > 256 * 1024) throw new Error('Invalid scan list.');
  const manifest = JSON.parse(
    new TextDecoder().decode(await readZipEntry(source, item)),
  ) as ScanSetManifest;
  if (
    manifest?.format !== 'cbcter-scan-set' ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.scans) ||
    !manifest.scans.length ||
    manifest.scans.length > MAX_SCANS
  )
    throw new Error('Unsupported scan list.');
  const scans: ScanFolderEntry[] = [];
  for (const scan of manifest.scans) {
    const entry = index.find((e) => e.name === scan.file);
    if (!entry || entry.method !== 0 || typeof scan.name !== 'string')
      throw new Error('This file is missing one of its scans.');
    const [start, end] = await zipEntryRange(source, entry);
    const name = scanPackageFileName(scan.name.slice(0, 200));
    scans.push({
      name,
      relativePath: `${scans.length + 1}-${name}`,
      archiveKind: 'cbct-package',
      ...(file.remoteUrl
        ? {
            file: new File([], name),
            remoteUrl: file.remoteUrl,
            remotePart: [start, end] as [number, number],
          }
        : { file: new File([file.file.slice(start, end)], name) }),
    });
  }
  for (const scan of scans) scan.group = scans;
  return scans;
}
