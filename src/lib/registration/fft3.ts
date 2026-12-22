/** In-place 3-D complex FFT on power-of-two grids (x fastest). */

export interface ComplexGrid {
  re: Float32Array;
  im: Float32Array;
}

export const powerOfTwo = (n: number) =>
  2 ** Math.ceil(Math.log2(Math.max(1, n)));

function line(
  re: Float64Array,
  im: Float64Array,
  cos: Float64Array,
  sin: Float64Array,
) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size)
      for (let k = 0; k < half; k += 1) {
        const a = start + k;
        const b = a + half;
        const c = cos[k * step];
        const s = sin[k * step];
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
}

/** The inverse is scaled, so forward then inverse gives the input back. */
export function fft3(
  { re, im }: ComplexGrid,
  dims: readonly number[],
  inverse = false,
): void {
  const strides = [1, dims[0], dims[0] * dims[1]];
  const total = re.length;
  for (let axis = 0; axis < 3; axis += 1) {
    const n = dims[axis];
    if (n === 1) continue;
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k += 1) {
      cos[k] = Math.cos((2 * Math.PI * k) / n);
      sin[k] = (inverse ? 1 : -1) * Math.sin((2 * Math.PI * k) / n);
    }
    const lineRe = new Float64Array(n);
    const lineIm = new Float64Array(n);
    const stride = strides[axis];
    const scale = inverse ? 1 / n : 1;
    for (let block = 0; block < total; block += stride * n)
      for (let offset = 0; offset < stride; offset += 1) {
        const first = block + offset;
        for (let i = 0, at = first; i < n; i += 1, at += stride) {
          lineRe[i] = re[at];
          lineIm[i] = im[at];
        }
        line(lineRe, lineIm, cos, sin);
        for (let i = 0, at = first; i < n; i += 1, at += stride) {
          re[at] = lineRe[i] * scale;
          im[at] = lineIm[i] * scale;
        }
      }
  }
}
