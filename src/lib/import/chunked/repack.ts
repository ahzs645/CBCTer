import { sha256 as incrementalHash } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { emptyAnalysis } from '../../case/binding';
import { hasEdits, type CaseEdits } from '../../case/caseEdits';
import type { AnalysisManifest } from '../../case/types';
import { displaySample } from '../../volume/native';
import { baseShape, encodeScanBlock, sha256 } from './codec';
import { everySecond } from './interp';
import {
  chunkFile,
  parseChunkedManifest,
  previewFile,
  type ChunkedManifest,
} from './manifest';
import { inOrder } from './encodePool';
import { joinBytes, type RepackProgress } from './package';
import { openChunkedReader, type PackageSourceDescriptor } from './reader';
import { roundingStep, roundWords } from './rounding';

export interface RepackOptions extends RepackProgress {
  /** Round the values to fit the scan's noise (see rounding.ts). */
  round?: boolean;
  /** Keep tooth outlines, notes and corrections; or store these instead. */
  analysis?: boolean | { study: Uint8Array; edits: CaseEdits };
  name?: string;
}

/** Hashes blocks in the scan's own x-fastest order, one slab at a time. */
function volumeHash([width, height, depth]: number[]) {
  const hasher = incrementalHash.create();
  const slab = new Uint16Array(width * height * Math.min(depth, 64));
  let slabStart = 0;
  return {
    add(
      words: Int16Array | Uint16Array,
      [x, y, z]: number[],
      [w, h, d]: number[],
    ) {
      if (z !== slabStart) {
        hasher.update(new Uint8Array(slab.buffer));
        slabStart = z;
      }
      for (let k = 0; k < d; k++)
        for (let j = 0; j < h; j++) {
          const offset = (k * h + j) * w;
          slab.set(
            words.subarray(offset, offset + w),
            (k * height + y + j) * width + x,
          );
        }
    },
    digest() {
      hasher.update(
        new Uint8Array(
          slab.buffer,
          0,
          (depth - slabStart) * width * height * 2,
        ),
      );
      return bytesToHex(hasher.digest());
    },
  };
}

/**
 * Write a streamable scan again, block by block: as version 3, without its
 * analysis unless asked, and optionally rounded. The scan is never in memory
 * as a whole, and it is checked against its own hash on the way.
 */
export async function repackScan(
  source: PackageSourceDescriptor,
  options: RepackOptions = {},
): Promise<{ blob: Blob; manifest: ChunkedManifest }> {
  const reader = await openChunkedReader(source, 0);
  const manifest = structuredClone(reader.manifest);
  const v = manifest.volume;
  const step = options.round && !v.rounding ? await roundingStep(reader) : null;
  if (step) v.rounding = { step };
  const encode = manifest.version === 2 || step !== null;
  const frames: Uint8Array[] = [];
  // Checks the preview against its hash before anything is stored.
  await reader.preview();
  const parts: BlobPart[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  function add(name: string, data: Uint8Array, deflate = false) {
    const entry = deflate
      ? new ZipDeflate(name, { level: 6 })
      : new ZipPassThrough(name);
    zip.add(entry);
    entry.push(data, true);
  }
  const original = volumeHash(v.dimensions);
  const changed = step ? volumeHash(v.dimensions) : null;
  const [pw, ph, pd] = manifest.preview.dimensions;
  const preview = step ? new Int16Array(pw * ph * pd) : null;
  const encodeBlock = options.encode ?? encodeScanBlock;
  const blocks = inOrder<
    Awaited<ReturnType<typeof encodeScanBlock>> & { hash?: string }
  >(8, ({ detail, base, hash }) => {
    const index = frames.length;
    const file = chunkFile(3, index);
    v.chunks[index] = {
      ...v.chunks[index],
      file,
      bytes: detail.length,
      ...(hash ? { sha256: hash } : {}),
    };
    frames.push(base);
    add(file, detail);
  });
  for (const [index, c] of reader.manifest.volume.chunks.entries()) {
    let words = await reader.chunk(c);
    original.add(words, c.start, c.shape);
    if (step) {
      words = roundWords(words, v, step);
      changed!.add(words, c.start, c.shape);
      const [x, y, z] = c.start.map((n) => n / 2);
      const [w, h, d] = baseShape(c.shape);
      const coarse = everySecond(words, c.shape);
      for (let k = 0, from = 0; k < d; k++)
        for (let j = 0; j < h; j++) {
          let to = ((z + k) * ph + y + j) * pw + x;
          for (let i = 0; i < w; i++)
            preview![to++] = displaySample(coarse[from++], v);
        }
    }
    if (encode) {
      await blocks.add(
        Promise.all([
          encodeBlock(words, c.shape, v),
          step ? sha256(words) : undefined,
        ]).then(([block, hash]) => ({ ...block, hash })),
      );
    } else add(c.file, await reader.fileBytes(c.file, c.bytes));
    options.onProgress?.((index + 1) / v.chunks.length);
  }
  await blocks.finish();
  if (original.digest() !== v.sha256)
    throw new Error('Scan checksum mismatch.');
  if (encode) {
    manifest.version = 3;
    v.filter = v.rounding ? 'interp-2x-rounded' : 'interp-2x';
    if (changed) v.sha256 = changed.digest();
    manifest.preview = {
      ...manifest.preview,
      file: previewFile(3),
      encoding: 'interp-2x',
      frames: frames.map((frame) => frame.length),
      ...(preview ? { sha256: await sha256(preview) } : {}),
    };
    add(manifest.preview.file, joinBytes(frames));
  } else {
    const { file, frames: sizes } = manifest.preview;
    const total = sizes!.reduce((a, b) => a + b, 0);
    add(file, await reader.fileBytes(file, total));
  }
  const analysis = options.analysis ? manifest.extensions?.analysis : undefined;
  const given =
    typeof options.analysis === 'object' ? options.analysis : undefined;
  delete manifest.extensions;
  if (analysis || given) {
    const file = 'analysis/manifest.json';
    const inner: AnalysisManifest = analysis
      ? JSON.parse(
          new TextDecoder().decode(await reader.fileBytes(analysis.manifest)),
        )
      : await emptyAnalysis(v);
    // The outlines were drawn on the exact scan; its rounded copy has the same
    // grid, so they fit it voxel for voxel.
    inner.scanSha256 = v.sha256;
    for (const layer of inner.layers)
      for (const c of layer.chunks)
        add(c.file, await reader.fileBytes(c.file, c.bytes));
    for (const s of inner.surfaces)
      add(s.file, await reader.fileBytes(s.file, s.bytes), true);
    const study = given?.study ?? (await reader.fileBytes(inner.studyFile));
    inner.studySha256 = await sha256(study);
    add(inner.studyFile, study, true);
    manifest.extensions = { analysis: { version: 1, manifest: file } };
    // Saved versions keep corrections beside the package files.
    const edits =
      given?.edits ?? ('blob' in source ? source.library?.edits : undefined);
    const data = edits
      ? hasEdits(edits) && new TextEncoder().encode(JSON.stringify(edits))
      : analysis?.edits &&
        (await reader.fileBytes(analysis.edits, analysis.editsBytes));
    if (data) {
      add('analysis/edits.json', data, true);
      Object.assign(manifest.extensions.analysis!, {
        edits: 'analysis/edits.json',
        editsBytes: data.length,
      });
    }
    add(file, new TextEncoder().encode(JSON.stringify(inner)), true);
  }
  if (options.name) manifest.name = options.name;
  const text = JSON.stringify(manifest);
  parseChunkedManifest(text);
  add('cbct-scan.json', new TextEncoder().encode(text), true);
  zip.end();
  return { manifest, blob: new Blob(parts, { type: 'application/zip' }) };
}
