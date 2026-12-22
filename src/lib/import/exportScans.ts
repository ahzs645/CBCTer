import type { LoadedVolume, Vec3 } from '../../types';
import { buildChunkedPackage } from './chunked/package';
import type { PackageSourceDescriptor } from './chunked/reader';
import { createEncodePool } from './chunked/encodePool';
import { repackScan, type RepackOptions } from './chunked/repack';
import type { ScanPackageOptions } from './scanPackage';
import { buildScanSet } from './scanSet';

/** One scan to write: read from a package, or built from an open volume. */
export type ScanToExport =
  | {
      name: string;
      source: PackageSourceDescriptor;
      analysis: RepackOptions['analysis'];
    }
  | {
      name: string;
      volume: Pick<LoadedVolume, 'voxels' | 'meta' | 'native'>;
      options: Omit<ScanPackageOptions, 'name'>;
    };

export interface ExportScansRequest {
  scans: ScanToExport[];
  /** Round the values for a smaller copy (see chunked/rounding.ts). */
  round: boolean;
}

export interface ExportedScans {
  blob: Blob;
  scans: Array<{ name: string; bytes: number; roundedStep?: number }>;
}

/** One scan becomes a plain package; several share one file. */
export async function packScans(
  { scans, round }: ExportScansRequest,
  onProgress?: (done: number) => void,
): Promise<ExportedScans> {
  const pool = createEncodePool();
  const packed: Array<{
    name: string;
    blob: Blob;
    dimensions: Vec3;
    spacing: Vec3;
    roundedStep?: number;
  }> = [];
  const names = new Set<string>();
  for (const [at, scan] of scans.entries()) {
    const part = {
      encode: pool.encode,
      onProgress: (done: number) => onProgress?.((at + done) / scans.length),
    };
    let name = scan.name;
    for (let n = 2; names.has(name); n++) name = `${scan.name}_${n}`;
    names.add(name);
    let result;
    if ('source' in scan)
      result = await repackScan(scan.source, {
        name,
        round,
        analysis: scan.analysis,
        ...part,
      });
    else {
      result = await buildChunkedPackage(
        scan.volume,
        { ...scan.options, name },
        part,
      );
      if (round)
        result = await repackScan(
          { blob: result.blob },
          { round, analysis: true, ...part },
        );
    }
    const { volume } = result.manifest;
    packed.push({
      name,
      blob: result.blob,
      dimensions: volume.dimensions,
      spacing: volume.spacing,
      ...(volume.rounding ? { roundedStep: volume.rounding.step } : {}),
    });
  }
  pool.dispose();
  return {
    blob: packed.length === 1 ? packed[0].blob : await buildScanSet(packed),
    scans: packed.map(({ name, blob, roundedStep }) => ({
      name,
      bytes: blob.size,
      roundedStep,
    })),
  };
}

export function exportScans(
  request: ExportScansRequest,
  onProgress?: (done: number) => void,
): Promise<ExportedScans> {
  const worker = new Worker(
    new URL('../../workers/packageExport.worker.ts', import.meta.url),
    { type: 'module' },
  );
  return new Promise((resolve, reject) => {
    worker.onmessage = (event) => {
      if (event.data.progress !== undefined)
        return onProgress?.(event.data.progress);
      worker.terminate();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'Package export worker failed.'));
    };
    worker.postMessage({
      ...request,
      scans: request.scans.map((scan) =>
        'volume' in scan
          ? {
              ...scan,
              volume: {
                // The writer derives its preview from the native words; do not
                // clone the additional dense display volume into the worker.
                voxels: scan.volume.native
                  ? new Int16Array()
                  : scan.volume.voxels,
                meta: scan.volume.meta,
                native: scan.volume.native,
              },
            }
          : scan,
      ),
    } satisfies ExportScansRequest);
  });
}
