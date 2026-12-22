"""Read the scan blocks of CBCTer packages (docs/scan-package.md).

Version 2 blocks are X differences; version 3 blocks ("interp-2x") are
predicted from the half-size preview. The browser code in
src/lib/import/chunked/interp.ts is the reference; both restore the same words.
Blocks of rounded copies ("interp-2x-rounded") hold step numbers.
"""
import struct

import numpy as np
import zstandard as zstd

ORDER = [(1, 1, 1), (0, 1, 1), (1, 0, 1), (1, 1, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)]
REACH = range(-3, 4)


def _pairs():
    known, result = {(0, 0, 0)}, []
    for at in ORDER:
        near = [(z*z + y*y + x*x, (z, y, x)) for z in REACH for y in REACH for x in REACH
                if (z, y, x) > (0, 0, 0) and tuple((a + o) % 2 for a, o in zip(at, (z, y, x))) in known]
        result.append([offset for _, offset in sorted(near)[:7]])
        known.add(at)
    return result


PAIRS = _pairs()


def _mirror(size):
    def one(i):
        if size == 1:
            return 0
        while not 0 <= i < size:
            i = -i if i < 0 else 2*(size - 1) - i
        return i
    return np.array([one(i) for i in range(-3, size + 3)])


def _low_bits(data, start_bit, count, k):
    """`count` values of `k` bits, least significant bit first."""
    if not k:
        return np.zeros(count, np.int64)
    at = start_bit + k*np.arange(count, dtype=np.int64)
    byte = at >> 3
    word = data[byte].astype(np.int64) | (data[byte+1].astype(np.int64) << 8) | (data[byte+2].astype(np.int64) << 16)
    return (word >> (at & 7)) & ((1 << k) - 1)


def decode_interp(data, shape, dtype, padding_value, levels, coarse=None):
    """One block as a (z, y, x) array; `coarse` is every second voxel, if stored elsewhere."""
    shape = tuple(shape[::-1])
    packed, = struct.unpack_from('<I', data)
    head = zstd.ZstdDecompressor().decompress(data[4:4+packed], max_output_size=7*int(np.prod(shape)) + 4096)
    low = np.frombuffer(data[4+packed:] + b'\0\0\0', np.uint8)
    flags, fill = struct.unpack_from('<Bi', head)
    at, count = 5, int(np.prod(shape))
    mask = None
    if flags & 1:
        size = (count + 7)//8
        mask = np.unpackbits(np.frombuffer(head, np.uint8, size, at), bitorder='little')[:count].reshape(shape).astype(bool)
        at += size
    step = 2**levels
    root_mask = None if mask is None else mask[::step, ::step, ::step]
    root_shape = tuple(-(-n//step) for n in shape)
    if coarse is None:
        roots = int(np.prod(root_shape))
        grid = np.frombuffer(head, '<i4', roots, at).reshape(root_shape).astype(np.int64)
        at += 4*roots
    else:
        grid = coarse.astype(np.int64)
        if grid.shape != root_shape:
            raise ValueError('Damaged scan block')
        if root_mask is not None:
            grid = np.where(root_mask, fill, grid)
    sizes = [tuple(-(-n//2**level) for n in shape) for level in range(levels - 1, -1, -1)]
    passes = [(size, i) for size in sizes for i, start in enumerate(ORDER) if all(a < n for a, n in zip(start, size))]
    settings = [struct.unpack_from('<B7h', head, at + 15*i) for i in range(len(passes))]
    at += 15*len(passes)
    stored = count - grid.size if mask is None else int((~mask).sum() - (~root_mask).sum())
    symbols = np.frombuffer(head, np.uint8, stored, at)
    escapes = np.frombuffer(head, '<i4', offset=at + stored)
    used = bits = escaped = 0
    index = 0
    for level, size in enumerate(sizes):
        core = np.full(size, fill, np.int64)
        core[::2, ::2, ::2] = grid
        every = 2**(levels - 1 - level)
        inside = None if mask is None else ~mask[::every, ::every, ::every]
        edge = np.ix_(*[_mirror(n) for n in size])
        while index < len(passes) and passes[index][0] == size:
            i = passes[index][1]
            k, *weights = settings[index]
            index += 1
            around = core[edge]
            where = tuple(slice(a, None, 2) for a in ORDER[i])
            target = core[where]
            total = np.full(target.shape, 2048, np.int64)
            for weight, offset in zip(weights, PAIRS[i]):
                for sign in (1, -1):
                    total += weight*around[tuple(slice(3 + a + sign*o, 3 + n + sign*o, 2)
                                                 for a, o, n in zip(ORDER[i], offset, size))]
            guess = np.clip(total >> 12, -32768, 65535)
            keep = np.ones(target.shape, bool) if inside is None else inside[where]
            n = int(keep.sum())
            top = symbols[used:used+n].astype(np.int64)
            used += n
            escape = top == 255
            value = np.empty(n, np.int64)
            plain = int((~escape).sum())
            value[~escape] = (top[~escape] << k) | _low_bits(low, bits, plain, k)
            bits += plain*k
            value[escape] = escapes[escaped:escaped + n - plain]
            escaped += n - plain
            target[keep] = guess[keep] + ((value >> 1) ^ -(value & 1))
        grid = core
    if escaped != len(escapes) or (bits + 7)//8 != len(data) - 4 - packed:
        raise ValueError('Damaged scan block')
    words = grid.astype(np.uint16).view('<i2' if dtype == 'int16' else '<u2')
    if mask is not None:
        words[mask] = padding_value
    return np.ascontiguousarray(words)


def decode_x_delta(data, shape, dtype):
    count = int(np.prod(shape))
    if zstd.frame_content_size(data) != count*2:
        raise ValueError('Invalid chunk length')
    shuffled = np.frombuffer(zstd.ZstdDecompressor().decompress(data, max_output_size=count*2), np.uint8)
    delta = shuffled[:count].astype(np.uint16) | (shuffled[count:].astype(np.uint16) << 8)
    words = np.cumsum(delta.reshape(-1, shape[0]), axis=1, dtype=np.uint32).astype('<u2').reshape(shape[::-1])
    return words.view('<i2' if dtype == 'int16' else '<u2')


def block_reader(archive, manifest):
    """A function (index, chunk) -> words for an open package ZIP."""
    v, preview = manifest['volume'], manifest['preview']
    kind = (manifest.get('format'), manifest.get('version'), v.get('codec'), v.get('filter'), v.get('byteOrder'), v.get('layout'))
    if kind == ('cbcter-scan', 2, 'zstd', 'x-delta-byte-shuffle', 'little-endian', 'x-fastest'):
        return lambda index, chunk: decode_x_delta(archive.read(chunk['file']), chunk['shape'], v['dtype'])
    rounding = v.get('rounding')
    if kind != ('cbcter-scan', 3, 'zstd', 'interp-2x-rounded' if rounding else 'interp-2x', 'little-endian', 'x-fastest'):
        raise ValueError('Export a Scan only package in the compact format from CBCTer.')
    packed = archive.read(preview['file'])
    starts = np.cumsum([0] + preview['frames'])
    if len(starts) != len(v['chunks']) + 1 or starts[-1] != len(packed):
        raise ValueError('Invalid preview')

    padding = v['paddingValue']
    if rounding and padding is not None:
        padding = -32768 if v['dtype'] == 'int16' else 65535

    def read(index, chunk):
        base = decode_interp(packed[starts[index]:starts[index+1]], [-(-n//2) for n in chunk['shape']],
                             v['dtype'], padding, 2)
        words = decode_interp(archive.read(chunk['file']), chunk['shape'], v['dtype'], padding, 1, base)
        if not rounding:
            return words
        step = rounding['step']
        value = words.astype(np.int64)*step + step//2
        if padding is not None:
            value[words == padding] = v['paddingValue']
        return value.astype(words.dtype)
    return read
