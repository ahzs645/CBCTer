import type { NativeVoxelMetadata } from '../../volume/native';
import type { ChunkedReader } from './reader';

/**
 * Rounded scans: smaller copies for sharing. A step is a power of two. Each
 * value keeps its high bits and moves to the middle of its step, so it is off
 * by at most half a step, never overflows, and never lands on the value that
 * marks "outside the scan".
 */
type Rounded = Pick<NativeVoxelMetadata, 'dtype' | 'paddingValue' | 'rounding'>;
type Words = Int16Array | Uint16Array;

export const validStep = (step: unknown, paddingValue: number | null) =>
  typeof step === 'number' &&
  step >= 2 &&
  step <= 1024 &&
  Number.isInteger(Math.log2(step)) &&
  (paddingValue === null || (paddingValue & (step - 1)) !== step / 2);

/** Rounded values never need the last one of either type. */
const sentinel = (v: Rounded) => (v.dtype === 'int16' ? -32768 : 65535);

/** How the block coder sees the scan: small whole steps instead of values. */
export const codedMeta = (v: Rounded) => ({
  dtype: v.dtype,
  paddingValue:
    v.rounding && v.paddingValue !== null ? sentinel(v) : v.paddingValue,
});

export function roundWords(words: Words, v: Rounded, step: number): Words {
  const out = words.slice();
  const keep = -step;
  for (let i = 0; i < out.length; i++)
    if (out[i] !== v.paddingValue) out[i] = (out[i] & keep) | (step / 2);
  return out;
}

/** Rounded words → step numbers. */
export function toSteps(words: Words, v: Rounded): Words {
  if (!v.rounding) return words;
  const shift = Math.log2(v.rounding.step);
  const outside = sentinel(v);
  const out = words.slice();
  for (let i = 0; i < out.length; i++)
    out[i] = words[i] === v.paddingValue ? outside : words[i] >> shift;
  return out;
}

export function fromSteps(steps: Words, v: Rounded): Words {
  if (!v.rounding) return steps;
  const { step } = v.rounding;
  const outside = v.paddingValue === null ? null : sentinel(v);
  const out = steps.slice();
  for (let i = 0; i < out.length; i++)
    out[i] =
      steps[i] === outside ? v.paddingValue! : steps[i] * step + step / 2;
  return out;
}

/** Scanner noise (standard deviation) of one block, 0 where it is empty. */
export function blockNoise(
  words: Words,
  width: number,
  paddingValue: number | null,
): number {
  const bends: number[] = [];
  for (let i = 1; i < words.length - 1; i += 7) {
    const x = i % width;
    if (x === 0 || x === width - 1) continue;
    const [a, b, c] = [words[i - 1], words[i], words[i + 1]];
    if (a === paddingValue || b === paddingValue || c === paddingValue)
      continue;
    bends.push(Math.abs(a - 2 * b + c));
  }
  if (bends.length < 64) return 0;
  bends.sort((a, b) => a - b);
  // The median of |a - 2b + c| for noise with this standard deviation.
  return bends[bends.length >> 1] / (0.6745 * Math.sqrt(6));
}

/**
 * The step for a smaller copy: at most a quarter of the noise in the quieter
 * parts of the scan, which adds about 0.1 to 0.3 % to that noise. Null when
 * the scan is too clean for rounding to stay hidden in it.
 */
export async function roundingStep(
  reader: ChunkedReader,
): Promise<number | null> {
  const v = reader.manifest.volume;
  const every = Math.max(1, Math.floor(v.chunks.length / 24));
  const noise: number[] = [];
  for (let i = 0; i < v.chunks.length; i += every) {
    const c = v.chunks[i];
    const value = blockNoise(await reader.chunk(c), c.shape[0], v.paddingValue);
    if (value > 0) noise.push(value);
  }
  if (!noise.length) return null;
  noise.sort((a, b) => a - b);
  let step = Math.min(
    1024,
    2 ** Math.floor(Math.log2(noise[noise.length >> 2] / 4)),
  );
  while (step >= 2 && !validStep(step, v.paddingValue)) step /= 2;
  return step >= 2 ? step : null;
}
