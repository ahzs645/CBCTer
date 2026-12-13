import { gunzipSync } from 'fflate';
import { sha256 } from '../import/chunked/codec';
import type { LocalProjectInput } from './localProjectStore';

export const BLOCK_BYTES = 1024 * 1024;
const kinds = ['labelmaps', 'predictions', 'masks', 'surfaces'] as const;
type Kind = (typeof kinds)[number];
export type ProjectBlock = {
  hash: string;
  codec: 'gzip' | 'raw';
  data: Uint8Array;
};
type Asset = { id: string; bytes: number; blocks: (string | null)[] };
export interface BlockIndex {
  version: 1;
  files: Record<Kind, Asset[]>;
  sizes: Record<string, number>;
}

// Most tooth layers are empty outside the jaw. Skip hashing zero-filled
// blocks, including unaligned views and the short tail of the last block.
function isEmpty(bytes: Uint8Array) {
  let i = 0;
  while (i < bytes.length && (bytes.byteOffset + i) % 4)
    if (bytes[i++]) return false;
  if (i === bytes.length) return true;
  const words = new Uint32Array(
    bytes.buffer,
    bytes.byteOffset + i,
    Math.floor((bytes.length - i) / 4),
  );
  for (let j = 0; j < words.length; j++) if (words[j]) return false;
  for (i += 4 * words.length; i < bytes.length; i++) if (bytes[i]) return false;
  return true;
}

async function pack(hash: string, bytes: Uint8Array): Promise<ProjectBlock> {
  // Never persist a subarray of a whole scan. Structured clone copies its backing buffer.
  const data = bytes.slice();
  if (typeof CompressionStream !== 'undefined' && data.length > 64) {
    const stream = new Blob([data])
      .stream()
      .pipeThrough(new CompressionStream('gzip'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    if (compressed.length < data.length)
      return { hash, codec: 'gzip', data: compressed };
  }
  return { hash, codec: 'raw', data };
}

/** Compress outside the IndexedDB transaction. Reuse even across roles, but
 * always restore independent buffers so editing never mutates a prediction. */
export async function prepareBlocks(
  input: LocalProjectInput,
  previous?: BlockIndex,
) {
  const index: BlockIndex = {
    version: 1,
    files: { labelmaps: [], predictions: [], masks: [], surfaces: [] },
    sizes: {},
  };
  const additions: ProjectBlock[] = [];
  let rawBytes = 0;
  for (const kind of kinds) {
    for (const { id, data } of input[kind] ?? []) {
      const file: Asset = { id, bytes: data.byteLength, blocks: [] };
      rawBytes += data.byteLength;
      for (let offset = 0; offset < data.length; offset += BLOCK_BYTES) {
        const part = data.subarray(offset, offset + BLOCK_BYTES);
        if (isEmpty(part)) {
          file.blocks.push(null);
          continue;
        }
        const hash = await sha256(part);
        const existing = index.sizes[hash] ?? previous?.sizes[hash];
        if (existing === undefined) {
          const block = await pack(hash, part);
          additions.push(block);
          index.sizes[hash] = block.data.byteLength;
        } else {
          index.sizes[hash] = existing;
        }
        file.blocks.push(hash);
      }
      index.files[kind].push(file);
    }
  }
  return {
    index,
    additions,
    rawBytes,
    storedBytes: Object.values(index.sizes).reduce((a, b) => a + b, 0),
  };
}

export async function unpackBlocks(index: BlockIndex, blocks: ProjectBlock[]) {
  if (index.version !== 1) throw new Error('Unsupported local save format.');
  const byHash = new Map(blocks.map((b) => [b.hash, b]));
  const files: Record<Kind, LocalProjectInput['masks']> = {
    labelmaps: [],
    predictions: [],
    masks: [],
    surfaces: [],
  };
  for (const kind of kinds) {
    for (const file of index.files[kind]) {
      if (
        !Number.isSafeInteger(file.bytes) ||
        file.bytes < 0 ||
        Math.ceil(file.bytes / BLOCK_BYTES) !== file.blocks.length
      )
        throw new Error('Invalid local layer size.');
      const data = new Uint8Array(file.bytes);
      for (const [i, hash] of file.blocks.entries()) {
        if (hash === null) continue;
        const block = byHash.get(hash);
        if (!block)
          throw new Error(
            'Missing local layer block. Restore a complete case.',
          );
        const start = i * BLOCK_BYTES;
        const expected = Math.min(BLOCK_BYTES, data.length - start);
        const bytes =
          block.codec === 'gzip'
            ? gunzipSync(block.data, { out: new Uint8Array(expected) })
            : block.data;
        if (bytes.length !== expected || (await sha256(bytes)) !== hash)
          throw new Error(
            'Local layer checksum mismatch. Restore a complete case.',
          );
        data.set(bytes, start);
      }
      files[kind].push({ id: file.id, data });
    }
  }
  return files;
}
