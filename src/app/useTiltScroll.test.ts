import { expect, it } from 'vitest';
import { tiltSpeed } from './useTiltScroll';

it('holds still for a resting hand and speeds up with the tilt', () => {
  expect(tiltSpeed(0)).toBe(0);
  expect(tiltSpeed(4.9)).toBe(0);
  expect(tiltSpeed(10)).toBeGreaterThan(0);
  expect(tiltSpeed(10)).toBeLessThan(5);
  expect(tiltSpeed(-20)).toBeCloseTo(-tiltSpeed(20));
  expect(tiltSpeed(90)).toBe(tiltSpeed(30));
});
it('is not thrown by the sensor wrapping round or missing', () => {
  expect(tiltSpeed(358)).toBe(0);
  expect(tiltSpeed(-350)).toBeCloseTo(tiltSpeed(10));
  expect(tiltSpeed(Number.NaN)).toBe(0);
});
