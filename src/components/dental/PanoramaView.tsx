import { Download, LocateFixed, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from '../../i18n';
import type { ToothInstance } from '../../lib/case/types';
import { autoFitArch } from '../../lib/panoramic/archFit';
import { archFromTeeth } from '../../lib/panoramic/archFromTeeth';
import { panoramaWindow } from '../../lib/panoramic/autoWindow';
import { toothCrossSection } from '../../lib/panoramic/crossSection';
import { reformatPanorama } from '../../lib/panoramic/reformatPanorama';
import { resampleArch } from '../../lib/panoramic/spline';
import {
  DEFAULT_PANORAMIC_OPTIONS,
  type PanoramicProjection,
  type PanoramicResult,
} from '../../lib/panoramic/types';
import type { LoadedVolume, SliceWindowLevel, Vec3 } from '../../types';
import { cn } from '../../utils/cn';
import { Button } from '../Button';
import { FOCUS_RING } from '../Button.constants';
import { Hint } from './PanelSection';
import { useFocusTrap } from './useFocusTrap';

const ARCH_STEP = DEFAULT_PANORAMIC_OPTIONS.archStepMm;
const SECTION_WIDTH_MM = 26;
/** Jaw kept above and below the outlined teeth. */
const MARGIN_MM = 14;

function paint(canvas: HTMLCanvasElement | null, image: PanoramicResult | null) {
  if (!canvas || !image?.width) return;
  canvas.width = image.width;
  canvas.height = image.height;
  const data = new ImageData(image.width, image.height);
  data.data.set(image.data);
  canvas.getContext('2d')?.putImageData(data, 0, 0);
}

/** Both jaws point up in the image, whichever way the scan is stored. */
function upright(image: PanoramicResult, superiorSign: 1 | -1) {
  if (superiorSign === 1) return image;
  const row = image.width * 4;
  const data = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y += 1)
    data.set(image.data.subarray(y * row, (y + 1) * row), (image.height - 1 - y) * row);
  return { ...image, data };
}

export interface PanoramaTooth extends ToothInstance {
  /** Number as shown in the viewer (after any side swap). */
  shownFdi: number | null;
  name: string;
}

/**
 * The whole arch unrolled into one picture, like a dental panoramic film,
 * worked out from the scan's reduced preview so it also opens on phones.
 * Tapping a spot shows the slice across the jaw there.
 */
export function PanoramaView({
  volume,
  teeth,
  dims,
  spacing,
  leftSign,
  superiorSign,
  anteriorY,
  cursor,
  windowLevel,
  onClose,
  onJump,
}: {
  /** The reduced preview volume. */
  volume: LoadedVolume;
  teeth: PanoramaTooth[];
  /** Full-resolution grid, which tooth centres and the crosshair use. */
  dims: Vec3;
  spacing: Vec3;
  leftSign: 1 | -1;
  superiorSign: 1 | -1;
  anteriorY: 1 | -1;
  cursor: Vec3;
  windowLevel: SliceWindowLevel;
  onClose: () => void;
  onJump: (voxel: Vec3, toothId?: string) => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const imageRef = useRef<HTMLCanvasElement>(null);
  const crossRef = useRef<HTMLCanvasElement>(null);
  const [depthMm, setDepthMm] = useState(8);
  const [projection, setProjection] = useState<PanoramicProjection>('mean');
  const [showNumbers, setShowNumbers] = useState(true);
  const [image, setImage] = useState<PanoramicResult | null>(null);
  const [error, setError] = useState('');

  const grid = volume.meta.dimensions;
  const step = volume.meta.spacing;
  const listed = useMemo(
    () => teeth.filter((tooth) => tooth.review !== 'rejected'),
    [teeth],
  );
  /** Slices covered, in the preview grid. */
  const [zMin, zMax] = useMemo(() => {
    const last = grid[2] - 1;
    if (!listed.length) return [0, last];
    const low = Math.min(...listed.map((tooth) => tooth.bounds.min[2]));
    const high = Math.max(...listed.map((tooth) => tooth.bounds.max[2]));
    return [
      Math.max(0, Math.round((low * spacing[2] - MARGIN_MM) / step[2])),
      Math.min(last, Math.round((high * spacing[2] + MARGIN_MM) / step[2])),
    ];
  }, [listed, grid, spacing, step]);
  const [curve, fromTeeth] = useMemo(() => {
    const fitted = archFromTeeth(
      listed.map(
        (tooth) => tooth.centroid.map((v, a) => v * spacing[a]) as Vec3,
      ),
      step,
      anteriorY,
    );
    const middle = [Math.round(grid[2] * 0.35), Math.round(grid[2] * 0.65)];
    const found =
      fitted ?? autoFitArch(volume.voxels, grid, middle[0], middle[1]);
    // The patient's right goes on the left of the picture.
    return [
      leftSign === 1
        ? found
        : { controlPoints: [...found.controlPoints].reverse() },
      Boolean(fitted),
    ] as const;
  }, [listed, volume, grid, spacing, step, anteriorY, leftSign]);
  const samples = useMemo(
    () => resampleArch(curve, step, ARCH_STEP).samples,
    [curve, step],
  );

  useEffect(() => {
    let live = true;
    const range = { zMin, zMax, depthMm, projection };
    const grey =
      panoramaWindow(volume.voxels, grid, step, curve, range) ?? windowLevel;
    reformatPanorama(volume, curve, {
      ...DEFAULT_PANORAMIC_OPTIONS,
      ...range,
      window: grey.window,
      level: grey.level,
    }).then(
      (result) => {
        if (!live) return;
        setError(result.width ? '' : t('dental.panorama.failed'));
        setImage(result.width ? upright(result, superiorSign) : null);
      },
      () => live && setError(t('dental.panorama.failed')),
    );
    return () => {
      live = false;
    };
  }, [volume, grid, step, curve, zMin, zMax, depthMm, projection, superiorSign, windowLevel, t]);
  useEffect(() => paint(imageRef.current, image), [image]);

  const columnOf = (x: number, y: number) => {
    let best = 0;
    let least = Infinity;
    samples.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < least) {
        least = d;
        best = i;
      }
    });
    return best;
  };
  const height = zMax - zMin + 1;
  const rowOf = (z: number) => (superiorSign === 1 ? zMax - z : z - zMin);
  /** Chosen spot: column along the arch and slice in the preview grid. */
  const [spot, setSpot] = useState(() => ({
    column: columnOf(cursor[0] * spacing[0], cursor[1] * spacing[1]),
    z: Math.min(zMax, Math.max(zMin, (cursor[2] * spacing[2]) / step[2])),
  }));
  const place = samples[Math.min(spot.column, samples.length - 1)];
  const cross = useMemo(
    () =>
      place
        ? toothCrossSection(
            volume,
            curve,
            [place.x / step[0], place.y / step[1], spot.z],
            { widthMm: SECTION_WIDTH_MM, angleDeg: 0, ...windowLevel },
          )
        : null,
    [volume, curve, place, spot.z, step, windowLevel],
  );
  useEffect(
    () => paint(crossRef.current, cross && upright(cross, superiorSign)),
    [cross, superiorSign],
  );

  const marks = listed
    .map((tooth) => ({
      tooth,
      left: (columnOf(tooth.centroid[0] * spacing[0], tooth.centroid[1] * spacing[1]) + 0.5) / samples.length,
      top: (rowOf((tooth.centroid[2] * spacing[2]) / step[2]) + 0.5) / height,
    }))
    .sort((a, b) => a.left - b.left);
  // Front teeth are narrower than their labels: step a label down when it
  // would cover the one before it.
  for (let i = 0; i < marks.length; i += 1)
    for (let j = 0; j < i; j += 1)
      if (
        marks[i].left - marks[j].left < 0.032 &&
        Math.abs(marks[i].top - marks[j].top) < 0.06
      )
        marks[i].top = marks[j].top + 0.065;
  const pick = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    const row = v * (height - 1);
    setSpot({
      column: Math.round(u * (samples.length - 1)),
      z: superiorSign === 1 ? zMax - row : zMin + row,
    });
  };
  const nudge = (columns: number, slices: number) =>
    setSpot((current) => ({
      column: Math.min(samples.length - 1, Math.max(0, current.column + columns)),
      z: Math.min(zMax, Math.max(zMin, current.z + slices * superiorSign)),
    }));
  const jump = () => {
    if (!place) return;
    const mm = [place.x, place.y, spot.z * step[2]];
    const voxel = mm.map((v, a) =>
      Math.min(dims[a] - 1, Math.max(0, Math.round(v / spacing[a]))),
    ) as Vec3;
    // A tooth is chosen only when the spot really lies on it.
    const near = marks
      .filter(({ tooth }) =>
        voxel[2] >= tooth.bounds.min[2] && voxel[2] <= tooth.bounds.max[2])
      .map((mark) => ({
        id: mark.tooth.id,
        mm: Math.abs(mark.left * samples.length - spot.column) * ARCH_STEP,
      }))
      .sort((a, b) => a.mm - b.mm)[0];
    onJump(voxel, near && near.mm < 4 ? near.id : undefined);
  };
  const save = () => {
    const link = document.createElement('a');
    link.href = imageRef.current?.toDataURL('image/png') ?? '';
    link.download = 'panorama.png';
    link.click();
  };

  const aspect = image
    ? (image.width * image.mmPerPixelX) / (image.height * image.mmPerPixelY)
    : (samples.length * ARCH_STEP) / (height * step[2]);
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('dental.panorama.title')}
      className="fixed inset-0 z-[60] flex items-stretch justify-center bg-slate-950/80 outline-none backdrop-blur-sm md:items-center md:p-6"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="flex max-h-dvh w-full max-w-6xl flex-col overflow-y-auto border-slate-700 bg-slate-900 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] md:max-h-[92dvh] md:rounded-xl md:border">
        <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
            <h2 className="text-sm font-semibold">
              {t('dental.panorama.title')}
            </h2>
            <Hint
              more={
                <>
                  <p>{t('dental.panorama.tapHint')}</p>
                  <p className="mt-1">
                    {fromTeeth ? `${t('dental.panorama.fromTeeth')} ` : null}
                    {t('dental.panorama.about')}
                  </p>
                </>
              }
            />
          </div>
          <Button variant="quiet" size="icon" onClick={onClose} aria-label={t('dental.panorama.close')} className="h-11 w-11 text-slate-200 md:h-8 md:w-8">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </header>
        {error ? (
          <p role="alert" className="px-3 py-2 text-sm text-rose-300">{error}</p>
        ) : null}
        <div className="shrink-0 overflow-x-auto bg-black [scrollbar-width:thin]">
          <div
            role="application"
            aria-label={t('dental.panorama.imageLabel')}
            tabIndex={0}
            onPointerDown={pick}
            onPointerMove={(event) => {
              if (event.pointerType === 'mouse' && event.buttons === 1) pick(event);
            }}
            onKeyDown={(event) => {
              const move = {
                ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 2], ArrowDown: [0, -2],
              }[event.key];
              if (!move) return;
              event.preventDefault();
              nudge(move[0], move[1]);
            }}
            className={cn('relative mx-auto cursor-crosshair', FOCUS_RING)}
            style={{
              aspectRatio: aspect,
              // Wider than a portrait phone, so it scrolls sideways there.
              width: `max(100%, min(${(aspect * 44).toFixed(1)}dvh, 760px))`,
              maxWidth: `${(aspect * 58).toFixed(1)}dvh`,
            }}
          >
            <canvas ref={imageRef} data-testid="panorama-image" data-ready={image ? '1' : '0'} className="absolute inset-0 h-full w-full" />
            <span className="absolute left-2 top-2 text-xs font-semibold text-slate-400" aria-hidden="true">{t('dental.panorama.right')}</span>
            <span className="absolute right-2 top-2 text-xs font-semibold text-slate-400" aria-hidden="true">{t('dental.panorama.left')}</span>
            {showNumbers
              ? marks.map(({ tooth, left, top }) => (
                  <span
                    key={tooth.id}
                    title={tooth.name}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-slate-950/70 px-1 text-[11px] font-semibold text-sky-200"
                    style={{ left: `${left * 100}%`, top: `${top * 100}%` }}
                  >
                    {tooth.shownFdi ?? '?'}
                  </span>
                ))
              : null}
            <span className="pointer-events-none absolute inset-y-0 w-px bg-amber-300/80" style={{ left: `${((spot.column + 0.5) / samples.length) * 100}%` }} aria-hidden="true" />
            <span className="pointer-events-none absolute inset-x-0 h-px bg-amber-300/40" style={{ top: `${((rowOf(spot.z) + 0.5) / height) * 100}%` }} aria-hidden="true" />
          </div>
        </div>
        <div className="grid gap-3 p-3 sm:grid-cols-[auto_1fr]">
          <figure className="flex flex-col items-center gap-1">
            <figcaption className="text-[11px] text-slate-400">
              {t('dental.panorama.cross')}
            </figcaption>
            <div
              className="relative h-56 bg-black"
              style={{ aspectRatio: SECTION_WIDTH_MM / (grid[2] * step[2]) }}
            >
              <canvas ref={crossRef} aria-label={t('dental.panorama.cross')} className="h-full w-full" />
              <span
                className="pointer-events-none absolute inset-x-0 h-px bg-amber-300/60"
                style={{
                  top: `${(superiorSign === 1 ? 1 - spot.z / grid[2] : spot.z / grid[2]) * 100}%`,
                }}
                aria-hidden="true"
              />
            </div>
          </figure>
          <div className="space-y-3 text-xs text-slate-300">
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" className="touch-target" onClick={jump}>
                <LocateFixed className="h-4 w-4" aria-hidden="true" />
                {t('dental.panorama.jump')}
              </Button>
              <Button variant="secondary" size="sm" className="touch-target" onClick={save} disabled={!image}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {t('dental.panorama.save')}
              </Button>
            </div>
            <label className="block max-w-sm">
              <span className="flex justify-between">
                <span>{t('dental.panorama.thickness')}</span>
                <span className="font-mono">{t('dental.units.mm', { value: depthMm * 2 })}</span>
              </span>
              <input type="range" min={1} max={15} value={depthMm} aria-label={t('dental.panorama.thickness')} onChange={(event) => setDepthMm(Number(event.target.value))} className="h-8 w-full accent-sky-400" />
            </label>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <label className="flex min-h-8 items-center gap-2 [@media(pointer:coarse)]:min-h-11">
                <input type="checkbox" className="h-4 w-4 accent-sky-400" checked={projection === 'mip'} onChange={(event) => setProjection(event.target.checked ? 'mip' : 'mean')} />
                {t('dental.panorama.densest')}
              </label>
              {listed.length ? (
                <label className="flex min-h-8 items-center gap-2 [@media(pointer:coarse)]:min-h-11">
                  <input type="checkbox" className="h-4 w-4 accent-sky-400" checked={showNumbers} onChange={(event) => setShowNumbers(event.target.checked)} />
                  {t('dental.panorama.numbers')}
                </label>
              ) : null}
            </div>
            {fromTeeth ? null : (
              <p className="text-[11px] text-slate-400">
                {t('dental.panorama.fromGreys')}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
