import type {
  BoxGeometry,
  Data3DTexture,
  DataTexture,
  IUniform,
  Material,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { PreparedVolumeFor3D } from '../../../types';
import type { TissueLevels } from '../tissueLevels';
import type {
  ThreeModule,
  ToothLabels,
  VolumeColormap,
  VolumeLook,
  VolumeRenderStyle,
} from '../types';
import { BLOCK, MODE, fragmentShader, vertexShader } from './volume-shader';

function volumeTexture(
  three: ThreeModule,
  data: Uint8Array,
  dims: readonly number[],
  smooth: boolean,
): Data3DTexture {
  const texture = new three.Data3DTexture(
    data as Uint8Array<ArrayBuffer>,
    dims[0],
    dims[1],
    dims[2],
  );
  texture.format = three.RedFormat;
  texture.type = three.UnsignedByteType;
  texture.minFilter = smooth ? three.LinearFilter : three.NearestFilter;
  texture.magFilter = smooth ? three.LinearFilter : three.NearestFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Above this the blur would hold the page up; the scan is shown as it is. */
const BLUR_LIMIT = 24e6;

/** 1-2-1 blur along each axis: scan noise would otherwise pit every surface. */
export function denoise(voxels: Uint8Array, dims: readonly number[]) {
  if (voxels.length > BLUR_LIMIT) return voxels;
  let source = voxels;
  const strides = [1, dims[0], dims[0] * dims[1]];
  for (let axis = 0; axis < 3; axis += 1) {
    const out = new Uint8Array(source.length);
    const step = strides[axis];
    const line = step * dims[axis];
    for (let block = 0; block < source.length; block += line)
      for (let i = block; i < block + line; i += 1) {
        const value = source[i];
        const before = i - step >= block ? source[i - step] : value;
        const after = i + step < block + line ? source[i + step] : value;
        out[i] = (before + 2 * value + after + 2) >> 2;
      }
    source = out;
  }
  return source;
}

/** Highest grey in and next to each block, so rays can skip empty ones. */
export function blockMaxima(voxels: Uint8Array, dims: readonly number[]) {
  const size = dims.map((n) => Math.ceil(n / BLOCK));
  const raw = new Uint8Array(size[0] * size[1] * size[2]);
  for (let z = 0, i = 0; z < dims[2]; z += 1)
    for (let y = 0; y < dims[1]; y += 1) {
      const row = ((z >> 3) * size[1] + (y >> 3)) * size[0];
      for (let x = 0; x < dims[0]; x += 1, i += 1)
        if (voxels[i] > raw[row + (x >> 3)]) raw[row + (x >> 3)] = voxels[i];
    }
  let source = raw;
  const strides = [1, size[0], size[0] * size[1]];
  for (let axis = 0; axis < 3; axis += 1) {
    const out = source.slice();
    const line = strides[axis] * size[axis];
    for (let block = 0; block < source.length; block += line)
      for (let i = block; i < block + line; i += 1) {
        if (i - strides[axis] >= block)
          out[i] = Math.max(out[i], source[i - strides[axis]]);
        if (i + strides[axis] < block + line)
          out[i] = Math.max(out[i], source[i + strides[axis]]);
      }
    source = out;
  }
  return { data: source, dims: size };
}

// Each colormap is a set of [stop, r, g, b] control points (0..255) that are
// linearly interpolated across the 256-entry transfer function.
const COLORMAP_STOPS: Record<VolumeColormap, [number, number, number, number][]> =
  {
    grayscale: [
      [0, 18, 18, 18],
      [1, 255, 255, 255],
    ],
    bone: [
      [0, 6, 8, 16],
      [0.5, 92, 104, 124],
      [1, 236, 244, 255],
    ],
    hot: [
      [0, 8, 0, 0],
      [0.4, 184, 28, 0],
      [0.72, 255, 162, 28],
      [1, 255, 255, 224],
    ],
    viridis: [
      [0, 68, 1, 84],
      [0.33, 59, 82, 139],
      [0.66, 33, 145, 140],
      [1, 253, 231, 37],
    ],
  };

function sampleColormap(
  stops: [number, number, number, number][],
  t: number,
): [number, number, number] {
  for (let i = 1; i < stops.length; i += 1) {
    const [s1, r1, g1, b1] = stops[i];
    if (t <= s1 || i === stops.length - 1) {
      const [s0, r0, g0, b0] = stops[i - 1];
      const span = s1 - s0 || 1;
      const f = Math.min(1, Math.max(0, (t - s0) / span));
      return [
        Math.round(r0 + (r1 - r0) * f),
        Math.round(g0 + (g1 - g0) * f),
        Math.round(b0 + (b1 - b0) * f),
      ];
    }
  }
  const [, r, g, b] = stops[stops.length - 1];
  return [r, g, b];
}

type Rgb = [number, number, number];
const SKIN: Rgb = [214, 160, 134];
const BONE: Rgb = [226, 205, 170];
const DENTINE: Rgb = [240, 226, 198];
const ENAMEL: Rgb = [255, 252, 244];

const between = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
};
const mixed = (a: Rgb, b: Rgb, t: number) =>
  a.map((v, i) => v + (b[i] - v) * t) as Rgb;

/** Levels as fractions of the texture's grey range. */
export function levelFractions(volume: PreparedVolumeFor3D): TissueLevels {
  const [low, high] = volume.scalarRange;
  const of = (v: number) => (v - low) / Math.max(1, high - low);
  const levels = volume.tissue;
  if (!levels) {
    const hard = of(volume.threshold);
    return { soft: hard * 0.6, hard, enamel: hard + (1 - hard) * 0.5 };
  }
  return {
    soft: of(levels.soft),
    hard: of(levels.hard),
    enamel: of(levels.enamel),
  };
}

/** Colour and opacity (per voxel edge) of one grey in a lit look. */
export function lookAt(
  look: VolumeLook,
  v: number,
  { soft, hard, enamel }: TissueLevels,
): [number, number, number, number] {
  const span = enamel - hard;
  const colour = mixed(
    mixed(BONE, DENTINE, between(hard, hard + span * 0.6, v)),
    ENAMEL,
    between(enamel - span * 0.25, enamel + span * 0.25, v),
  );
  const bone = between(hard - span * 0.12, hard + span * 0.45, v);
  if (look === 'glass')
    return [
      ...colour,
      0.035 * bone + 0.6 * between(enamel - span * 0.2, enamel + span * 0.3, v),
    ];
  if (look === 'skin') {
    const flesh = between(soft - (hard - soft) * 0.1, soft + (hard - soft) * 0.45, v);
    const isBone = between(hard - span * 0.1, hard + span * 0.2, v);
    return [...mixed(SKIN, colour, isBone), Math.max(0.09 * flesh, 0.75 * bone)];
  }
  return [...colour, 0.75 * bone];
}

export function buildColormap(three: ThreeModule): DataTexture {
  const data = new Uint8Array(256 * 4);
  const texture = new three.DataTexture(data, 256, 1, three.RGBAFormat);
  texture.minFilter = three.LinearFilter;
  texture.magFilter = three.LinearFilter;
  return texture;
}

/**
 * Write the colour and opacity curve for a render style. `shift` moves the
 * tissue levels (−0.5..0.5 of the grey range) to show less or more.
 */
export function applyCurve(
  texture: DataTexture,
  style: VolumeRenderStyle,
  look: VolumeLook,
  map: VolumeColormap,
  levels: TissueLevels,
  shift: number,
): void {
  const data = texture.image.data as Uint8Array;
  const moved = {
    soft: levels.soft + shift,
    hard: levels.hard + shift,
    enamel: levels.enamel + shift,
  };
  const stops = COLORMAP_STOPS[map] ?? COLORMAP_STOPS.grayscale;
  for (let i = 0; i < 256; i += 1) {
    const v = i / 255;
    const rgba: number[] =
      style === 'lit'
        ? lookAt(look, v, moved)
        : style === 'iso'
          ? [...(map === 'grayscale' ? lookAt('natural', v, levels).slice(0, 3) : sampleColormap(stops, v)), 1]
          : [...sampleColormap(stops, v), 1];
    // Unscanned space is never drawn, wherever the levels fall.
    if (style === 'lit' && i === 0) rgba[3] = 0;
    data.set(
      [rgba[0], rgba[1], rgba[2], Math.min(1, rgba[3]) * 255].map(Math.round),
      i * 4,
    );
  }
  texture.needsUpdate = true;
}

/** Lowest grey the curve shows at all; rays skip blocks below it. */
export function curveFloor(texture: DataTexture): number {
  const data = texture.image.data as Uint8Array;
  for (let i = 0; i < 256; i += 1)
    if (data[i * 4 + 3] > 0) return Math.max(0, i - 1) / 255;
  return 1;
}

export interface VolumeUniforms {
  [name: string]: IUniform;
  uWindow: IUniform<Vector2>;
  uMin: IUniform<Vector3>;
  uMax: IUniform<Vector3>;
  uIso: IUniform<number>;
  uOpacity: IUniform<number>;
  uStep: IUniform<number>;
  uFloor: IUniform<number>;
  uTint: IUniform<number>;
  uShadow: IUniform<number>;
  uMode: IUniform<number>;
}

export interface VolumeObject {
  material: ShaderMaterial;
  uniforms: VolumeUniforms;
  setTeeth: (teeth: ToothLabels | null) => void;
  dispose: () => void;
}

export function buildMaterial(
  three: ThreeModule,
  volume: PreparedVolumeFor3D,
  curve: DataTexture,
  scale: readonly number[],
): VolumeObject {
  const dims = volume.dimensions;
  const voxels = denoise(volume.voxels as Uint8Array, dims);
  const blocks = blockMaxima(voxels, dims);
  const data = volumeTexture(three, voxels, dims, true);
  const maxima = volumeTexture(three, blocks.data, blocks.dims, false);
  const none = volumeTexture(three, new Uint8Array(1), [1, 1, 1], false);
  const palette = new three.DataTexture(
    new Uint8Array(256 * 4),
    256,
    1,
    three.RGBAFormat,
  );
  let teethTextures: Data3DTexture[] = [];
  const uniforms: VolumeUniforms = {
    uData: { value: data },
    uBlocks: { value: maxima },
    // A block covers BLOCK voxels, the last one maybe less.
    uBlockSize: {
      value: new three.Vector3(...blocks.dims.map((n) => n * BLOCK)),
    },
    uTeeth: { value: none },
    uToothMask: { value: none },
    uCurve: { value: curve },
    uPalette: { value: palette },
    uSize: { value: new three.Vector3(...dims) },
    uScale: { value: new three.Vector3(...scale) },
    uMin: { value: new three.Vector3(0, 0, 0) },
    uMax: { value: new three.Vector3(...dims.map((n) => n - 1)) },
    uWindow: { value: new three.Vector2(0, 1) },
    uIso: { value: levelFractions(volume).hard },
    uOpacity: { value: 1 },
    uStep: { value: 0.7 },
    uFloor: { value: 0 },
    uTint: { value: 0 },
    uShadow: { value: 0.3 },
    uMode: { value: MODE.lit },
  };
  const material = new three.ShaderMaterial({
    glslVersion: three.GLSL3,
    uniforms,
    vertexShader,
    fragmentShader,
    side: three.BackSide,
    // Colours come out already multiplied by their opacity.
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  return {
    material,
    uniforms,
    setTeeth(teeth) {
      for (const texture of teethTextures) texture.dispose();
      teethTextures = [];
      uniforms.uTeeth.value = none;
      uniforms.uToothMask.value = none;
      if (!teeth) return;
      const mask = denoise(
        teeth.voxels.map((id) => (id ? 255 : 0)),
        dims,
      );
      teethTextures = [
        volumeTexture(three, teeth.voxels, dims, false),
        volumeTexture(three, mask, dims, true),
      ];
      [uniforms.uTeeth.value, uniforms.uToothMask.value] = teethTextures;
      const colours = palette.image.data as Uint8Array;
      teeth.colors.forEach((hex, i) => {
        const n = Number.parseInt(hex.slice(1), 16);
        colours.set([n >> 16, (n >> 8) & 255, n & 255, 255], (i + 1) * 4);
      });
      palette.needsUpdate = true;
    },
    dispose() {
      for (const texture of [data, maxima, none, palette, ...teethTextures])
        texture.dispose();
      material.dispose();
    },
  };
}

export function buildVolumeMesh(
  three: ThreeModule,
  volume: PreparedVolumeFor3D,
  material: Material,
): Mesh<BoxGeometry, Material> {
  const geometry: BoxGeometry = new three.BoxGeometry(
    Math.max(1, volume.dimensions[0] - 1),
    Math.max(1, volume.dimensions[1] - 1),
    Math.max(1, volume.dimensions[2] - 1),
  );
  geometry.translate(
    (volume.dimensions[0] - 1) / 2,
    (volume.dimensions[1] - 1) / 2,
    (volume.dimensions[2] - 1) / 2,
  );

  return new three.Mesh(geometry, material);
}
