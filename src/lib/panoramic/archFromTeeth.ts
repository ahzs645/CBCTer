import type { Vec3 } from '../../types';
import type { ArchCurve } from './types';

const CONTROL_POINTS = 11;
/** How far the curve runs past the last tooth, so the jaw behind it shows. */
const EXTEND_MM = 12;
const MIN_TEETH = 4;

/**
 * Lay the panoramic curve through the teeth themselves.
 *
 * `centresMm` are tooth centres in millimetres in the scan's axial plane; both
 * jaws are used together because one curve has to serve both rows. The teeth
 * are put in order around the arch (or along it, when only one side was
 * scanned) and smoothed, so one displaced tooth cannot bend the curve.
 *
 * Returns null with too few teeth; use `autoFitArch` on the grey values then.
 * Control points are in voxels of a grid with the given spacing, ordered with
 * x increasing.
 */
export function archFromTeeth(
  centresMm: Vec3[],
  spacing: Vec3,
  anteriorY: 1 | -1 = -1,
): ArchCurve | null {
  const points = centresMm.filter((p) => p.every(Number.isFinite));
  if (points.length < MIN_TEETH) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  // A whole arch is wide and reaches back on both sides; a part of one is
  // ordered along its longest direction instead.
  const middle = (x0 + x1) / 2;
  const back = (left: boolean) =>
    points.some(
      (p) =>
        (left ? p[0] > middle : p[0] < middle) &&
        (p[1] - (y0 + y1) / 2) * anteriorY < 0,
    );
  const whole = x1 - x0 > 35 && y1 - y0 > 12 && back(true) && back(false);
  const cy = (anteriorY < 0 ? y1 : y0) - anteriorY * 4;
  const along: (p: Vec3) => number = whole
    ? (p) => Math.atan2((p[1] - cy) * anteriorY, -(p[0] - middle))
    : longest(points);
  const list = points
    .map((p) => ({ at: along(p), x: p[0], y: p[1] }))
    .sort((a, b) => a.at - b.at);
  const first = list[0].at;
  const last = list[list.length - 1].at;
  if (!(last > first)) return null;

  const reach = (last - first) / (whole ? 18 : 5);
  const curve: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < CONTROL_POINTS; i += 1) {
    const at = first + ((last - first) * i) / (CONTROL_POINTS - 1);
    // Local straight-line fit: unlike an average, it does not pull the ends in.
    let w = 0, wt = 0, wtt = 0, wx = 0, wy = 0, wtx = 0, wty = 0;
    for (const p of list) {
      const t = (p.at - at) / reach;
      const k = Math.exp((-t * t) / 2) + 1e-6;
      w += k;
      wt += k * t;
      wtt += k * t * t;
      wx += k * p.x;
      wy += k * p.y;
      wtx += k * t * p.x;
      wty += k * t * p.y;
    }
    const det = w * wtt - wt * wt;
    curve.push(
      det > 1e-6 * w * w
        ? { x: (wtt * wx - wt * wtx) / det, y: (wtt * wy - wt * wty) / det }
        : { x: wx / w, y: wy / w },
    );
  }
  const beyond = (end: { x: number; y: number }, inner: { x: number; y: number }) => {
    const d = Math.hypot(end.x - inner.x, end.y - inner.y) || 1;
    return {
      x: end.x + ((end.x - inner.x) / d) * EXTEND_MM,
      y: end.y + ((end.y - inner.y) / d) * EXTEND_MM,
    };
  };
  const all = [
    beyond(curve[0], curve[1]),
    ...curve,
    beyond(curve[curve.length - 1], curve[curve.length - 2]),
  ];
  if (all[0].x > all[all.length - 1].x) all.reverse();
  return {
    controlPoints: all.map((p) => ({ x: p.x / spacing[0], y: p.y / spacing[1] })),
  };
}

/** Position along the points' longest direction in the axial plane. */
function longest(points: Vec3[]): (p: Vec3) => number {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  let xx = 0, xy = 0, yy = 0;
  for (const p of points) {
    xx += (p[0] - mx) ** 2;
    xy += (p[0] - mx) * (p[1] - my);
    yy += (p[1] - my) ** 2;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  return (p) => (p[0] - mx) * dx + (p[1] - my) * dy;
}
