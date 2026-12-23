import type { StudyState } from '../../domain/types';
import { upsertToothFinding } from '../dental/toothChart';
import type { CaseEdits, EditEntry } from './caseEdits';
import { mirrorFdi } from './toothSelection';
import type { ToothInstance } from './types';

type Pair = [string, string];
const samePair = ([a, b]: Pair, [x, y]: Pair) =>
  (a === x && b === y) || (a === y && b === x);
export const hasPair = (pairs: Pair[], pair: Pair) =>
  pairs.some((item) => samePair(item, pair));
export const withoutPair = (pairs: Pair[], pair: Pair) =>
  pairs.filter((item) => !samePair(item, pair));

/** Every outline id shown as the same tooth as `id`, itself first. */
export function joinedIds(id: string, pairs: Pair[]): string[] {
  const found = [id];
  for (let i = 0; i < found.length; i += 1)
    for (const [a, b] of pairs) {
      const other = a === found[i] ? b : b === found[i] ? a : null;
      if (other && !found.includes(other)) found.push(other);
    }
  return found;
}

/**
 * Give a tooth a number. When another tooth has it already the two exchange
 * numbers, so no number is ever used twice. A joined tooth has its number on
 * every part: the part with the lowest number stands for the whole.
 */
export function renumberTooth(
  teeth: ToothInstance[],
  edits: Pick<CaseEdits, 'toothNumbers' | 'mergedPairs' | 'addedTeeth'>,
  id: string,
  fdi: number,
): {
  edits: Required<Pick<CaseEdits, 'toothNumbers' | 'mergedPairs' | 'addedTeeth'>>;
  exchanged: ToothInstance | null;
} {
  const from = teeth.find((tooth) => tooth.id === id)?.fdi ?? null;
  const other =
    from === null
      ? null
      : (teeth.find(
          (tooth) =>
            tooth.id !== id && tooth.fdi === fdi && tooth.review !== 'rejected',
        ) ?? null);
  const toothNumbers = { ...edits.toothNumbers };
  let mergedPairs = [...(edits.mergedPairs ?? [])];
  let addedTeeth = [...(edits.addedTeeth ?? [])];
  const give = (target: string, number: number) => {
    if (addedTeeth.some((tooth) => tooth.id === target)) {
      addedTeeth = addedTeeth.map((tooth) =>
        tooth.id === target ? { ...tooth, fdi: number } : tooth,
      );
      return;
    }
    for (const part of joinedIds(target, mergedPairs)) toothNumbers[part] = number;
    // Parts with equal numbers: the first of the pair keeps its identity.
    mergedPairs = mergedPairs.map(([a, b]) =>
      b === target ? [b, a] : [a, b],
    );
  };
  give(id, fdi);
  if (other && from !== null) give(other.id, from);
  return { edits: { toothNumbers, mergedPairs, addedTeeth }, exchanged: other };
}

/**
 * Numbers for the unnumbered teeth of one jaw, counted along the arch from
 * the numbered ones. `row` is the jaw in chart order (patient's right first)
 * and `teeth` its outlines in the same direction. Positions marked missing
 * are skipped; counting stops at the end of the row or at a used number.
 */
export function numberInRow(
  teeth: Array<{ id: string; fdi: number | null }>,
  row: number[],
  missing: number[],
): Record<string, number> {
  const out: Record<string, number> = {};
  const used = new Set(teeth.map((tooth) => tooth.fdi));
  const count = (list: typeof teeth, order: number[]) => {
    let at = -1;
    for (const tooth of list) {
      const known = tooth.fdi ?? out[tooth.id];
      if (known) {
        at = order.indexOf(known);
        continue;
      }
      if (at < 0) continue;
      do at += 1;
      while (missing.includes(order[at]));
      if (at >= order.length || used.has(order[at])) {
        at = -1;
        continue;
      }
      out[tooth.id] = order[at];
      used.add(order[at]);
    }
  };
  count(teeth, row);
  count([...teeth].reverse(), [...row].reverse());
  return out;
}

/**
 * Cut teeth the viewer may join by itself: not joined yet, never taken apart
 * by a person, and neither half checked by one.
 */
export function pairsToJoin(
  splits: Array<{ a: ToothInstance; b: ToothInstance }>,
  merged: Pair[],
  separated: Pair[],
) {
  return splits.filter(
    ({ a, b }) =>
      !hasPair(merged, [a.id, b.id]) &&
      !hasPair(separated, [a.id, b.id]) &&
      a.review === 'unreviewed' &&
      b.review === 'unreviewed',
  );
}

/** Positions the case's own tooth chart lists as missing. */
export const chartMissing = (state: Pick<StudyState, 'toothFindings'>) =>
  (state.toothFindings ?? [])
    .filter((finding) => finding.conditions.includes('missing'))
    .map((finding) => finding.fdi);

/** The tooth chart with exactly the positions marked in `edits` missing. */
export function applyMissing(
  findings: StudyState['toothFindings'],
  edits: Pick<CaseEdits, 'missingTeeth' | 'swapSides'>,
  now = Date.now(),
): StudyState['toothFindings'] {
  if (!edits.missingTeeth) return findings;
  const missing = new Set(
    edits.missingTeeth.map((fdi) => (edits.swapSides ? mirrorFdi(fdi)! : fdi)),
  );
  let out = findings;
  for (const finding of findings)
    if (finding.conditions.includes('missing') && !missing.has(finding.fdi))
      out = upsertToothFinding(
        out,
        finding.fdi,
        { conditions: finding.conditions.filter((c) => c !== 'missing') },
        now,
      );
  for (const fdi of missing) {
    const conditions = out.find((f) => f.fdi === fdi)?.conditions ?? [];
    if (!conditions.includes('missing'))
      out = upsertToothFinding(out, fdi, { conditions: [...conditions, 'missing'] }, now);
  }
  return out;
}

/** The action log as revision records of the full editor. */
export const logToRevisions = (log: EditEntry[]) =>
  log.map((entry, k) => ({
    id: `log-${entry.at}-${k}`,
    at: Date.parse(entry.at),
    action: [
      entry.action,
      entry.of,
      entry.teeth?.map((fdi) => fdi ?? '?').join(', '),
      entry.to && `to ${entry.to}`,
      entry.auto && '(automatic)',
    ]
      .filter(Boolean)
      .join(' '),
    instanceIds: [],
  }));
