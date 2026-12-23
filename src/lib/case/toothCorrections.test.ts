import { describe, expect, it } from 'vitest';
import {
  editsFromLinkParams,
  editsToLinkParams,
  hasEdits,
  sanitizeEdits,
} from './caseEdits';
import {
  applyMissing,
  joinedIds,
  numberInRow,
  pairsToJoin,
  renumberTooth,
} from './toothCorrections';
import { mergeTeethView } from './toothSelection';
import type { ToothInstance } from './types';

const tooth = (id: string, fdi: number | null, value = 1): ToothInstance => ({
  id,
  groupId: 'g',
  value,
  fdi,
  review: 'unreviewed',
  centroid: [value, 0, 0],
  bounds: { min: [0, 0, 0], max: [1, 1, 1] },
  voxelCount: 10,
  source: 'model',
});

describe('numbering by hand', () => {
  it('exchanges numbers when the number is taken', () => {
    const { edits, exchanged } = renumberTooth(
      [tooth('a', 24), tooth('b', 25)],
      {},
      'a',
      25,
    );
    expect(exchanged?.id).toBe('b');
    expect(edits.toothNumbers).toEqual({ a: 25, b: 24 });
  });

  it('keeps a joined tooth one tooth when its number goes up', () => {
    const raw = [tooth('a', 24, 1), tooth('b', 25, 2), tooth('c', 26, 3)];
    const merged = mergeTeethView(raw, [['b', 'a']]);
    const { edits } = renumberTooth(merged, { mergedPairs: [['b', 'a']] }, 'a', 26);
    const after = mergeTeethView(
      raw.map((t) => ({ ...t, fdi: edits.toothNumbers[t.id] ?? t.fdi })),
      edits.mergedPairs,
    );
    expect(after.map((t) => [t.id, t.fdi])).toEqual([
      ['a', 26],
      ['c', 24],
    ]);
    expect(joinedIds('b', edits.mergedPairs)).toEqual(['b', 'a']);
  });
});

it('numbers the rest of a jaw along the arch, skipping missing teeth', () => {
  const row = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const teeth = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
    id,
    fdi: id === 'c' ? 11 : null,
  }));
  expect(numberInRow(teeth, row, [22])).toEqual({ a: 13, b: 12, d: 21, e: 23 });
  expect(numberInRow([{ id: 'a', fdi: 28 }, { id: 'b', fdi: null }], row, [])).toEqual({});
});

it('joins cut teeth by itself only where nobody decided', () => {
  const a = tooth('a', 24),
    b = tooth('b', 25),
    c = { ...tooth('c', 26), review: 'accepted' as const };
  const splits = [
    { a, b },
    { a: b, b: c },
  ];
  expect(pairsToJoin(splits, [], []).length).toBe(1);
  expect(pairsToJoin(splits, [['b', 'a']], [])).toEqual([]);
  expect(pairsToJoin(splits, [], [['b', 'a']])).toEqual([]);
});

it('puts missing teeth into the tooth chart and takes others out', () => {
  const findings = [
    { fdi: 18, conditions: ['missing' as const], note: '', updatedAt: 1 },
    { fdi: 26, conditions: ['caries' as const, 'missing' as const], note: '', updatedAt: 1 },
  ];
  expect(applyMissing(findings, {})).toBe(findings);
  const after = applyMissing(findings, { missingTeeth: [38], swapSides: true });
  expect(after.map((f) => [f.fdi, f.conditions])).toEqual([
    [26, ['caries']],
    [48, ['missing']],
  ]);
});

describe('saved corrections', () => {
  it('keeps the log and missing teeth, dropping what it does not know', () => {
    const at = '2030-01-02T03:04:05.000Z';
    const kept = sanitizeEdits({
      missingTeeth: [18, 18, 99],
      separatedPairs: [['a', 'b'], ['x']],
      log: [
        { at, action: 'join', teeth: [24, 25], to: 24, auto: true, extra: 1 },
        { at, action: 'explode' },
        { at: 'yesterday', action: 'join' },
      ],
    });
    expect(kept).toEqual({
      missingTeeth: [18],
      separatedPairs: [['a', 'b']],
      log: [{ at, action: 'join', teeth: [24, 25], to: 24, auto: true }],
    });
    expect(hasEdits(kept)).toBe(true);
    expect(hasEdits({ missingTeeth: [], log: [] })).toBe(false);
  });

  it('carries numbers and missing teeth in a share link', () => {
    const edits = {
      toothNumbers: { a: 25 },
      missingTeeth: [18, 28],
      separatedPairs: [['a', 'b'] as [string, string]],
    };
    expect(
      editsFromLinkParams(new URLSearchParams(editsToLinkParams(edits))),
    ).toEqual(edits);
  });
});
