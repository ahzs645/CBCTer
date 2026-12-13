import { expect, it } from 'vitest';
import { createEmptyStudyState } from '../../domain/studyState';
import type { StudyState } from '../../domain/types';
import { VolumeAxis, type Vec3 } from '../../types';
import { compareCounts, comparisonSlice, outlinePair } from './compareOutlines';
import { summarizeTeeth } from './teeth';

const dims: Vec3 = [3, 2, 2];
function setup() {
  const a = new Uint16Array([7, 0, 0, 0, 0, 0, 7, 9, 0, 0, 0, 0]);
  const b = new Uint16Array([7, 0, 0, 0, 0, 0, 0, 7, 7, 0, 0, 0]);
  const first = {
    ...summarizeTeeth(a, dims, 'one')[0],
    extraValues: [9],
    bounds: { min: [0, 0, 0] as Vec3, max: [1, 0, 1] as Vec3 },
  };
  const second = summarizeTeeth(b, dims, 'two')[0];
  const state: StudyState = {
    ...createEmptyStudyState(),
    toothInstances: [first, second],
    toothSelection: [first.id, second.id],
    toothVisibility: 'selected',
    outlineComparison: 'both',
  };
  const buffers = {
    one: new Uint8Array(a.buffer),
    two: new Uint8Array(b.buffer),
  };
  return { state, buffers, pair: outlinePair(state, buffers, 12)! };
}
it('counts shared and distinct voxels per run, including merged labels', () => {
  const { pair } = setup();
  expect(compareCounts(pair, dims)).toEqual({
    onlyA: 1,
    onlyB: 1,
    both: 2,
    iou: 0.5,
    slice: 1,
  });
  expect(compareCounts({ ...pair, b: pair.a }, dims)).toMatchObject({
    iou: 1,
    slice: -1,
  });
});
it('renders both, either and exclusive outlines on all three scan planes', () => {
  const { pair } = setup();
  const plane = (axis: VolumeAxis, mode = pair.mode) =>
    comparisonSlice(
      { ...pair, mode },
      axis,
      { x: 0, y: 0, z: 1 },
      dims,
      [0.1, 0.2, 0.3],
    );
  const alpha = (axis: VolumeAxis, mode = pair.mode) =>
    Array.from(plane(axis, mode).data).filter((_, i) => i % 4 === 3);
  expect(alpha(VolumeAxis.Axial)).toEqual([190, 110, 190, 0, 0, 0]);
  expect(alpha(VolumeAxis.Coronal)).toEqual([190, 110, 190, 110, 0, 0]);
  expect(alpha(VolumeAxis.Sagittal)).toEqual([190, 0, 110, 0]);
  expect(alpha(VolumeAxis.Axial, 'difference')).toEqual([190, 0, 190, 0, 0, 0]);
  expect(alpha(VolumeAxis.Axial, 'a')).toEqual([190, 190, 0, 0, 0, 0]);
  expect(alpha(VolumeAxis.Axial, 'b')).toEqual([0, 190, 190, 0, 0, 0]);
});
it('declines rejected, same-run and wrong-grid pairs', () => {
  const { state, buffers, pair } = setup();
  expect(outlinePair(state, buffers, 11)).toBeNull();
  expect(
    outlinePair(
      { ...state, toothSelection: [pair.a.tooth.id, pair.a.tooth.id] },
      buffers,
      12,
    ),
  ).toBeNull();
  pair.b.tooth.review = 'rejected';
  expect(outlinePair(state, buffers, 12)).toBeNull();
});
