import { LocateFixed, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useTranslation } from "../../i18n";
import type {
  ScanAlignment,
  ScanGrid,
} from "../../lib/registration/alignScans";
import {
  PLANE_AXES,
  linkedScan,
  linkedSlice,
  unionBox,
  type LinkedMode,
  type LinkedPlane,
} from "../../lib/registration/linkedSlice";
import type { Vec3 } from "../../types";
import { cn } from "../../utils/cn";
import { Button } from "../Button";
import { FOCUS_RING } from "../Button.constants";
import { Hint } from "./PanelSection";
import { useFocusTrap } from "./useFocusTrap";
import { overlayScroll } from '../overlayScroll';

const PLANES: LinkedPlane[] = ["axial", "coronal", "sagittal"];
// Swatches for the colour comparison, matching linkedSlice().
const COLOUR_KEY = [
  ["#9ca3af", "same"],
  ["#4ade80", "here"],
  ["#c084fc", "there"],
] as const;
const MODES: LinkedMode[] = ["blend", "squares", "colours"];

export interface LinkedScans {
  fixed: ScanGrid;
  moving: ScanGrid;
  alignment: ScanAlignment;
  /** The other scan's file name. */
  name: string;
}

/**
 * Two scans of the same mouth lined up and shown as one picture, over the
 * area either of them covers. Works from the reduced previews.
 */
export function LinkedScansView({
  scans,
  superiorSign,
  start,
  dims,
  spacing,
  compact,
  onJump,
  onClose,
}: {
  scans: LinkedScans;
  superiorSign: 1 | -1;
  /** Voxel to open on, in this scan's full grid. */
  start: Vec3;
  dims: Vec3;
  spacing: Vec3;
  compact: boolean;
  onJump: (voxel: Vec3) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const { matrix, quality, mirrored } = scans.alignment;
  const fixed = useMemo(() => linkedScan(scans.fixed), [scans.fixed]);
  const moving = useMemo(() => linkedScan(scans.moving), [scans.moving]);
  const box = useMemo(
    () => unionBox(fixed, moving, matrix),
    [fixed, moving, matrix],
  );
  const [at, setAt] = useState<Vec3>(
    () => start.map((v, a) => v * spacing[a]) as Vec3,
  );
  const [mode, setMode] = useState<LinkedMode>("blend");
  const [mix, setMix] = useState(0.5);
  const [plane, setPlane] = useState<LinkedPlane>("axial");

  const voxel = at.map((v, a) => Math.round(v / spacing[a])) as Vec3;
  const inThisScan = voxel.every((v, a) => v >= 0 && v < dims[a]);
  const move = (axis: number, value: number) =>
    setAt((current) => {
      const next = [...current] as Vec3;
      next[axis] = Math.min(box.max[axis], Math.max(box.min[axis], value));
      return next;
    });

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t("dental.linked.title")}
      className="fixed inset-0 z-[60] flex items-stretch justify-center bg-slate-950/80 outline-none backdrop-blur-sm md:items-center md:p-6"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div ref={overlayScroll} className="flex max-h-dvh w-full max-w-6xl flex-col overflow-y-auto border-slate-700 bg-slate-900 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] md:max-h-[92dvh] md:rounded-xl md:border">
        <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
            {t("dental.linked.title")}
          </h2>
          <Button
            variant="quiet"
            size="icon"
            onClick={onClose}
            aria-label={t("dental.linked.close")}
            className="h-11 w-11 text-slate-200 md:h-8 md:w-8"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </header>
        {quality === "doubtful" ? (
          <p
            role="alert"
            className="bg-amber-950/50 px-3 py-2 text-xs text-amber-100"
          >
            {t("dental.linked.doubtful")}
          </p>
        ) : null}
        {compact ? (
          <div
            className="flex gap-1 p-2"
            role="group"
            aria-label={t("dental.linked.plane")}
          >
            {PLANES.map((item) => (
              <Choice
                key={item}
                on={plane === item}
                onClick={() => setPlane(item)}
              >
                {t(`dental.linked.planes.${item}`)}
              </Choice>
            ))}
          </div>
        ) : null}
        <div className={cn("grid gap-1 bg-black", !compact && "grid-cols-3")}>
          {(compact ? [plane] : PLANES).map((item) => {
            const [u, v, w] = PLANE_AXES[item];
            const flip = item !== "axial" && superiorSign === 1;
            return (
              <figure key={item} className="flex min-w-0 flex-col">
                {compact ? null : (
                  <figcaption className="px-2 pt-1 text-[11px] text-slate-400">
                    {t(`dental.linked.planes.${item}`)}
                  </figcaption>
                )}
                <Slice
                  label={t(`dental.linked.planes.${item}`)}
                  options={{
                    fixed,
                    moving,
                    matrix,
                    box,
                    mode,
                    mix,
                    plane: item,
                    at: at[w],
                    mmPerPixel: 0.25,
                    flipRows: flip,
                  }}
                  cross={[
                    (at[u] - box.min[u]) / (box.max[u] - box.min[u]),
                    flip
                      ? (box.max[v] - at[v]) / (box.max[v] - box.min[v])
                      : (at[v] - box.min[v]) / (box.max[v] - box.min[v]),
                  ]}
                  onPick={(x, y) => {
                    move(u, box.min[u] + x * (box.max[u] - box.min[u]));
                    move(
                      v,
                      box.min[v] +
                        (flip ? 1 - y : y) * (box.max[v] - box.min[v]),
                    );
                  }}
                />
                <input
                  type="range"
                  min={box.min[w]}
                  max={box.max[w]}
                  step={0.25}
                  value={at[w]}
                  aria-label={t("dental.linked.slice", {
                    plane: t(`dental.linked.planes.${item}`),
                  })}
                  onChange={(event) => move(w, Number(event.target.value))}
                  className="mx-2 h-8 accent-sky-400 [@media(pointer:coarse)]:h-11"
                />
              </figure>
            );
          })}
        </div>
        <div className="space-y-3 p-3 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex flex-1 gap-1 sm:flex-none"
              role="group"
              aria-label={t("dental.linked.how")}
            >
              {MODES.map((item) => (
                <Choice
                  key={item}
                  on={mode === item}
                  onClick={() => setMode(item)}
                >
                  {t(`dental.linked.modes.${item}`)}
                </Choice>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="touch-target"
              disabled={!inThisScan}
              onClick={() => onJump(voxel)}
            >
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
              {t("dental.linked.jump")}
            </Button>
            <Hint
              more={
                <>
                  <p>{t("dental.linked.about")}</p>
                  <p className="mt-1">{t("dental.linked.squaresHint")}</p>
                </>
              }
            />
          </div>
          {mode === "blend" ? (
            <label className="flex max-w-lg items-center gap-2">
              <span className="shrink-0">{t("dental.linked.thisScan")}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(mix * 100)}
                aria-label={t("dental.linked.mix")}
                onChange={(event) => setMix(Number(event.target.value) / 100)}
                className="h-8 min-w-0 flex-1 accent-sky-400 [@media(pointer:coarse)]:h-11"
              />
              <span className="shrink-0">{t("dental.linked.otherScan")}</span>
            </label>
          ) : mode === "colours" ? (
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {COLOUR_KEY.map(([colour, key]) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ background: colour }}
                    aria-hidden="true"
                  />
                  {t(`dental.linked.colourKey.${key}`)}
                </span>
              ))}
            </p>
          ) : null}
          {mirrored ? (
            <p className="text-amber-100">{t("dental.linked.mirrored")}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "touch-target min-h-8 flex-1 rounded border px-2.5 text-xs sm:flex-none",
        FOCUS_RING,
        on
          ? "border-sky-500 bg-sky-500/15 text-sky-100"
          : "border-slate-700 text-slate-300 hover:bg-slate-800",
      )}
    >
      {children}
    </button>
  );
}

function Slice({
  label,
  options,
  cross,
  onPick,
}: {
  label: string;
  options: Parameters<typeof linkedSlice>[0];
  /** Chosen spot as fractions of the width and height. */
  cross: [number, number];
  onPick: (x: number, y: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { box, plane } = options;
  const [u, v] = PLANE_AXES[plane];
  useEffect(() => {
    const element = canvas.current;
    const frame = requestAnimationFrame(() => {
      const image = linkedSlice(options);
      if (!element) return;
      element.width = image.width;
      element.height = image.height;
      const data = new ImageData(image.width, image.height);
      data.data.set(image.data);
      element.getContext("2d")?.putImageData(data, 0, 0);
      element.dataset.ready = "1";
    });
    return () => cancelAnimationFrame(frame);
    // Every option is a primitive or memoised by the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, Object.values(options));
  const pick = (event: PointerEvent<HTMLElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    onPick(
      (event.clientX - area.left) / area.width,
      (event.clientY - area.top) / area.height,
    );
  };
  return (
    <div className="flex h-[46dvh] items-center justify-center p-1 md:h-[44dvh]">
      <div
        className="relative max-h-full max-w-full cursor-crosshair"
        style={{
          aspectRatio: (box.max[u] - box.min[u]) / (box.max[v] - box.min[v]),
          width: `min(100%, ${(((box.max[u] - box.min[u]) / (box.max[v] - box.min[v])) * 44).toFixed(1)}dvh)`,
        }}
        onPointerDown={pick}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse" && event.buttons === 1) pick(event);
        }}
      >
        <canvas
          ref={canvas}
          role="img"
          aria-label={label}
          data-testid={`linked-${plane}`}
          className="absolute inset-0 h-full w-full"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-amber-300/50"
          style={{ left: `${cross[0] * 100}%` }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-px bg-amber-300/50"
          style={{ top: `${cross[1] * 100}%` }}
        />
      </div>
    </div>
  );
}
