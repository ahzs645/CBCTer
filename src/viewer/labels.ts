import { VolumeAxis } from '../types';

/**
 * All user-facing strings for the viewer components are injected as props so
 * the components carry no i18n dependency. Each label set ships an English
 * default; consumers can spread a default and override individual fields, or
 * map their own i18n framework onto the shape.
 */

export interface AxisViewportLabels {
  selectAxisView: string;
  options: { coronal: string; sagittal: string; axial: string };
  coronal: { label: string; orientation: string };
  sagittal: { label: string; orientation: string };
  axial: { label: string; orientation: string };
  noVolume: string;
  /** Slice-position readout, e.g. `Y 128/256`. */
  status: (axis: VolumeAxis, current: number, total: number) => string;
}

export const defaultAxisViewportLabels: AxisViewportLabels = {
  selectAxisView: 'Select axis view',
  options: { coronal: 'Coronal', sagittal: 'Sagittal', axial: 'Axial' },
  coronal: { label: 'Coronal', orientation: 'From the front' },
  sagittal: { label: 'Sagittal', orientation: 'From the side' },
  axial: { label: 'Axial', orientation: 'From above' },
  noVolume: 'No volume',
  status: (axis, current, total) => {
    const letter =
      axis === VolumeAxis.Coronal ? 'Y' : axis === VolumeAxis.Sagittal ? 'X' : 'Z';
    return `${letter} ${current}/${total}`;
  },
};

interface ToggleLabels {
  hideShort: string;
  showShort: string;
  hideLong: string;
  showLong: string;
}

export interface VolumeViewport3DLabels {
  render: string;
  snapshot: string;
  importObj: string;
  resetView: string;
  threshold: string;
  opacity: string;
  colormap: string;
  grid: string;
  preparingVolume: string;
  contextLost: string;
  previewError: string;
  adjust: string;
  colorTeeth: string;
  presets: {
    natural: string;
    glass: string;
    skin: string;
    surface: string;
    xray: string;
    densest: string;
  };
  colormaps: { grayscale: string; bone: string; hot: string; viridis: string };
  axisViews: ToggleLabels;
  sidebar: ToggleLabels;
  /** Checkbox: draw the slice planes in 3D. */
  planes: string;
  /** Names the row of view buttons. */
  viewFrom: string;
  views: Record<'front' | 'back' | 'left' | 'right' | 'top' | 'bottom', string>;
}

export const defaultVolumeViewport3DLabels: VolumeViewport3DLabels = {
  render: 'Look',
  adjust: 'Adjust the look',
  colorTeeth: 'Colour teeth',
  snapshot: 'Save as picture',
  importObj: 'Add an OBJ model',
  resetView: 'Reset view',
  threshold: 'Hide less dense tissue',
  opacity: 'Opacity',
  colormap: 'Colormap',
  grid: 'Reference grid',
  preparingVolume: 'Preparing 3D…',
  contextLost: '3D stopped by the graphics driver; reload the page',
  previewError: '3D preview failed',
  presets: {
    natural: 'Bone and teeth',
    glass: 'See-through',
    skin: 'Skin over bone',
    surface: 'Solid surface',
    xray: 'X-ray',
    densest: 'Densest parts',
  },
  colormaps: {
    grayscale: 'Grayscale',
    bone: 'Bone',
    hot: 'Hot',
    viridis: 'Viridis',
  },
  axisViews: {
    hideShort: 'Hide axes',
    showShort: 'Show axis',
    hideLong: 'Hide axis views',
    showLong: 'Show axis views',
  },
  sidebar: {
    hideShort: 'Hide panel',
    showShort: 'Show panel',
    hideLong: 'Hide sidebar',
    showLong: 'Show sidebar',
  },
  planes: 'Show the slice planes',
  viewFrom: 'View from',
  views: {
    front: 'Front',
    back: 'Back',
    left: 'Left',
    right: 'Right',
    top: 'Top',
    bottom: 'Bottom',
  },
};

export interface MeasurementLabels {
  measureDistance: string;
  measureAngle: string;
  clear: string;
  savePng: string;
}

export const defaultMeasurementLabels: MeasurementLabels = {
  measureDistance: 'Measure distance (reference only)',
  measureAngle: 'Measure angle (reference only)',
  clear: 'Clear measurement',
  savePng: 'Save slice as PNG',
};
