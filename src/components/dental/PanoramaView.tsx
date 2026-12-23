import {
  FileArchive,
  Hash,
  ImageDown,
  Layers,
  ListOrdered,
  LocateFixed,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react';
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
import { numberInRow } from '../../lib/case/toothCorrections';
import { lowerJaw } from '../../lib/dental/lowerJaw';
import { PERMANENT_CHART_ROWS } from '../../lib/dental/toothChart';
import type { LoadedVolume, SliceWindowLevel, Vec3 } from '../../types';
import { cn } from '../../utils/cn';
import { Button } from '../Button';
import { FOCUS_RING } from '../Button.constants';
import { overlayScroll } from '../overlayScroll';
import { Popover } from '../Popover';
import { RangeField } from '../RangeField';
import { Toggle } from '../Toggle';
import { Hint, PanelNotice } from './PanelSection';
import {
  EditLog,
  EmptyPositionControls,
  ToothNumberControls,
  type ToothEditing,
} from './ToothEditor';
import { ToothArchGrid } from './ToothPicker';
import { localToothName } from './toothNames';
import { useFocusTrap } from './useFocusTrap';

const ARCH_STEP = DEFAULT_PANORAMIC_OPTIONS.archStepMm;
/** Jaw kept above and below the outlined teeth, before fitting the window. */
const MARGIN_MM = 14;
const MIN_MARGIN_MM = 6;

/** Size of an element in CSS pixels, settled (not on every resize step). */
function useSize(ref: RefObject<HTMLElement | null>): [number, number] {
  const [size, setSize] = useState<[number, number]>([0, 0]);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setSize([node.clientWidth, node.clientHeight]);
    measure();
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 120);
    });
    observer.observe(node);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [ref]);
  return size;
}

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
 * Tapping a spot shows the slice across the jaw there; tapping a tooth or a
 * position in the chart lets its number, its parts or a gap be put right.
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
  wide,
  swapSides,
  editing,
  onExport,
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
  /** Room for the picture and its details side by side. */
  wide: boolean;
  swapSides: boolean;
  editing: ToothEditing;
  /** Open the export of the scan with these corrections. */
  onExport: () => void;
  onClose: () => void;
  onJump: (voxel: Vec3, toothId?: string) => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const imageRef = useRef<HTMLCanvasElement>(null);
  const crossRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const crossBoxRef = useRef<HTMLDivElement>(null);
  const [frameWidth, frameHeight] = useSize(frameRef);
  const [crossWidth, crossHeight] = useSize(crossBoxRef);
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

  // Slices covered, in the preview grid. Beside its details the picture takes
  // the shape of the space it has, by showing more or less jaw around the teeth.
  const [zMin, zMax] = useMemo(() => {
    const last = grid[2] - 1;
    if (!listed.length) return [0, last];
    const low = Math.min(...listed.map((tooth) => tooth.bounds.min[2])) * spacing[2];
    const high = Math.max(...listed.map((tooth) => tooth.bounds.max[2])) * spacing[2];
    const fitting =
      wide && frameWidth && frameHeight
        ? (samples.length * ARCH_STEP * frameHeight) / frameWidth
        : high - low + 2 * MARGIN_MM;
    const top = last * step[2];
    const span = Math.min(top, Math.max(high - low + 2 * MIN_MARGIN_MM, fitting));
    const start = Math.min(top - span, Math.max(0, (low + high - span) / 2));
    return [
      Math.max(0, Math.round(start / step[2])),
      Math.min(last, Math.round((start + span) / step[2])),
    ];
  }, [listed, grid, spacing, step, samples, wide, frameWidth, frameHeight]);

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
  // As wide as its box allows, from the tongue to the lip.
  const sectionHeight = grid[2] * step[2];
  const sectionWidth = crossHeight
    ? Math.min(60, Math.max(22, (sectionHeight * crossWidth) / crossHeight))
    : 26;
  const cross = useMemo(
    () =>
      place
        ? toothCrossSection(
            volume,
            curve,
            [place.x / step[0], place.y / step[1], spot.z],
            { widthMm: sectionWidth, angleDeg: 0, ...windowLevel },
          )
        : null,
    [volume, curve, place, spot.z, step, windowLevel, sectionWidth],
  );
  useEffect(
    () => paint(crossRef.current, cross && upright(cross, superiorSign)),
    [cross, superiorSign],
  );

  const aspect = image
    ? (image.width * image.mmPerPixelX) / (image.height * image.mmPerPixelY)
    : (samples.length * ARCH_STEP) / (height * step[2]);
  const pictureWidth = wide
    ? Math.min(frameWidth, frameHeight * aspect)
    : Math.max(frameWidth, frameHeight * aspect);
  const pictureHeight = pictureWidth / aspect || 1;
  // Smaller numbers where 16 of them share a phone's width.
  const small = pictureWidth < 640;
  const [labelWidth, labelHeight] = small ? [19, 17] : [25, 22];
  const spotOf = (tooth: PanoramaTooth) => ({
    column: columnOf(tooth.centroid[0] * spacing[0], tooth.centroid[1] * spacing[1]),
    z: (tooth.centroid[2] * spacing[2]) / step[2],
  });
  const marks = listed
    .map((tooth) => {
      const { column, z } = spotOf(tooth);
      return {
        tooth,
        column,
        left: (column + 0.5) / samples.length,
        top: (rowOf(z) + 0.5) / height,
      };
    })
    .sort((a, b) => a.left - b.left);
  // Front teeth are narrower than their labels: step a label down when it
  // would cover the one before it.
  for (let i = 0; i < marks.length; i += 1)
    for (let j = 0; j < i; j += 1)
      if (
        (marks[i].left - marks[j].left) * pictureWidth < labelWidth + 2 &&
        Math.abs(marks[i].top - marks[j].top) * pictureHeight < labelHeight
      )
        marks[i].top = marks[j].top + (labelHeight + 1) / pictureHeight;

  /** The chosen tooth, or position without an outline. */
  const [chosen, setChosen] = useState<{ id: string } | { fdi: number } | null>(null);
  const chosenTooth =
    chosen && 'id' in chosen
      ? listed.find((tooth) => tooth.id === chosen.id)
      : chosen
        ? listed.find((tooth) => tooth.shownFdi === chosen.fdi)
        : undefined;
  const chosenGap = chosen && 'fdi' in chosen && !chosenTooth ? chosen.fdi : null;
  const chooseTooth = (tooth: PanoramaTooth) => {
    setChosen({ id: tooth.id });
    const { column, z } = spotOf(tooth);
    setSpot({ column, z: Math.min(zMax, Math.max(zMin, z)) });
  };
  // Numbers for the unnumbered teeth of the same jaw as the chosen one.
  const inRow = (() => {
    if (!chosenTooth?.shownFdi) return {};
    const lower = lowerJaw(listed, spacing[2] * superiorSign);
    const jaw = marks
      .map((mark) => mark.tooth)
      .filter((tooth) => lower.has(tooth.id) === lower.has(chosenTooth.id));
    if (jaw.every((tooth) => tooth.shownFdi)) return {};
    const row = Object.values(PERMANENT_CHART_ROWS).find((r) =>
      r.includes(chosenTooth.shownFdi!),
    );
    return row
      ? numberInRow(
          jaw.map((tooth) => ({ id: tooth.id, fdi: tooth.shownFdi })),
          row,
          editing.missing,
        )
      : {};
  })();
  /** Where an absent tooth would be: between its neighbours in the row. */
  const gapAt = (fdi: number) => {
    const row = Object.values(PERMANENT_CHART_ROWS).find((r) => r.includes(fdi));
    if (!row) return null;
    const at = row.indexOf(fdi);
    const known = marks.flatMap((mark) => {
      const k = mark.tooth.shownFdi ? row.indexOf(mark.tooth.shownFdi) : -1;
      return k < 0 ? [] : [{ k, column: mark.column, top: mark.top }];
    });
    const before = known.filter(({ k }) => k < at).sort((a, b) => b.k - a.k)[0];
    const after = known.filter(({ k }) => k > at).sort((a, b) => a.k - b.k)[0];
    if (!before && !after) return null;
    const spread = 8 / ARCH_STEP;
    const share = before && after ? (at - before.k) / (after.k - before.k) : 0;
    const column =
      before && after
        ? before.column + (after.column - before.column) * share
        : before
          ? before.column + (at - before.k) * spread
          : after.column - (after.k - at) * spread;
    const top =
      before && after
        ? before.top + (after.top - before.top) * share
        : (before ?? after).top;
    return {
      column: Math.min(samples.length - 1, Math.max(0, Math.round(column))),
      top,
    };
  };
  const chooseGap = (fdi: number) => {
    setChosen({ fdi });
    const at = gapAt(fdi);
    if (!at) return;
    const row = at.top * height - 0.5;
    setSpot({ column: at.column, z: superiorSign === 1 ? zMax - row : zMin + row });
  };
  const gaps = [...new Set([...editing.missing, ...(chosenGap ? [chosenGap] : [])])]
    .flatMap((fdi) => {
      const at = gapAt(fdi);
      return at ? [{ fdi, ...at }] : [];
    });
  /** The tooth the spot really lies on. */
  const toothAt = (column: number, z: number) => {
    const slice = (z * step[2]) / spacing[2];
    return marks
      .filter(
        ({ tooth }) => slice >= tooth.bounds.min[2] && slice <= tooth.bounds.max[2],
      )
      .map((mark) => ({
        tooth: mark.tooth,
        mm: Math.abs(mark.column - column) * ARCH_STEP,
      }))
      .filter(({ mm }) => mm < 4)
      .sort((a, b) => a.mm - b.mm)[0]?.tooth;
  };
  const pick = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    const row = v * (height - 1);
    const next = {
      column: Math.round(u * (samples.length - 1)),
      z: superiorSign === 1 ? zMax - row : zMin + row,
    };
    setSpot(next);
    const tooth = toothAt(next.column, next.z);
    setChosen(tooth ? { id: tooth.id } : null);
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
    onJump(voxel, toothAt(spot.column, spot.z)?.id);
  };
  const save = () => {
    const link = document.createElement('a');
    link.href = imageRef.current?.toDataURL('image/png') ?? '';
    link.download = 'panorama.png';
    link.click();
  };

  const used = new Set(listed.map((tooth) => tooth.shownFdi));
  const label = cn(
    'absolute -translate-x-1/2 -translate-y-1/2 rounded text-center font-semibold transition',
    small
      ? 'min-w-[19px] px-0.5 text-[10px] leading-4'
      : 'touch-target min-w-6 px-1 text-[11px] leading-5',
  );

  const picture = (
    <div
      ref={frameRef}
      className={cn(
        'relative bg-black',
        wide ? 'min-h-0 flex-1 overflow-hidden' : 'h-[42dvh] shrink-0',
      )}
    >
      <div
        ref={overlayScroll}
        className={cn(
          'absolute inset-0',
          wide ? 'flex items-center justify-center overflow-hidden' : 'overflow-x-auto overflow-y-hidden',
        )}
      >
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
          className={cn('relative shrink-0 cursor-crosshair', FOCUS_RING)}
          style={{ width: pictureWidth, height: pictureHeight }}
        >
          <canvas ref={imageRef} data-testid="panorama-image" data-ready={image ? '1' : '0'} className="absolute inset-0 h-full w-full" />
          <span className="absolute left-2 top-2 text-xs font-semibold text-slate-400" aria-hidden="true">{t('dental.panorama.right')}</span>
          <span className="absolute right-2 top-2 text-xs font-semibold text-slate-400" aria-hidden="true">{t('dental.panorama.left')}</span>
          <span className="pointer-events-none absolute inset-y-0 w-px bg-amber-300/80" style={{ left: `${((spot.column + 0.5) / samples.length) * 100}%` }} aria-hidden="true" />
          <span className="pointer-events-none absolute inset-x-0 h-px bg-amber-300/40" style={{ top: `${((rowOf(spot.z) + 0.5) / height) * 100}%` }} aria-hidden="true" />
          {showNumbers
            ? marks.map(({ tooth, left, top }) => (
                <button
                  key={tooth.id}
                  type="button"
                  title={tooth.name}
                  aria-pressed={chosenTooth?.id === tooth.id}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => chooseTooth(tooth)}
                  className={cn(
                    label,
                    FOCUS_RING,
                    chosenTooth?.id === tooth.id
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-slate-950/70 text-sky-200 hover:bg-slate-800',
                  )}
                  style={{ left: `${left * 100}%`, top: `${top * 100}%` }}
                >
                  {tooth.shownFdi ?? '?'}
                </button>
              ))
            : null}
          {showNumbers
            ? gaps.map(({ fdi, column, top }) => (
                <button
                  key={fdi}
                  type="button"
                  title={
                    editing.missing.includes(fdi)
                      ? t('dental.picker.missing', { fdi, name: localToothName(t, fdi) })
                      : t('dental.picker.noOutline', { fdi, name: localToothName(t, fdi) })
                  }
                  aria-pressed={chosenGap === fdi}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => chooseGap(fdi)}
                  className={cn(
                    label,
                    FOCUS_RING,
                    'border border-dashed',
                    chosenGap === fdi
                      ? 'border-sky-300 bg-sky-950 text-sky-100'
                      : 'border-slate-400/70 bg-slate-950/70 text-slate-300',
                    editing.missing.includes(fdi) && 'line-through decoration-rose-400',
                  )}
                  style={{
                    left: `${((column + 0.5) / samples.length) * 100}%`,
                    top: `${top * 100}%`,
                  }}
                >
                  {fdi}
                </button>
              ))
            : null}
        </div>
      </div>
    </div>
  );
  const chart = (
    <div className="shrink-0 space-y-2 border-t border-slate-800 px-3 py-2">
      {editing.onSwapSides ? (
        <PanelNotice
          alert
          more={t('dental.teethPanel.mirrored')}
          action={
            <Button
              variant="secondary"
              size="xs"
              aria-label={t('dental.review.swap')}
              onClick={editing.onSwapSides}
            >
              {t('dental.teethPanel.swapShort')}
            </Button>
          }
        >
          {t('dental.teethPanel.mirroredShort')}
        </PanelNotice>
      ) : null}
      <ToothArchGrid
        teeth={listed}
        selectedIds={chosenTooth ? [chosenTooth.id] : []}
        focusId={null}
        swapSides={swapSides}
        touch={!wide}
        missing={editing.missing}
        activeEmpty={chosenGap}
        fullChart
        onEmpty={chooseGap}
        onSelect={(id) => {
          const tooth = listed.find((item) => item.id === id);
          if (tooth) chooseTooth(tooth);
        }}
      />
    </div>
  );
  const position = (
    <div className="flex h-11 shrink-0 items-center gap-1.5 border-t border-slate-800 px-3">
      {chosenTooth ? (
        <>
          <span className="min-w-0 flex-1 truncate text-sm text-slate-100" title={chosenTooth.name} aria-live="polite">
            {chosenTooth.name}
          </span>
          <ToothNumberControls tooth={chosenTooth} used={used} editing={editing} />
          {Object.keys(inRow).length ? (
            <Button
              size="icon"
              aria-label={t('dental.edit.sequence')}
              title={t('dental.edit.sequence')}
              onClick={() => editing.onNumberMany(inRow)}
            >
              <ListOrdered className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
        </>
      ) : chosenGap ? (
        <EmptyPositionControls fdi={chosenGap} editing={editing} />
      ) : (
        <span className="text-xs text-slate-400">{t('dental.edit.choose')}</span>
      )}
    </div>
  );
  const crossSection = (
    <figure className={cn('relative bg-black', wide ? 'min-h-40 flex-1' : 'h-64 shrink-0 border-t border-slate-800')}>
      <div ref={crossBoxRef} className="absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="relative h-full" style={{ aspectRatio: sectionWidth / sectionHeight }}>
          <canvas ref={crossRef} aria-label={t('dental.panorama.cross')} className="h-full w-full" />
          <span
            className="pointer-events-none absolute inset-x-0 h-px bg-amber-300/60"
            style={{
              top: `${(superiorSign === 1 ? 1 - spot.z / grid[2] : spot.z / grid[2]) * 100}%`,
            }}
            aria-hidden="true"
          />
        </div>
      </div>
      <figcaption className="absolute left-2 top-1.5 rounded bg-slate-950/70 px-1 text-[11px] text-slate-300">
        {t('dental.panorama.cross')}
      </figcaption>
      <Button
        variant="overlay"
        size="icon"
        className="absolute right-1.5 top-1.5"
        aria-label={t('dental.panorama.jump')}
        title={t('dental.panorama.jump')}
        onClick={jump}
      >
        <LocateFixed className="h-4 w-4" aria-hidden="true" />
      </Button>
    </figure>
  );
  const changes = (
    // A fixed height beside the picture, so a new entry moves nothing.
    <section
      className={cn(
        'flex shrink-0 flex-col border-t border-slate-800 px-3 py-2',
        wide && 'h-56',
      )}
    >
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        {t('dental.log.title')}
      </h3>
      <EditLog editing={editing} className="flex-1" />
    </section>
  );

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('dental.panorama.title')}
      className="fixed inset-0 z-[60] flex flex-col bg-slate-950 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-slate-100 outline-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <header className="relative z-20 flex h-11 shrink-0 items-center gap-1 border-b border-slate-800 px-2 pl-3">
        <h2 className="text-sm font-semibold">{t('dental.panorama.title')}</h2>
        <Hint
          floating
          more={
            <>
              <p>{t('dental.panorama.tapHint')}</p>
              <p className="mt-1">
                {fromTeeth
                  ? t('dental.panorama.fromTeeth')
                  : t('dental.panorama.fromGreys')}{' '}
                {t('dental.panorama.about')}
              </p>
            </>
          }
        />
        <div className="ml-auto flex items-center gap-0.5" role="toolbar" aria-label={t('dental.toolbar.tools')}>
          {listed.length ? (
            <Toggle
              iconOnly
              variant="quiet"
              label={t('dental.panorama.numbers')}
              checked={showNumbers}
              onChange={setShowNumbers}
              icon={<Hash className="h-4 w-4" aria-hidden="true" />}
            />
          ) : null}
          <Toggle
            iconOnly
            variant="quiet"
            label={t('dental.panorama.densest')}
            checked={projection === 'mip'}
            onChange={(on) => setProjection(on ? 'mip' : 'mean')}
            icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
          />
          <Popover
            align="right"
            label={t('dental.panorama.thickness')}
            icon={<Layers className="h-4 w-4" aria-hidden="true" />}
            panelClassName="w-56"
          >
            <RangeField
              label={t('dental.panorama.thicknessMm')}
              aria-label={t('dental.panorama.thickness')}
              min={2}
              max={30}
              step={2}
              value={depthMm * 2}
              onChange={(value) => setDepthMm(value / 2)}
            />
          </Popover>
          <span className="mx-1 h-5 w-px bg-slate-800" aria-hidden="true" />
          <Button variant="quiet" size="icon" aria-label={t('dental.edit.undo')} title={t('dental.edit.undo')} disabled={!editing.canUndo} onClick={editing.onUndo}>
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="quiet" size="icon" aria-label={t('dental.panorama.save')} title={t('dental.panorama.save')} disabled={!image} onClick={save}>
            <ImageDown className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="quiet" size="icon" aria-label={t('dental.toolbar.exportPackage')} title={t('dental.toolbar.exportPackage')} onClick={onExport}>
            <FileArchive className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="mx-1 h-5 w-px bg-slate-800" aria-hidden="true" />
          <Button variant="quiet" size="icon" onClick={onClose} aria-label={t('dental.panorama.close')} title={t('dental.panorama.close')} className="text-slate-200">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </header>
      {error ? (
        <p role="alert" className="px-3 py-2 text-sm text-rose-300">{error}</p>
      ) : null}
      {wide ? (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {picture}
            {chart}
          </div>
          <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800 xl:w-96">
            {crossSection}
            {position}
            {changes}
          </aside>
        </div>
      ) : (
        <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto">
          {picture}
          {position}
          {chart}
          {crossSection}
          {changes}
        </div>
      )}
    </div>
  );
}
