import {
  Camera,
  Grid3x3,
  Layers3,
  PanelBottomClose,
  PanelBottomOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  SlidersHorizontal,
  Smile,
  Upload,
} from 'lucide-react';
import {
  forwardRef,
  memo,
  type ChangeEvent,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createThreePreview,
  type ThreePreviewInstance,
  type VolumeColormap,
  type VolumeRenderOptions,
  type SurfaceMeshPreview,
  type ObjMeshPreview,
  type ToothLabels,
  type VolumeViewPreset,
} from '../core';
import type { PreparedVolumeFor3D, VolumeCursor } from '../../types';
import type { CropBounds } from '../../domain/types';
import { cn } from '../../utils/cn';
import { Button } from '../../components/Button';
import { Popover } from '../../components/Popover';
import { RangeField } from '../../components/RangeField';
import { Select } from '../../components/Select';
import { Toggle } from '../../components/Toggle';
import { ViewCube } from './ViewCube';
import {
  defaultVolumeViewport3DLabels,
  type VolumeViewport3DLabels,
} from '../labels';

const VIEW_PRESETS: VolumeViewPreset[] = [
  'front',
  'back',
  'left',
  'right',
  'top',
  'bottom',
];

const TOOLBAR =
  'flex items-center gap-0.5 rounded-lg bg-slate-950/75 p-0.5 ring-1 ring-white/10';

/** Fingers get no tooltips, so there the words are shown. */
const TOUCH_TEXT = 'hidden [@media(pointer:coarse)]:inline';

type Preset = 'natural' | 'glass' | 'skin' | 'surface' | 'xray' | 'densest';

const RENDER_PRESETS: Record<Preset, Partial<VolumeRenderOptions>> = {
  natural: { renderStyle: 'lit', look: 'natural' },
  glass: { renderStyle: 'lit', look: 'glass' },
  skin: { renderStyle: 'lit', look: 'skin' },
  surface: { renderStyle: 'iso' },
  xray: { renderStyle: 'xray', climLow: 0.05, climHigh: 0.6 },
  densest: { renderStyle: 'mip', climLow: 0, climHigh: 1 },
};
const presetOf = (options: Partial<VolumeRenderOptions>) =>
  (Object.keys(RENDER_PRESETS) as Preset[]).find(
    (key) =>
      RENDER_PRESETS[key].renderStyle === options.renderStyle &&
      (options.renderStyle !== 'lit' ||
        RENDER_PRESETS[key].look === (options.look ?? 'natural')),
  );

interface VolumeViewport3DProps {
  volume: PreparedVolumeFor3D | null;
  axisViewsVisible?: boolean;
  onAxisViewsVisibleChange?: (visible: boolean) => void;
  sidebarVisible?: boolean;
  onSidebarVisibleChange?: (visible: boolean) => void;
  onDownsampledChange?: (downsampled: boolean) => void;
  /** User-facing strings (English defaults otherwise). */
  labels?: VolumeViewport3DLabels;
  /** Extra classes merged onto the root element. */
  className?: string;
  surfaces?: SurfaceMeshPreview[];
  cropBounds?: CropBounds;
  /** Outlined teeth on this volume's grid; `null` until they are read. */
  teeth?: ToothLabels | null;
  /** Called when tooth colours are switched on, so they can be read then. */
  onWantTeeth?: () => void;
  /** Controls for the top right corner, on the line of the toolbar. */
  actions?: ReactNode;
}

export interface VolumeViewport3DHandle {
  focusCursor: (cursor: VolumeCursor | null) => void;
  /** Imperatively adjust the volume render (e.g. dim it to feature a surface). */
  setRenderOptions: (partial: Partial<VolumeRenderOptions>) => void;
  /** Fit the camera to the loaded surface meshes (e.g. the 3-D face). */
  frameSurfaces: () => void;
}

// Cursor is delivered imperatively (not as a prop) and the component is
// memoized, so scrubbing the crosshair never re-renders this viewport. That
// keeps React from re-serializing the large prepared-volume prop on every
// move (a severe dev-mode slowdown) and avoids needless work.
export const VolumeViewport3D = memo(
  forwardRef<VolumeViewport3DHandle, VolumeViewport3DProps>(
    function VolumeViewport3D(
      {
        volume,
        axisViewsVisible = true,
        onAxisViewsVisibleChange,
        sidebarVisible = true,
        onSidebarVisibleChange,
        onDownsampledChange,
        labels = defaultVolumeViewport3DLabels,
        className,
        surfaces = [],
        cropBounds,
        teeth = null,
        onWantTeeth,
        actions,
      },
      ref,
    ) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const objInputRef = useRef<HTMLInputElement | null>(null);
  const instanceRef = useRef<ThreePreviewInstance | null>(null);
  const cursorRef = useRef<VolumeCursor | null>(null);
  const [error, setError] = useState(false);
  const [contextStatus, setContextStatus] =
    useState<'ok' | 'lost' | 'restored'>('ok');
  const [planesVisible, setPlanesVisible] = useState(false);
  const planesVisibleRef = useRef(planesVisible);
  const [preset, setPreset] = useState<Preset>('natural');
  const [colorTeeth, setColorTeeth] = useState(false);
  const teethRef = useRef(teeth);
  const [threshold, setThreshold] = useState(0.5);
  const [opacity, setOpacity] = useState(1);
  const [colormap, setColormap] = useState<VolumeColormap>('grayscale');
  const [gridVisible, setGridVisible] = useState(false);
  const gridVisibleRef = useRef(gridVisible);
  const surfacesRef = useRef<SurfaceMeshPreview[]>(surfaces);
  const [objMeshes, setObjMeshes] = useState<ObjMeshPreview[]>([]);
  const objMeshesRef = useRef<ObjMeshPreview[]>([]);
  const cropBoundsRef = useRef<CropBounds | undefined>(cropBounds);
  const renderOptsRef = useRef<Partial<VolumeRenderOptions>>(
    RENDER_PRESETS.natural,
  );

  const applyRender = (partial: Partial<VolumeRenderOptions>) => {
    renderOptsRef.current = { ...renderOptsRef.current, ...partial };
    instanceRef.current?.setRenderOptions(partial);
  };

  const applyPreset = (key: string) => {
    const next = { threshold: 0.5, opacity: 1, ...RENDER_PRESETS[key as Preset] };
    setPreset(key as Preset);
    setThreshold(next.threshold);
    setOpacity(next.opacity);
    applyRender(next);
  };
  const toggleTeeth = () => {
    const next = !colorTeeth;
    setColorTeeth(next);
    if (next) onWantTeeth?.();
    // Only the lit looks can carry colours.
    if (next && RENDER_PRESETS[preset].renderStyle !== 'lit') applyPreset('natural');
    applyRender({ colorTeeth: next });
  };

  const downloadSnapshot = () => {
    const url = instanceRef.current?.snapshot();
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cbcter-3d.png';
    link.click();
  };

  // Only what someone can act on: loading, or a lost graphics context.
  const notice = !volume
    ? labels.preparingVolume
    : contextStatus === 'lost'
      ? labels.contextLost
      : null;

  const handleObjImport = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    const objFiles = files.filter((file) =>
      file.name.toLowerCase().endsWith('.obj'),
    );
    if (objFiles.length === 0) return;
    const imported = await Promise.all(
      objFiles.map(async (file) => ({
        id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
        name: file.name,
        obj: await file.text(),
        color: '#9bc3d4',
        visible: true,
      })),
    );
    setObjMeshes((current) => [...current, ...imported]);
  };

  useImperativeHandle(ref, () => ({
    focusCursor: (cursor) => {
      cursorRef.current = cursor;
      instanceRef.current?.focusCursor(cursor);
    },
    setRenderOptions: (partial) => {
      applyRender(partial);
      if (partial.opacity !== undefined) setOpacity(partial.opacity);
      if (partial.threshold !== undefined) setThreshold(partial.threshold);
      if (partial.colormap !== undefined) setColormap(partial.colormap);
      const known = partial.renderStyle && presetOf(partial);
      if (known) setPreset(known);
    },
    frameSurfaces: () => {
      instanceRef.current?.frameSurfaces();
    },
  }), []);

  useEffect(() => {
    planesVisibleRef.current = planesVisible;
    instanceRef.current?.setPlanesVisible(planesVisible);
  }, [planesVisible]);

  useEffect(() => {
    gridVisibleRef.current = gridVisible;
    instanceRef.current?.setGridVisible(gridVisible);
  }, [gridVisible]);

  useEffect(() => {
    surfacesRef.current = surfaces;
    instanceRef.current?.setSurfaceMeshes(surfaces);
  }, [surfaces]);

  useEffect(() => {
    teethRef.current = teeth;
    instanceRef.current?.setTeeth(teeth);
  }, [teeth]);

  useEffect(() => {
    objMeshesRef.current = objMeshes;
    instanceRef.current?.setObjMeshes(objMeshes);
  }, [objMeshes]);

  useEffect(() => {
    cropBoundsRef.current = cropBounds;
    instanceRef.current?.setCropBounds(cropBounds);
  }, [cropBounds]);

  useEffect(() => {
    onDownsampledChange?.(Boolean(volume?.downsampled));
  }, [onDownsampledChange, volume?.downsampled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !volume) {
      setError(false);
      return undefined;
    }

    let cleanup: () => void = () => {};
    let cancelled = false;
    let mounted = false;
    let frame = 0;
    let retryTimer = 0;
    let retryCount = 0;
    let resizeObserver: ResizeObserver | null = null;
    setError(false);

    const scheduleRetry = () => {
      if (cancelled || mounted || retryCount >= 4) return;
      retryCount += 1;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => {
        mount();
        if (!mounted) scheduleRetry();
      }, 120 * retryCount);
    };

    const mount = () => {
      if (cancelled || mounted) return;
      if (host.clientWidth < 32 || host.clientHeight < 32) return;
      mounted = true;
      resizeObserver?.disconnect();
      resizeObserver = null;

      void createThreePreview(host, volume, {
        onContextStatusChange: setContextStatus,
      })
        .then((instance) => {
          if (cancelled) {
            instance.dispose();
            return;
          }

          instanceRef.current = instance;
          instance.focusCursor(cursorRef.current);
          instance.setPlanesVisible(planesVisibleRef.current);
          instance.setGridVisible(gridVisibleRef.current);
          instance.setSurfaceMeshes(surfacesRef.current);
          instance.setObjMeshes(objMeshesRef.current);
          instance.setTeeth(teethRef.current);
          instance.setCropBounds(cropBoundsRef.current);
          instance.setRenderOptions(renderOptsRef.current);
          cleanup = instance.dispose;
        })
        .catch(() => {
          if (cancelled) return;
          mounted = false;
          if (retryCount < 4) {
            scheduleRetry();
            return;
          }
          setError(true);
        });
    };

    frame = window.requestAnimationFrame(() => {
      mount();
      if (mounted || cancelled) return;

      resizeObserver = new ResizeObserver(() => {
        mount();
      });
      resizeObserver.observe(host);
      scheduleRetry();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(retryTimer);
      resizeObserver?.disconnect();
      instanceRef.current = null;
      cleanup();
      setContextStatus('ok');
    };
  }, [volume]);

  const resetButton = (
    <Button
      variant="quiet"
      size="icon"
      aria-label={labels.resetView}
      title={labels.resetView}
      onClick={() => instanceRef.current?.resetView()}
    >
      <RotateCcw className="h-4 w-4" aria-hidden="true" />
    </Button>
  );

  return (
    <div
      className={cn(
        'relative h-full min-h-0 overflow-hidden bg-black',
        className,
      )}
    >
      <div
        ref={hostRef}
        className="absolute inset-0 h-full min-h-0 overflow-hidden"
      />
      <input
        ref={objInputRef}
        type="file"
        accept=".obj"
        multiple
        className="hidden"
        onChange={handleObjImport}
      />
      <div className="absolute inset-0 z-20 pointer-events-none">
        {cropBounds?.enabled ? (
          <div className="absolute left-2 bottom-14 rounded border border-emerald-300/40 bg-slate-950/75 px-2 py-1 text-[11px] text-emerald-100">
            Crop {cropBounds.min.join(',')} to {cropBounds.max.join(',')}
          </div>
        ) : null}
        {/* One row of icons that never wraps or shifts; panels float below. */}
        <div className="@container absolute inset-x-1.5 top-1.5">
          <div className="flex items-start gap-1.5 *:pointer-events-auto">
            <div
              className={cn(TOOLBAR, 'hidden @[25rem]:flex')}
              role="group"
              aria-label={labels.viewFrom}
            >
              {VIEW_PRESETS.map((view) => (
                <Button
                  key={view}
                  variant="quiet"
                  size="icon"
                  aria-label={labels.views[view]}
                  title={`${labels.viewFrom}: ${labels.views[view]}`}
                  onClick={() => instanceRef.current?.setView(view)}
                  className="text-slate-200"
                >
                  <ViewCube face={view} />
                </Button>
              ))}
              {resetButton}
            </div>
            <div className={cn(TOOLBAR, '@[25rem]:hidden')}>
              <Popover
                label={labels.viewFrom}
                icon={<ViewCube face="front" />}
                panelClassName="grid w-56 grid-cols-2 gap-1.5"
              >
                {VIEW_PRESETS.map((view) => (
                  <Button
                    key={view}
                    size="sm"
                    className="justify-start"
                    onClick={() => instanceRef.current?.setView(view)}
                  >
                    <ViewCube face={view} />
                    {labels.views[view]}
                  </Button>
                ))}
              </Popover>
              {resetButton}
            </div>
            <div className={TOOLBAR}>
              <Popover
                label={labels.adjust}
                icon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}
                panelClassName="w-60 space-y-2.5"
              >
                <div
                  className="grid grid-cols-2 gap-1"
                  role="group"
                  aria-label={labels.render}
                >
                  {(Object.keys(RENDER_PRESETS) as Preset[]).map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      pressed={preset === value}
                      className="px-1.5 text-[11px]"
                      onClick={() => applyPreset(value)}
                    >
                      {labels.presets[value]}
                    </Button>
                  ))}
                </div>
                <RangeField
                  label={labels.threshold}
                  min={2}
                  max={98}
                  value={Math.round(threshold * 100)}
                  onChange={(value) => {
                    setThreshold(value / 100);
                    applyRender({ threshold: value / 100 });
                  }}
                />
                <RangeField
                  label={labels.opacity}
                  min={5}
                  max={100}
                  value={Math.round(opacity * 100)}
                  onChange={(value) => {
                    setOpacity(value / 100);
                    applyRender({ opacity: value / 100 });
                  }}
                />
                {/* Always there, so the panel keeps its height. */}
                <Select
                  size="sm"
                  block
                  aria-label={labels.colormap}
                  disabled={RENDER_PRESETS[preset].renderStyle === 'lit'}
                  value={colormap}
                  onChange={(value) => {
                    const next = value as VolumeColormap;
                    setColormap(next);
                    applyRender({ colormap: next });
                  }}
                  options={(
                    Object.keys(labels.colormaps) as VolumeColormap[]
                  ).map((value) => ({
                    value,
                    label: `${labels.colormap}: ${labels.colormaps[value]}`,
                  }))}
                />
                <div className="grid grid-cols-3 gap-1 [@media(pointer:coarse)]:grid-cols-1">
                  <Toggle
                    label={labels.planes}
                    checked={planesVisible}
                    onChange={setPlanesVisible}
                    title={labels.planes}
                  >
                    <Layers3 className="h-4 w-4" aria-hidden="true" />
                    <span className={TOUCH_TEXT}>{labels.planes}</span>
                  </Toggle>
                  <Toggle
                    label={labels.grid}
                    checked={gridVisible}
                    onChange={setGridVisible}
                    title={labels.grid}
                  >
                    <Grid3x3 className="h-4 w-4" aria-hidden="true" />
                    <span className={TOUCH_TEXT}>{labels.grid}</span>
                  </Toggle>
                  <Button
                    size="sm"
                    aria-label={labels.importObj}
                    title={labels.importObj}
                    onClick={() => objInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span className={TOUCH_TEXT}>{labels.importObj}</span>
                  </Button>
                </div>
              </Popover>
              {onWantTeeth ? (
                <Toggle
                  iconOnly
                  variant="quiet"
                  label={labels.colorTeeth}
                  checked={colorTeeth}
                  onChange={toggleTeeth}
                  icon={<Smile className="h-4 w-4" aria-hidden="true" />}
                />
              ) : null}
              <Button
                variant="quiet"
                size="icon"
                aria-label={labels.snapshot}
                title={labels.snapshot}
                onClick={downloadSnapshot}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="ml-auto flex">{actions}</div>
          </div>
        </div>
        {notice ? (
          <div
            role="status"
            className="absolute bottom-2 left-2 rounded bg-slate-950/75 px-2 py-1 text-[11px] text-slate-300 ring-1 ring-white/10"
          >
            {notice}
          </div>
        ) : null}
        <div className="pointer-events-auto absolute inset-x-2 bottom-2 flex flex-wrap items-center justify-center gap-1 sm:inset-x-auto sm:right-2 sm:justify-end">
          {onAxisViewsVisibleChange ? (
          <Button
            variant="overlay"
            size="sm"
            className="min-w-0 flex-1 sm:flex-none"
            onClick={() => onAxisViewsVisibleChange(!axisViewsVisible)}
          >
            {axisViewsVisible ? (
              <PanelBottomClose className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <PanelBottomOpen className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="sm:hidden">
              {axisViewsVisible
                ? labels.axisViews.hideShort
                : labels.axisViews.showShort}
            </span>
            <span className="hidden sm:inline">
              {axisViewsVisible
                ? labels.axisViews.hideLong
                : labels.axisViews.showLong}
            </span>
          </Button>
          ) : null}
          {onSidebarVisibleChange ? (
          <Button
            variant="overlay"
            size="sm"
            className="min-w-0 flex-1 sm:flex-none"
            onClick={() => onSidebarVisibleChange(!sidebarVisible)}
          >
            {sidebarVisible ? (
              <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="sm:hidden">
              {sidebarVisible
                ? labels.sidebar.hideShort
                : labels.sidebar.showShort}
            </span>
            <span className="hidden sm:inline">
              {sidebarVisible
                ? labels.sidebar.hideLong
                : labels.sidebar.showLong}
            </span>
          </Button>
          ) : null}
        </div>
      </div>
      {error ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/85 px-4 text-center text-xs text-slate-400">
          {labels.previewError}
        </div>
      ) : null}
    </div>
  );
    },
  ),
);
