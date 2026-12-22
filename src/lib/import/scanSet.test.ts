import { unzipSync } from 'fflate';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { makeNativeVolume } from './chunked/fixture';
import { buildChunkedPackage } from './chunked/package';
import { openChunkedReader } from './chunked/reader';
import { buildScanSet, readScanSet } from './scanSet';

const pack = async (name: string, size: number) =>
  (
    await buildChunkedPackage(makeNativeVolume([size, 20, 12]), {
      name,
      windowLevel: { window: 3000, level: 600 },
    })
  ).blob;

describe('several scans in one file', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('holds each scan as a package of its own and reads it in place', async () => {
    const [a, b] = [await pack('first', 30), await pack('second', 40)];
    const set = await buildScanSet([
      { name: 'same name', blob: a },
      { name: 'same name', blob: b },
    ]);
    const inner = unzipSync(new Uint8Array(await set.arrayBuffer()));
    expect(Object.keys(inner)).toEqual([
      'scans/1-same_name.cbct.zip',
      'scans/2-same_name.cbct.zip',
      'cbct-scans.json',
    ]);
    expect(inner['scans/2-same_name.cbct.zip'].length).toBe(b.size);

    const scans = (await readScanSet({ file: new File([set], 'two.zip') }))!;
    expect(new Set(scans.map((scan) => scan.relativePath)).size).toBe(2);
    expect(scans[1].group).toBe(scans);
    const reader = await openChunkedReader({ blob: scans[1].file });
    expect(reader.manifest.name).toBe('second');
    expect((await reader.materialize()).length).toBe(40 * 20 * 12);
    expect(await readScanSet({ file: new File([a], 'one.zip') })).toBeNull();
  });

  it('reads one scan of a remote file by byte range', async () => {
    const set = await buildScanSet([
      { name: 'first', blob: await pack('first', 30) },
      { name: 'second', blob: await pack('second', 40) },
    ]);
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const range = (init.headers as Record<string, string>).Range;
      const [from, to] = range.slice(6).split('-').map(Number);
      return new Response(set.slice(from, to + 1), {
        status: 206,
        headers: { 'content-range': `bytes ${from}-${to}/${set.size}` },
      });
    });
    const url = 'https://example.com/two.cbct.zip';
    const scans = await readScanSet({
      file: new File([], 'two.cbct.zip'),
      remoteUrl: url,
    });
    const reader = await openChunkedReader({ url, part: scans![1].remotePart });
    expect(reader.manifest.name).toBe('second');
    expect((await reader.materialize()).length).toBe(40 * 20 * 12);
  });
});
