import type {
  Group,
  Vector3,
} from 'three';
import type { CropBounds } from '../../domain/types';

export type ThreeModule = typeof import('three');
export type TrackballControlsModule =
  typeof import('three/addons/controls/TrackballControls.js');
/**
 * lit = see-through, lit volume; iso = lit surface at one grey; mip = densest
 * voxel along each ray; xray = average along each ray.
 */
export type VolumeRenderStyle = 'lit' | 'iso' | 'mip' | 'xray';

/** What a lit volume shows: bone and teeth, glassy bone, or skin over bone. */
export type VolumeLook = 'natural' | 'glass' | 'skin';

/** Teeth on the preview's grid: 0 = none, n = `colors[n - 1]` (#rrggbb). */
export interface ToothLabels {
  voxels: Uint8Array;
  colors: string[];
}

export type VolumeColormap = 'grayscale' | 'bone' | 'hot' | 'viridis';

export interface VolumeRenderOptions {
  renderStyle: VolumeRenderStyle;
  look: VolumeLook;
  /** Teeth in their own colours, when they are known. */
  colorTeeth: boolean;
  /** Density cut-off, 0..1; 0.5 is the scan's own estimate. */
  threshold: number;
  /** Colormap opacity multiplier, 0..1. */
  opacity: number;
  /** Lower contrast limit, 0..1. */
  climLow: number;
  /** Upper contrast limit, 0..1. */
  climHigh: number;
  /** Volume transfer-function colormap (default grayscale). */
  colormap: VolumeColormap;
}

export interface SurfaceMeshPreview {
  id: string;
  stl: ArrayBuffer;
  color: string;
  opacity: number;
  visible: boolean;
}

export interface ObjMeshPreview {
  id: string;
  name: string;
  obj: string;
  color: string;
  visible: boolean;
}

export type VolumeViewPreset =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'bottom';

export interface ThreePreviewInstance {
  dispose: () => void;
  focusCursor: (cursor: import('../../types').VolumeCursor | null) => void;
  /** Fit the camera to the currently-loaded surface meshes (e.g. the 3-D face). */
  frameSurfaces: () => void;
  setPlanesVisible: (visible: boolean) => void;
  setGridVisible: (visible: boolean) => void;
  setSurfaceMeshes: (surfaces: SurfaceMeshPreview[]) => void;
  setObjMeshes: (meshes: ObjMeshPreview[]) => void;
  setTeeth: (teeth: ToothLabels | null) => void;
  setCropBounds: (bounds: CropBounds | null | undefined) => void;
  setRenderOptions: (options: Partial<VolumeRenderOptions>) => void;
  setView: (preset: VolumeViewPreset) => void;
  resetView: () => void;
  /** PNG data URL of the current 3D frame, or null if capture failed. */
  snapshot: () => string | null;
}

export interface ThreePreviewOptions {
  onFpsChange?: (fps: number | null) => void;
  onContextStatusChange?: (status: 'ok' | 'lost' | 'restored') => void;
}

export interface CursorPlaneSet {
  root: Group;
  update: (target: Vector3) => void;
  dispose: () => void;
}
