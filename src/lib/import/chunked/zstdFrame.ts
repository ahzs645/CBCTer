/** The size a Zstd frame says it unpacks to; throws when it does not say. */
export function zstdContentSize(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 6 || v.getUint32(0, true) !== 0xfd2fb528)
    throw new Error('Invalid Zstd frame.');
  const descriptor = bytes[4],
    flag = descriptor >>> 6,
    single = (descriptor & 32) !== 0;
  if (descriptor & 8) throw new Error('Invalid Zstd frame descriptor.');
  const length =
    flag === 0 ? (single ? 1 : 0) : flag === 1 ? 2 : flag === 2 ? 4 : 8;
  const offset = 5 + (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3];
  if (!length || offset + length > bytes.length)
    throw new Error('Zstd frame must declare its bounded content size.');
  const size =
    length === 1
      ? bytes[offset]
      : length === 2
        ? v.getUint16(offset, true) + 256
        : length === 4
          ? v.getUint32(offset, true)
          : Number(v.getBigUint64(offset, true));
  if (!Number.isSafeInteger(size)) throw new Error('Invalid Zstd frame size.');
  return size;
}
