import { VolumeAxis, type LoadedVolume, type Vec3 } from '../../../types';
import { displayVoxels } from '../../volume/native';

/** A small synthetic scan that uses the whole 16-bit range, for tests. */
export function makeNativeVolume(
  dimensions: Vec3 = [129, 67, 65],
  unsigned = false,
): LoadedVolume {
  const words = unsigned
    ? new Uint16Array(dimensions.reduce((a, b) => a * b, 1))
    : new Int16Array(dimensions.reduce((a, b) => a * b, 1));
  for (let i = 0; i < words.length; i++) words[i] = i * 1837;
  const native = {
    voxels: words,
    metadata: {
      dimensions,
      spacing: [0.125, 0.16, 0.2] as Vec3,
      dtype: unsigned ? ('uint16' as const) : ('int16' as const),
      bitsStored: 16,
      paddingValue: unsigned ? null : -32768,
      origin: [-40, -50, 30] as Vec3,
      direction: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as [Vec3, Vec3, Vec3],
      coordinateSystem: 'LPS' as const,
      representation: 'native' as const,
      calibration: { divisor: 1, slope: 1, intercept: unsigned ? -32768 : 0 },
    },
  };
  return {
    native,
    voxels: displayVoxels(words, native.metadata),
    histogram: new Uint32Array(65536),
    meta: {
      dimensions,
      spacing: native.metadata.spacing,
      format: 'dicom',
      formatLabel: 'DICOM CT',
      scanId: 'test',
      scalarRange: [-32767, 32767],
      initialWindowLevel: { window: 3000, level: 600 },
      sliceCount: dimensions[2],
      bytesPerVoxel: 2,
      headerFileName: '',
      slicePrefix: '',
      sliceFiles: [],
      nativeAxis: VolumeAxis.Axial,
    },
  };
}
