import type { Vec3 } from '../../types';

/**
 * Corrections made to a streamed (read-only) case: kept on this device per
 * scan, and the small ones (numbering swap, merges) also carried in share
 * links, so whoever opens the link sees the same teeth.
 */
export interface AddedTooth {
  id: string;
  fdi: number | null;
  /** Box (voxels, scan frame) the mask covers. */
  start: Vec3;
  shape: Vec3;
  /** Run-length encoded 0/1 mask over the box (see growTooth.encodeMask). */
  runs: number[];
  voxels: number;
  centroid: Vec3;
  bounds: { min: Vec3; max: Vec3 };
}

/** What a correction did; the words are in `dental.log.*`. */
export const EDIT_ACTIONS = [
  'join',
  'separate',
  'number',
  'exchange',
  'sequence',
  'missing',
  'present',
  'swapSides',
  'unswapSides',
  'mirror',
  'unmirror',
  'copyNumbers',
  'add',
  'remove',
  'undo',
] as const;
export type EditAction = (typeof EDIT_ACTIONS)[number];

/** One line of the action log. Numbers are as shown when it happened. */
export interface EditEntry {
  /** ISO time. */
  at: string;
  action: EditAction;
  /** The teeth it was about, by FDI number (null: not numbered). */
  teeth?: Array<number | null>;
  /** The number a tooth got, or kept after joining. */
  to?: number;
  /** Done by the viewer itself, not by a person. */
  auto?: true;
  /** For `undo`: the action taken back. */
  of?: EditAction;
}
/** More than any session needs; keeps a package from growing without end. */
export const MAX_LOG = 1000;

export interface CaseEdits {
  /** Show left/right tooth numbers swapped (the model mirrored them). */
  swapSides?: boolean;
  /**
   * The scan itself is stored as a mirror image, found by lining it up with a
   * scan that records its orientation: left and right trade places.
   */
  mirroredScan?: boolean;
  /** Tooth numbers set by hand or taken over from another scan, by tooth id. */
  toothNumbers?: Record<string, number>;
  /** Pairs of tooth ids shown and exported as one tooth. */
  mergedPairs?: Array<[string, string]>;
  /** Pairs a person took apart again; never joined automatically. */
  separatedPairs?: Array<[string, string]>;
  /**
   * Positions marked as missing (FDI, before any side swap). Replaces the
   * "missing" findings of the case itself, so an empty list means none.
   */
  missingTeeth?: number[];
  /** Everything above, in the order it happened. */
  log?: EditEntry[];
  /** Teeth the model missed, outlined by hand. */
  addedTeeth?: AddedTooth[];
  hiddenTeeth?: string[];
  toothColors?: Record<string, string>;
  outlineOpacity?: number;
}

/** A stable key for a scan package: the hash of its voxel data. */
export function caseKey(volumeSha256: string, name: string) {
  return `${volumeSha256 || 'nohash'}:${name}`;
}

export function hasEdits(edits: CaseEdits) {
  return Boolean(
    edits.swapSides ||
    edits.mirroredScan ||
    (edits.toothNumbers && Object.keys(edits.toothNumbers).length) ||
    edits.mergedPairs?.length ||
    edits.separatedPairs?.length ||
    edits.missingTeeth?.length ||
    edits.log?.length ||
    edits.addedTeeth?.length ||
    edits.hiddenTeeth?.length ||
    (edits.outlineOpacity !== undefined && edits.outlineOpacity !== 1) ||
    (edits.toothColors && Object.keys(edits.toothColors).length),
  );
}

const isFdi = (value: unknown) =>
  typeof value === 'number' && /^[1-4][1-8]$/.test(String(value));

const isPair = (p: unknown): p is [string, string] =>
  Array.isArray(p) &&
  p.length === 2 &&
  typeof p[0] === 'string' &&
  typeof p[1] === 'string';

function sanitizeEntry(value: unknown): EditEntry[] {
  if (!value || typeof value !== 'object') return [];
  const v = value as Record<string, unknown>;
  const known = (action: unknown): action is EditAction =>
    (EDIT_ACTIONS as readonly unknown[]).includes(action);
  if (typeof v.at !== 'string' || Number.isNaN(Date.parse(v.at)) || !known(v.action))
    return [];
  return [
    {
      at: v.at,
      action: v.action,
      ...(Array.isArray(v.teeth)
        ? { teeth: v.teeth.slice(0, 32).map((fdi) => (isFdi(fdi) ? (fdi as number) : null)) }
        : {}),
      ...(isFdi(v.to) ? { to: v.to as number } : {}),
      ...(v.auto === true ? { auto: true as const } : {}),
      ...(known(v.of) ? { of: v.of } : {}),
    },
  ];
}

export function sanitizeEdits(value: unknown): CaseEdits {
  if (!value || typeof value !== 'object') return {};
  const v = value as Record<string, unknown>;
  const out: CaseEdits = {};
  if (v.swapSides === true) out.swapSides = true;
  if (v.mirroredScan === true) out.mirroredScan = true;
  if (v.toothNumbers && typeof v.toothNumbers === 'object')
    out.toothNumbers = Object.fromEntries(
      Object.entries(v.toothNumbers as Record<string, unknown>).filter(
        ([, fdi]) => isFdi(fdi),
      ),
    ) as Record<string, number>;
  if (Array.isArray(v.mergedPairs))
    out.mergedPairs = v.mergedPairs.filter(isPair);
  if (Array.isArray(v.separatedPairs))
    out.separatedPairs = v.separatedPairs.filter(isPair);
  if (Array.isArray(v.missingTeeth))
    out.missingTeeth = [...new Set(v.missingTeeth.filter(isFdi))] as number[];
  if (Array.isArray(v.log))
    out.log = v.log.slice(-MAX_LOG).flatMap(sanitizeEntry);
  if (Array.isArray(v.addedTeeth))
    out.addedTeeth = (v.addedTeeth as AddedTooth[]).filter(
      (t) =>
        t &&
        typeof t.id === 'string' &&
        Array.isArray(t.runs) &&
        Array.isArray(t.start) &&
        Array.isArray(t.shape),
    );
  if (Array.isArray(v.hiddenTeeth))
    out.hiddenTeeth = v.hiddenTeeth.filter((id) => typeof id === 'string');
  if (
    typeof v.outlineOpacity === 'number' &&
    v.outlineOpacity >= 0 &&
    v.outlineOpacity <= 2
  )
    out.outlineOpacity = v.outlineOpacity;
  if (v.toothColors && typeof v.toothColors === 'object')
    out.toothColors = Object.fromEntries(
      Object.entries(v.toothColors as Record<string, unknown>).filter(
        ([, c]) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c),
      ),
    ) as Record<string, string>;
  return out;
}

export async function loadCaseEdits(
  key: string,
  legacyKey?: string,
): Promise<CaseEdits> {
  try {
    const { db } = await import('../../local-dexie/db');
    let record = await db.caseEdits.get(key);
    if (!record && legacyKey && legacyKey !== key) {
      // Claim a pre-versioned draft once, without applying it to later runs.
      record = await db.transaction('rw', db.caseEdits, async () => {
        const older = await db.caseEdits.get(legacyKey);
        if (!older) return;
        await db.caseEdits.put({ ...older, key });
        await db.caseEdits.delete(legacyKey);
        return older;
      });
    }
    return sanitizeEdits(record?.edits);
  } catch {
    return {};
  }
}

export async function saveCaseEdits(key: string, edits: CaseEdits) {
  const { db } = await import('../../local-dexie/db');
  if (!hasEdits(edits)) await db.caseEdits.delete(key);
  else await db.caseEdits.put({ key, updatedAt: Date.now(), edits });
}

const pairsToText = (pairs: Array<[string, string]>) =>
  pairs.map(([a, b]) => `${a}~${b}`).join(',');
const pairsFromText = (text: string) =>
  text
    .split(',')
    .map((pair) => pair.split('~'))
    .filter(
      (pair): pair is [string, string] =>
        pair.length === 2 && !!pair[0] && !!pair[1],
    );

/** Link parameters that carry corrections (see `editsToLinkParams`). */
export const EDIT_LINK_KEYS = ['swap', 'merge', 'apart', 'num', 'miss'] as const;

/**
 * The share-link part of the edits: `swap=1`, `merge=a~b,c~d`, `apart=a~b`,
 * `num=a~25` and `miss=18,28`. Hand-drawn teeth and the action log are too
 * large for a link and stay on the device and in packages.
 */
export function editsToLinkParams(edits: CaseEdits): Record<string, string> {
  const params: Record<string, string> = {};
  if (edits.swapSides) params.swap = '1';
  if (edits.mergedPairs?.length) params.merge = pairsToText(edits.mergedPairs);
  if (edits.separatedPairs?.length)
    params.apart = pairsToText(edits.separatedPairs);
  const numbers = Object.entries(edits.toothNumbers ?? {});
  if (numbers.length)
    params.num = pairsToText(numbers.map(([id, fdi]) => [id, String(fdi)]));
  if (edits.missingTeeth?.length) params.miss = edits.missingTeeth.join(',');
  return params;
}

export function editsFromLinkParams(params: URLSearchParams): CaseEdits {
  const edits: CaseEdits = {};
  if (params.get('swap') === '1') edits.swapSides = true;
  const merge = params.get('merge');
  if (merge) edits.mergedPairs = pairsFromText(merge);
  const apart = params.get('apart');
  if (apart) edits.separatedPairs = pairsFromText(apart);
  const numbers = params.get('num');
  if (numbers)
    edits.toothNumbers = Object.fromEntries(
      pairsFromText(numbers)
        .map(([id, fdi]) => [id, Number(fdi)] as const)
        .filter(([, fdi]) => isFdi(fdi)),
    );
  const missing = params.get('miss');
  if (missing)
    edits.missingTeeth = [...new Set(missing.split(',').map(Number).filter(isFdi))];
  return edits;
}

/**
 * Labels of hand-added teeth over a box (tooth k has value k + 1), so they
 * can be read like any other label layer. `masks` holds decoded masks by id.
 */
export function addedTeethRegion(
  teeth: AddedTooth[],
  masks: Map<string, Uint8Array>,
  start: Vec3,
  shape: Vec3,
): Uint16Array {
  const out = new Uint16Array(shape[0] * shape[1] * shape[2]);
  teeth.forEach((tooth, k) => {
    const mask = masks.get(tooth.id);
    if (!mask) return;
    const lo = [0, 1, 2].map((a) => Math.max(start[a], tooth.start[a]));
    const hi = [0, 1, 2].map((a) =>
      Math.min(start[a] + shape[a], tooth.start[a] + tooth.shape[a]),
    );
    if (lo.some((v, a) => v >= hi[a])) return;
    for (let z = lo[2]; z < hi[2]; z++)
      for (let y = lo[1]; y < hi[1]; y++) {
        const src =
          ((z - tooth.start[2]) * tooth.shape[1] + (y - tooth.start[1])) *
          tooth.shape[0];
        const dst = ((z - start[2]) * shape[1] + (y - start[1])) * shape[0];
        for (let x = lo[0]; x < hi[0]; x++)
          if (mask[src + x - tooth.start[0]]) out[dst + x - start[0]] = k + 1;
      }
  });
  return out;
}
