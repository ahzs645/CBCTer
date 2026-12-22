import { describe, expect, it } from 'vitest';
import {
  CT_WINDOW,
  chooseDetectorWindow,
  looksCalibrated,
  scanStats,
} from './scanWindow';

/** 1000 voxels: air, soft tissue and hard tissue in fixed proportions. */
const scan = (air: number, soft: number, hard: number) =>
  Int16Array.from({ length: 1000 }, (_, i) =>
    i < 300 ? air : i < 900 ? soft : hard,
  );

describe('detector window', () => {
  it('reads percentiles and ignores the filler value', () => {
    const voxels = Int16Array.from([
      ...Array(5000).fill(-32768),
      ...scan(-900, 60, 1800),
    ]);
    expect(scanStats(voxels, -32768)).toEqual({
      low: -900,
      median: 60,
      high: 1800,
    });
  });
  it('keeps the training window for a calibrated scan', () => {
    expect(chooseDetectorWindow(scan(-620, 166, 1740))).toEqual({
      low: CT_WINDOW[0],
      high: CT_WINDOW[1],
      kind: 'ct',
    });
  });
  it('uses the scan itself when its values are shifted or start at zero', () => {
    expect(chooseDetectorWindow(scan(-3986, -1465, 2885))).toEqual({
      low: -3986,
      high: 2885,
      kind: 'scan',
    });
    expect(looksCalibrated(scanStats(scan(0, 1100, 2800)))).toBe(false);
  });
  it('honours a checkpoint trained on percentile slices', () => {
    expect(
      chooseDetectorWindow(scan(-620, 166, 1740), undefined, 'scan').kind,
    ).toBe('scan');
  });
  it('stays valid on a flat or empty scan', () => {
    for (const voxels of [new Int16Array(10), new Int16Array(0)]) {
      const window = chooseDetectorWindow(voxels);
      expect(window.high).toBeGreaterThan(window.low);
    }
  });
});
