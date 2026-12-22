import { expect, it } from 'vitest';
import { lowerJaw } from './lowerJaw';

const tooth = (id: string, z: number, shownFdi: number | null = null) => ({
  id,
  shownFdi,
  centroid: [0, 0, z] as [number, number, number],
});

it('splits unnumbered teeth at the gap between the jaws, either way up', () => {
  const teeth = [tooth('a', 40), tooth('b', 46), tooth('c', 90), tooth('d', 96)];
  expect([...lowerJaw(teeth, 0.5)]).toEqual(['a', 'b']);
  expect([...lowerJaw(teeth, -0.5)]).toEqual(['c', 'd']);
});
it('does not cut a scan of one jaw in two', () => {
  expect(lowerJaw([tooth('a', 40), tooth('b', 48), tooth('c', 55)], 0.5).size).toBe(0);
});
it('believes tooth numbers over position', () => {
  const teeth = [tooth('a', 40, 36), tooth('b', 41, 16), tooth('c', 90)];
  expect([...lowerJaw(teeth, 0.5)]).toEqual(['a']);
});
