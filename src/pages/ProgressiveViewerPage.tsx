import { useEmbeddedHost } from '../app/sources/embeddedHost';
import { sendVersionToHost } from '../app/sources/hostSave';
import {
  initialStreamState,
  saveStreamVersion,
} from '../lib/project/scanLibrary';
import {
  entryCandidate,
  groupCandidates,
  libraryCandidates,
} from '../app/exportCandidates';
import type { StudyState } from '../domain/types';
import { exportScans } from '../lib/import/exportScans';
import { scanPackageFileName } from '../lib/import/scanPackage';
import {
  ExportPackageDialog,
  type ScanExportOptions,
} from '../components/dental/ExportPackageDialog';
import { RoundedNote, ScanSwitcher } from '../components/dental/ScanSwitcher';
import {
  Bone,
  Box,
  ChevronLeft,
  ChevronRight,
  Copy,
  Expand,
  FileArchive,
  FileText,
  Focus,
  LogOut,
  ScanLine,
  Smartphone,
  SlidersHorizontal,
  SunMoon,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ViewerApp } from '../app/useViewerApp';
import { useCompactViewerLayout } from '../app/viewer-layout';
import {
  useAxisViewportLabels,
  useVolumeViewport3DLabels,
  appViewerTheme,
} from '../app/viewer-i18n';
import { useTiltScroll } from '../app/useTiltScroll';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { buildShareLink } from '../app/shareLink';
import { formatSpacing } from '../app/helpers';
import { Button } from '../components/Button';
import { RangeField } from '../components/RangeField';
import { DentalToolbar } from '../components/dental/DentalToolbar';
import {
  BottomSheet,
  MobileActionButton,
  MobileDock,
  MobileTopBar,
  type MobileSheet,
  type MobileView,
} from '../components/dental/MobileChrome';
import {
  ToothArchGrid,
  ToothGroupChips,
  ToothModelExportForm,
  ToothShowControl,
  type ToothModelRequest,
  type ToothShowMode,
} from '../components/dental/ToothPicker';
import { ViewerStatusBar } from '../components/dental/ViewerStatusBar';
import {
  DENTAL_TOOLS,
  MEASURE_TOOLS,
  measureModeForTool,
  type DentalLayout,
} from '../components/dental/tools';
import { createStudyMeasurement } from '../domain/studyState';
import type { StudyMeasurement, StudyTool } from '../domain/types';
import { useTranslation } from '../i18n';
import {
  buildToothModelZip,
  type ToothCropReader,
} from '../lib/case/toothExport';
import { exportBudgetBytes, planToothExport } from '../lib/case/exportBudget';
import {
  addedTeethRegion,
  caseKey,
  editsFromLinkParams,
  editsToLinkParams,
  hasEdits,
  loadCaseEdits,
  saveCaseEdits,
  type AddedTooth,
  type CaseEdits,
  MAX_LOG,
  type EditAction,
  type EditEntry,
} from '../lib/case/caseEdits';
import { decodeMask, encodeMask } from '../lib/dental/growTooth';
import { AddToothPanel } from '../components/dental/AddToothPanel';
import { PanelNotice, PanelSection } from '../components/dental/PanelSection';
import {
  ScanComparePanel,
  type ToothDensity,
} from '../components/dental/ScanComparePanel';
import { compareInWorker } from '../lib/dental/compareClient';
import type { ScanComparison, ToothCloud } from '../lib/dental/compareScans';
import {
  archOrder,
  buildIsolatedVolume,
  fdiArch,
  crownDirectionFor,
  mirrorFdi,
  numberingLooksMirrored,
  findSplitTeeth,
  mergeTeethView,
  toothValues,
  selectionBounds,
  teethInGroup,
} from '../lib/case/toothSelection';
import type { ToothInstance } from '../lib/case/types';
import {
  canalSliceMarks,
  voxelToAxisPoint,
  type CanalVolumeRead,
} from '../lib/dental/canal';
import { compute } from '../lib/dental/computeClient';
import {
  drawCanalMarks,
  drawDots,
  overlaySize,
} from '../lib/dental/overlayDraw';
import type { DarkArea } from '../lib/dental/toothFocus';
import { buildDentalReportHtml } from '../lib/dental/report';
import { downloadText } from '../lib/dental/snapshot';
import { CanalPanel, type CanalSide } from '../components/dental/CanalPanel';
import { LayerList } from '../components/dental/LayerList';
import { localToothLabel, localToothName } from '../components/dental/toothNames';
import {
  LinkedScansView,
  type LinkedScans,
} from '../components/dental/LinkedScansView';
import { PanoramaView } from '../components/dental/PanoramaView';
import { loadVolumeFromFolder } from '../lib/import/load-volume';
import { downsampleVolumeHalf } from '../lib/import/scanPackage';
import { alignScansInWorker } from '../lib/registration/alignClient';
import {
  invertPose,
  movePoint,
  type ScanGrid,
} from '../lib/registration/alignScans';
import {
  linkedScan,
  placePoints,
  sharedPoints,
} from '../lib/registration/linkedSlice';
import { ToothFocusView } from '../components/dental/ToothFocusView';
import {
  alignInWorker,
  crownTargetPoints,
  meshPointsNearSlice,
  type IntraoralFit,
} from '../lib/ios/fuseIntraoral';
import {
  computeDentalWindowPresets,
  type DentalWindowPresetId,
} from '../lib/dental/windowPresets';
import { ChunkedSession } from '../lib/import/chunked/session';
import { extractLabelmapOverlayImage } from '../lib/segmentation/maskOperations';
import { axisPointToVoxel } from '../lib/segmentation/paintBrush';
import { looksCalibrated, scanStats } from '../lib/segmentation/scanWindow';
import { displaySample, displayVoxels } from '../lib/volume/native';
import {
  ScanFolderSourceKind,
  type ScanFolderEntry,
  VolumeAxis,
  type LoadedVolume,
  type PreparedVolumeFor3D,
  type SliceImage,
  type SliceWindowLevel,
  type Vec3,
  type ViewerSlices,
  type VolumeCursor,
} from '../types';
import { cn } from '../utils/cn';
import {
  AxisViewportGrid,
  PaneSizeButton,
  VolumeViewport3D,
  type AxisViewportPaneId,
} from '../viewer';
import {
  planeRegion,
  renderNativePlane,
  renderPreviewPlane,
} from '../viewer/progressiveSlices';
import type { SliceMeasurementShape } from '../viewer/react/MeasurementOverlay';
import { overlayScroll } from '../components/overlayScroll';
import { Toggle } from '../components/Toggle';
import {
  EditLog,
  EmptyPositionControls,
  ToothNumberControls,
  type ToothEditing,
} from '../components/dental/ToothEditor';
import {
  chartMissing,
  hasPair,
  joinedIds,
  pairsToJoin,
  renumberTooth,
  withoutPair,
} from '../lib/case/toothCorrections';

// The 3D library is large; load it when the model is first opened.
const TeethModelView = lazy(
  () => import('../components/dental/TeethModelView'),
);

export interface StreamingViewState {
  cursor: VolumeCursor;
  windowLevel: SliceWindowLevel;
  zoom: number;
  axis: VolumeAxis;
  invert: boolean;
  selectedIds: string[];
  multi: boolean;
  showMode: ToothShowMode;
  bone: boolean;
  /** Corrections made while streaming, baked in by the full editor. */
  edits?: CaseEdits;
}

function downloadBlob(data: Uint8Array | Blob, name: string) {
  const url = URL.createObjectURL(
    data instanceof Blob
      ? data
      : new Blob([data as Uint8Array<ArrayBuffer>], {
          type: 'application/zip',
        }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Label layer id of teeth outlined by hand in this viewer. */
const ADDED_GROUP = 'added-teeth';

/** A segment group for the hand-added teeth layer (value k + 1 each). */
function addedGroup(teeth: AddedTooth[]) {
  const now = 0;
  return {
    id: ADDED_GROUP,
    studyId: '',
    imageId: '',
    name: 'Teeth added by hand',
    visible: true,
    opacity: 0.55,
    segments: teeth.map((tooth, k) => ({
      id: tooth.id,
      value: k + 1,
      name: tooth.fdi ? `Tooth ${tooth.fdi}` : 'Added tooth',
      color: '#34d399',
      opacity: 0.55,
      visible: true,
      locked: false,
      createdAt: now,
      updatedAt: now,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

/** The tooth the viewer opens on: a front tooth, else one mid-arch. */
function openingTooth(teeth: ToothInstance[]): ToothInstance | undefined {
  const shown = teeth.filter((tooth) => tooth.review !== 'rejected');
  return (
    [11, 21, 41, 31]
      .map((fdi) => shown.find((tooth) => tooth.fdi === fdi))
      .find(Boolean) ??
    [...shown].sort((a, b) => a.centroid[0] - b.centroid[0])[shown.length >> 1]
  );
}

function cropVoxels(voxels: Int16Array, dims: Vec3, start: Vec3, shape: Vec3) {
  const out = new Int16Array(shape[0] * shape[1] * shape[2]);
  for (let z = 0, to = 0; z < shape[2]; z += 1)
    for (let y = 0; y < shape[1]; y += 1, to += shape[0]) {
      const from =
        ((start[2] + z) * dims[1] + start[1] + y) * dims[0] + start[0];
      out.set(voxels.subarray(from, from + shape[0]), to);
    }
  return out;
}

/** For teeth whose layer has no colour of its own. */
const TOOTH_HUES = ['#7dd3fc', '#fca5a5', '#86efac', '#fcd34d', '#c4b5fd', '#f9a8d4', '#5eead4', '#fdba74'];

const indexKey = (a: VolumeAxis) =>
  a === VolumeAxis.Axial ? 'z' : a === VolumeAxis.Coronal ? 'y' : 'x';

/**
 * The viewer for streamed scan packages: what phones and anyone opening a
 * shared case see. It reads only the slices on screen, and uses the same
 * toolbar, status bar, phone dock and sheets as the full viewer. Teeth can be
 * picked from an arch grid, isolated in slices and in a full-resolution 3D
 * crop, and exported as STL, all without loading the whole volume.
 */
export default function ProgressiveViewerPage({
  app,
  session,
  onLoadFullMeasurements,
}: {
  app: ViewerApp;
  session: ChunkedSession;
  onLoadFullMeasurements: (
    records: StudyMeasurement[],
    view: StreamingViewState,
  ) => void;
}) {
  const { t } = useTranslation();
  const compact = useCompactViewerLayout();
  const m = session.manifest,
    dimensions = m.volume.dimensions,
    spacing = m.volume.spacing;
  const caseState = useMemo(() => initialStreamState(session), [session]);
  const savedLibrary = 'blob' in session.source ? session.source.library : undefined;
  const savedEdits = savedLibrary ? savedLibrary.edits : session.caseMetadata?.edits;
  // Corrections to this read-only case: saved on this device per scan, and
  // the numbering swap and merges also travel in share links.
  const originalKey = caseKey(m.volume.sha256, m.name);
  const editsKey = session.caseMetadata
    ? originalKey + ':' + session.caseMetadata.manifest.studySha256
    : originalKey;
  const linkEdits = useMemo(
    () =>
      app.sharedEdits
        ? editsFromLinkParams(new URLSearchParams(app.sharedEdits))
        : null,
    [app.sharedEdits],
  );
  // Teeth the model missed, outlined by hand (plus one being outlined now).
  const [addedTeeth, setAddedTeeth] = useState<AddedTooth[]>(savedEdits?.addedTeeth ?? []);
  const [draftTooth, setDraftTooth] = useState<
    (AddedTooth & { seed: Vec3; level: number; leaked: boolean }) | null
  >(null);
  const shownAdded = useMemo(
    () => (draftTooth ? [...addedTeeth, draftTooth] : addedTeeth),
    [addedTeeth, draftTooth],
  );
  const addedMasks = useMemo(
    () =>
      new Map(
        shownAdded.map((tooth) => [
          tooth.id,
          decodeMask(tooth.runs, tooth.shape[0] * tooth.shape[1] * tooth.shape[2]),
        ]),
      ),
    [shownAdded],
  );
  /** Labels of one layer in a box; hand-added teeth form their own layer. */
  const labelRegion = useCallback(
    async (
      groupId: string,
      start: Vec3,
      shape: Vec3,
      signal?: AbortSignal,
    ): Promise<Uint16Array> =>
      groupId === ADDED_GROUP
        ? addedTeethRegion(shownAdded, addedMasks, start, shape)
        : ((await session.analysisRegion(
            groupId,
            start,
            shape,
            signal,
          )) as Uint16Array),
    [session, shownAdded, addedMasks],
  );
  // Taken over from another scan of the same mouth (see compareWith).
  const [toothNumbers, setToothNumbers] = useState<Record<string, number>>(
    linkEdits?.toothNumbers ?? savedEdits?.toothNumbers ?? {},
  );
  const [mirroredScan, setMirroredScan] = useState(
    savedEdits?.mirroredScan ?? false,
  );
  const rawTeeth = useMemo<ToothInstance[]>(
    () => [
      ...(caseState.toothInstances ?? []).map((tooth) => ({
        ...tooth,
        fdi: toothNumbers[tooth.id] ?? tooth.fdi,
      })),
      ...shownAdded.map((tooth, k) => ({
        id: tooth.id,
        groupId: ADDED_GROUP,
        value: k + 1,
        fdi: tooth.fdi,
        review: 'corrected' as const,
        centroid: tooth.centroid,
        bounds: tooth.bounds,
        voxelCount: tooth.voxels,
        source: 'manual' as const,
      })),
    ],
    [caseState.toothInstances, shownAdded, toothNumbers],
  );
  // Teeth the model cut in two (found below) can be shown as one tooth.
  const [splits, setSplits] = useState<
    Array<{ a: ToothInstance; b: ToothInstance; sharedMm2: number }>
  >([]);
  const [mergedPairs, setMergedPairs] = useState<Array<[string, string]>>(
    () => linkEdits?.mergedPairs ?? savedEdits?.mergedPairs ?? [],
  );
  const [separatedPairs, setSeparatedPairs] = useState<Array<[string, string]>>(
    () => linkEdits?.separatedPairs ?? savedEdits?.separatedPairs ?? [],
  );
  /** Missing positions, numbered as stored (before any side swap). */
  const [chartGaps] = useState(() => chartMissing(caseState));
  const [missingTeeth, setMissingTeeth] = useState<number[]>(
    () => linkEdits?.missingTeeth ?? savedEdits?.missingTeeth ?? chartGaps,
  );
  const [editLog, setEditLog] = useState<EditEntry[]>(savedEdits?.log ?? []);
  const teeth = useMemo(
    () => mergeTeethView(rawTeeth, mergedPairs),
    [rawTeeth, mergedPairs],
  );
  /** Scan (display values) and labels of one tooth group in a box. */
  const readCrop = useCallback<ToothCropReader>(
    async (groupId, start, shape) => ({
      scan: displayVoxels(await session.region(start, shape), m.volume),
      labels: (await labelRegion(
        groupId,
        start,
        shape,
      )) as Uint16Array,
    }),
    [session, m.volume, labelRegion],
  );
  useEffect(() => {
    if (rawTeeth.length < 2) return;
    let cancelled = false;
    // Wait for the first slices; the decoder works one request at a time.
    const timer = window.setTimeout(() => {
      findSplitTeeth(
        rawTeeth,
        dimensions,
        spacing,
        async (groupId, start, shape) =>
          (await labelRegion(groupId, start, shape)) as Uint16Array,
        15,
        (input) => compute('sharedSurface', input),
      ).then(
        (found) => {
          if (!cancelled) setSplits(found);
        },
        () => undefined,
      );
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawTeeth, dimensions, spacing, labelRegion]);
  // Layers: per-tooth visibility and colour, one opacity for all outlines.
  const [hiddenTeeth, setHiddenTeeth] = useState<Set<string>>(() =>
    new Set(savedEdits?.hiddenTeeth ?? teeth.filter(tooth =>
      caseState.segmentGroups.find(group => group.id === tooth.groupId)
        ?.segments.find(segment => segment.value === tooth.value)?.visible === false
    ).map(tooth => tooth.id)),
  );
  const [toothColors, setToothColors] = useState<Record<string, string>>({});
  const [outlineOpacity, setOutlineOpacity] = useState(1);
  const leftSign: 1 | -1 =
    (m.orientation.patientAxes?.left?.[0] ?? 1) < 0 !== mirroredScan ? -1 : 1;
  const superiorSign: 1 | -1 =
    (m.orientation.patientAxes?.superior?.[2] ?? 1) < 0 ? -1 : 1;
  const presets = useMemo(
    () => computeDentalWindowPresets(app.volume!),
    [app.volume],
  );
  const anteriorY: 1 | -1 =
    (m.orientation.patientAxes?.anterior?.[1] ?? -1) > 0 ? 1 : -1;
  const calibrated = useMemo(
    () => looksCalibrated(scanStats(app.volume!.voxels, -32768)),
    [app.volume],
  );
  const savedView = caseState.caseView;

  // View state --------------------------------------------------------------
  const [cursor, setCursor] = useState<VolumeCursor>(() => {
    // The middle of a scan is usually empty mouth; open on a tooth if known.
    const start =
      savedView?.cursor ??
      openingTooth(teeth)?.centroid.map(Math.round) ??
      dimensions.map((n) => Math.floor(n / 2));
    return { x: start[0], y: start[1], z: start[2] };
  });
  /** Whole-mouth views that open over the slices. */
  const [wideView, setWideView] = useState<'panorama' | 'model' | null>(null);
  const [wl, setWl] = useState<SliceWindowLevel>(
    () =>
      savedView?.windowLevel ??
      presets.find((p) => p.id === 'auto')?.windowLevel ??
      m.display,
  );
  const [chosenPreset, setChosenPreset] = useState<DentalWindowPresetId | null>(
    savedView?.windowLevel ? null : 'auto',
  );
  const [zoom, setZoom] = useState(savedView?.zoom ?? 1);
  const [axis, setAxis] = useState(savedView?.axis ?? VolumeAxis.Axial);
  const [invert, setInvert] = useState(savedView?.invert ?? false);
  const [tool, setTool] = useState<StudyTool>('crosshair');
  const [layout, setLayout] = useState<DentalLayout>('quad');
  const [maximizedPane, setMaximizedPane] = useState<AxisViewportPaneId | null>(
    null,
  );
  const shownPane = layout === '3d' ? 'extra' : maximizedPane;
  const togglePane = (pane: AxisViewportPaneId) => {
    setMaximizedPane(shownPane === pane ? null : pane);
    if (layout === '3d') setLayout('quad');
  };
  const [sidebar, setSidebar] = useState(true);
  const [sheet, setSheet] = useState<MobileSheet | null>(null);
  const [mobile3D, setMobile3D] = useState(false);
  const [probe, setProbe] = useState<{
    voxel: Vec3;
    value: number;
  } | null>(null);
  const [error, setError] = useState('');
  const [fullLoading, setFullLoading] = useState(false);
  const [copied, setCopied] = useState('');

  // Teeth -------------------------------------------------------------------
  const initialTooth = teeth.find(
    (tooth) =>
      tooth.id === caseState.selectedInstanceId ||
      (app.sharedTooth != null &&
        (linkEdits?.swapSides ? mirrorFdi(tooth.fdi) : tooth.fdi) ===
          app.sharedTooth),
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    app.sharedTooth != null && initialTooth && !caseState.toothSelection?.includes(initialTooth.id)
      ? [initialTooth.id]
      : (caseState.toothSelection ?? (initialTooth ? [initialTooth.id] : [])),
  );
  const [focusId, setFocusId] = useState<string | null>(
    initialTooth?.id ?? null,
  );
  const [showMode, setShowMode] = useState<ToothShowMode>(
    caseState.toothVisibility ?? 'all',
  );
  const [bone, setBone] = useState(caseState.showSurroundingBone ?? false);
  const [multi, setMulti] = useState(false);
  const mirrored = useMemo(
    () => numberingLooksMirrored(teeth, leftSign),
    [teeth, leftSign],
  );
  const [swapSides, setSwapSides] = useState(linkEdits?.swapSides ?? false);
  // Load this scan's saved corrections once; a share link's swap and merges
  // take precedence over the device's.
  const [editsReady, setEditsReady] = useState(false);
  const [editsFailed, setEditsFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const source = savedLibrary
      ? Promise.resolve(savedLibrary.edits ?? {})
      : loadCaseEdits(editsKey, originalKey).then((draft) =>
          hasEdits(draft) ? draft : (savedEdits ?? {}),
        );
    void source.then((saved) => {
      if (!live) return;
      if (!linkEdits) {
        if (saved.swapSides) setSwapSides(true);
        if (saved.mergedPairs?.length) setMergedPairs(saved.mergedPairs);
        if (saved.separatedPairs?.length) setSeparatedPairs(saved.separatedPairs);
      }
      if (saved.toothNumbers && !linkEdits?.toothNumbers)
        setToothNumbers(saved.toothNumbers);
      if (saved.missingTeeth && !linkEdits?.missingTeeth)
        setMissingTeeth(saved.missingTeeth);
      if (saved.log?.length) setEditLog(saved.log);
      if (saved.mirroredScan) setMirroredScan(true);
      if (saved.addedTeeth?.length) setAddedTeeth(saved.addedTeeth);
      if (saved.hiddenTeeth)
        setHiddenTeeth(new Set(saved.hiddenTeeth));
      if (saved.toothColors) setToothColors(saved.toothColors);
      if (saved.outlineOpacity !== undefined) setOutlineOpacity(saved.outlineOpacity);
      setEditsReady(true);
    });
    return () => {
      live = false;
    };
  }, [editsKey, originalKey, linkEdits, savedLibrary, savedEdits]);
  /** Every correction, as saved, exported and handed to the full editor. */
  const caseEdits = useMemo<CaseEdits>(
    () => ({
      swapSides,
      mirroredScan,
      toothNumbers,
      mergedPairs,
      separatedPairs,
      ...(missingTeeth === chartGaps ? {} : { missingTeeth }),
      log: editLog,
      addedTeeth,
      hiddenTeeth: [...hiddenTeeth],
      toothColors,
      outlineOpacity,
    }),
    [
      swapSides,
      mirroredScan,
      toothNumbers,
      mergedPairs,
      separatedPairs,
      missingTeeth,
      chartGaps,
      editLog,
      addedTeeth,
      hiddenTeeth,
      toothColors,
      outlineOpacity,
    ],
  );
  /** Earlier states of this session, for "Undo last change". */
  const [past, setPast] = useState<Array<{ of: EditAction; edits: CaseEdits }>>([]);
  const record = (entry: Omit<EditEntry, 'at'>) =>
    setEditLog((current) =>
      [...current, { at: new Date().toISOString(), ...entry }].slice(-MAX_LOG),
    );
  /** Note a correction in the action log; the caller then makes it. */
  const note = (
    entry: Omit<EditEntry, 'at'>,
    /** What an undo goes back to, when this is the second of two steps. */
    before: CaseEdits = caseEdits,
  ) => {
    setPast((current) =>
      [...current, { of: entry.action, edits: before }].slice(-50),
    );
    record(entry);
  };
  const undoEdit = () => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setSwapSides(last.edits.swapSides ?? false);
    setMirroredScan(last.edits.mirroredScan ?? false);
    setToothNumbers(last.edits.toothNumbers ?? {});
    setMergedPairs(last.edits.mergedPairs ?? []);
    setSeparatedPairs(last.edits.separatedPairs ?? []);
    setMissingTeeth(last.edits.missingTeeth ?? chartGaps);
    setAddedTeeth(last.edits.addedTeeth ?? []);
    record({ action: 'undo', of: last.of });
  };
  useEffect(() => {
    // Pieces of one tooth are put together as soon as they are found, unless
    // someone took them apart or checked them.
    if (!editsReady) return;
    const pairs = pairsToJoin(splits, mergedPairs, separatedPairs);
    if (!pairs.length) return;
    const at = new Date().toISOString();
    const show = (fdi: number | null) => (swapSides ? mirrorFdi(fdi) : fdi);
    queueMicrotask(() => {
      setMergedPairs((current) => [
        ...current,
        ...pairs
          .map(({ a, b }): [string, string] => [a.id, b.id])
          .filter((pair) => !hasPair(current, pair)),
      ]);
      setEditLog((current) =>
        [
          ...current,
          ...pairs.map(({ a, b }): EditEntry => {
            const whole = (a.fdi ?? 99) <= (b.fdi ?? 99) ? a : b;
            return {
              at,
              action: 'join',
              teeth: [show(a.fdi), show(b.fdi)],
              ...(whole.fdi ? { to: show(whole.fdi)! } : {}),
              auto: true,
            };
          }),
        ].slice(-MAX_LOG),
      );
    });
  }, [editsReady, splits, mergedPairs, separatedPairs, swapSides]);
  useEffect(() => {
    // A saved version is immutable. Only files opened outside the library
    // get an automatic draft, so it cannot leak into a previous version.
    if (!editsReady || savedLibrary) return;
    const timer = window.setTimeout(() => {
      saveCaseEdits(editsKey, caseEdits).then(
        () => setEditsFailed(false),
        () => setEditsFailed(true),
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [editsReady, savedLibrary, editsKey, caseEdits]);
  const [isoResult, setIsoResult] = useState<{
    key: string;
    volume: PreparedVolumeFor3D | null;
    status: string;
  } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const shownFdi = (tooth: Pick<ToothInstance, 'fdi'>) =>
    swapSides ? mirrorFdi(tooth.fdi) : tooth.fdi;
  const nameOf = (tooth: ToothInstance) =>
    localToothLabel(t, { ...tooth, fdi: shownFdi(tooth) }, teeth.indexOf(tooth));
  /** Name of a hand-added tooth as shown (number already mirrored). */
  const addedName = (fdi: number | null) =>
    fdi
      ? t('dental.toothNames.unknown', { fdi })
      : t('dental.teethPanel.addedTooth');
  const reviewWord = (tooth: ToothInstance) =>
    t(`dental.reviewState.${tooth.review}`);
  const selectedTeeth = teeth.filter((tooth) => selectedIds.includes(tooth.id));
  const focus = teeth.find((tooth) => tooth.id === focusId) ?? null;
  const ordered = useMemo(
    () => archOrder(teeth.filter((tooth) => tooth.review !== 'rejected')),
    [teeth],
  );

  const centerOn = (list: ToothInstance[]) => {
    if (!list.length) return;
    const box = selectionBounds(list, dimensions, 0)!;
    setCursor({
      x: Math.round(box.start[0] + box.shape[0] / 2),
      y: Math.round(box.start[1] + box.shape[1] / 2),
      z: Math.round(
        list.length === 1
          ? list[0].centroid[2]
          : box.start[2] + box.shape[2] / 2,
      ),
    });
  };
  const selectTooth = (id: string, additive: boolean, jump = true) => {
    const tooth = teeth.find((item) => item.id === id);
    if (!tooth) return;
    if (additive) {
      setSelectedIds((current) =>
        current.includes(id)
          ? current.filter((item) => item !== id)
          : [...current, id],
      );
      setFocusId(id);
      return;
    }
    setSelectedIds([id]);
    setFocusId(id);
    if (jump)
      setCursor({
        x: Math.round(tooth.centroid[0]),
        y: Math.round(tooth.centroid[1]),
        z: Math.round(tooth.centroid[2]),
      });
  };
  const stepTooth = (delta: number) => {
    if (!ordered.length) return;
    const index = ordered.findIndex((tooth) => tooth.id === focusId);
    const next =
      ordered[(index + delta + ordered.length) % ordered.length] ?? ordered[0];
    selectTooth(next.id, false);
  };
  const pickGroup = (group: Parameters<typeof teethInGroup>[1]) => {
    const list = teethInGroup(
      teeth.map((tooth) => ({ ...tooth, fdi: shownFdi(tooth) })),
      group,
    );
    setSelectedIds(list.map((tooth) => tooth.id));
    setFocusId(list[0]?.id ?? null);
    setShowMode('selected');
    centerOn(list);
  };

  // Slice rendering ---------------------------------------------------------
  const planes = useRef(
    new Map<VolumeAxis, { index: number; words: Int16Array | Uint16Array }>(),
  );
  const analysisPlanes = useRef(
    new Map<
      VolumeAxis,
      {
        index: number;
        /** Hand-added teeth the cached layers were read with. */
        added: string;
        layers: Array<{ id: string; words: Uint16Array }>;
      }
    >(),
  );
  const [result, setResult] = useState<{
    key: string;
    slices: ViewerSlices;
  } | null>(null);
  const [analysisResult, setAnalysisResult] = useState<{
    key: string;
    overlays: Partial<Record<VolumeAxis, SliceImage | null>>;
  } | null>(null);
  const currentKey = `${cursor.x}|${cursor.y}|${cursor.z}|${wl.window}|${wl.level}|${compact ? axis : 'all'}`;
  const selectionKey = [...selectedIds].sort().join(',');
  const layersKey = `${[...hiddenTeeth].sort().join(',')}|${JSON.stringify(toothColors)}|${outlineOpacity}|${mergedPairs.length}`;
  const addedKey = shownAdded.map((tooth) => tooth.id).join(',');
  const analysisKey = `${cursor.x}|${cursor.y}|${cursor.z}|${compact ? axis : 'all'}|${selectionKey}|${focusId}|${showMode}|${bone}|${layersKey}|${addedKey}`;

  const pending = result?.key !== currentKey;
  const preview = useMemo<ViewerSlices>(
    () => ({
      axial: renderPreviewPlane(
        VolumeAxis.Axial,
        app.volume!,
        cursor,
        dimensions,
        wl,
      ),
      coronal: renderPreviewPlane(
        VolumeAxis.Coronal,
        app.volume!,
        cursor,
        dimensions,
        wl,
      ),
      sagittal: renderPreviewPlane(
        VolumeAxis.Sagittal,
        app.volume!,
        cursor,
        dimensions,
        wl,
      ),
    }),
    [app.volume, cursor, dimensions, wl],
  );
  useEffect(() => {
    const abort = new AbortController();
    void Promise.all(
      (compact ? [axis] : Object.values(VolumeAxis)).map(async (a) => {
        const { start, shape } = planeRegion(a, cursor, dimensions);
        const index = cursor[indexKey(a)];
        const cached = planes.current.get(a);
        const words =
          cached?.index === index
            ? cached.words
            : await session.region(start, shape, abort.signal);
        if (abort.signal.aborted)
          throw new DOMException('Cancelled', 'AbortError');
        planes.current.set(a, { index, words });
        return [a, renderNativePlane(a, words, shape, m.volume, wl)] as const;
      }),
    ).then(
      (images) => {
        if (abort.signal.aborted) return;
        setResult({
          key: currentKey,
          slices: { ...preview, ...Object.fromEntries(images) },
        });
        setError('');
      },
      (e) => {
        if (!abort.signal.aborted)
          setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => abort.abort();
  }, [
    session,
    cursor,
    wl,
    dimensions,
    m.volume,
    currentKey,
    compact,
    axis,
    preview,
  ]);

  useEffect(() => {
    const abort = new AbortController();
    const groups = [
      ...(caseState.segmentGroups ?? []).filter(
        (g) =>
          g.visible &&
          session.caseMetadata?.manifest.layers.some(
            (l) => l.id === g.id && l.role !== 'prediction',
          ),
      ),
      ...(shownAdded.length ? [addedGroup(shownAdded)] : []),
    ];
    if (!groups.length) return;
    const chosen = new Set(selectedIds);
    const rejected = new Set(
      teeth
        .filter((tooth) => tooth.review === 'rejected')
        .map((tooth) => `${tooth.groupId}|${tooth.value}`),
    );
    void Promise.all(
      (compact ? [axis] : Object.values(VolumeAxis)).map(async (a) => {
        const { start, shape } = planeRegion(a, cursor, dimensions);
        const index = cursor[indexKey(a)];
        const cached = analysisPlanes.current.get(a);
        const layers =
          cached?.index === index && cached.added === addedKey
            ? cached.layers
            : await Promise.all(
                groups.map(async (g) => ({
                  id: g.id,
                  words: await labelRegion(
                    g.id,
                    start,
                    shape,
                    abort.signal,
                  ),
                })),
              );
        if (abort.signal.aborted)
          throw new DOMException('Cancelled', 'AbortError');
        analysisPlanes.current.set(a, { index, added: addedKey, layers });
        const image = extractLabelmapOverlayImage(
          layers.map((l) => {
            const group = groups.find((g) => g.id === l.id)!,
              role =
                l.id === ADDED_GROUP
                  ? 'teeth'
                  : session.caseMetadata?.manifest.layers.find(
                      (v) => v.id === l.id,
                    )?.role;
            return {
              labelmap: l.words,
              visible: true,
              opacity: group.opacity,
              segments: group.segments.map((segment) => {
                const tooth =
                  role === 'teeth' ||
                  (role === 'anatomy' && /teeth|tooth/i.test(segment.name));
                const instance = teeth.find(
                  (item) =>
                    item.groupId === l.id &&
                    toothValues(item).includes(segment.value),
                );
                const permitted =
                  showMode === 'selected'
                    ? role === 'teeth'
                      ? Boolean(instance && chosen.has(instance.id))
                      : bone && !tooth
                    : showMode === 'hide-teeth'
                      ? !tooth
                      : true;
                const ownColor =
                  (instance && toothColors[instance.id]) ??
                  (instance && instance.value !== segment.value
                    ? group.segments.find((s) => s.value === instance.value)
                        ?.color
                    : undefined) ??
                  segment.color;
                return {
                  value: segment.value,
                  color: instance?.id === focusId ? '#facc15' : ownColor,
                  opacity: Math.min(1, segment.opacity * outlineOpacity),
                  visible:
                    (instance !== undefined || segment.visible) &&
                    permitted &&
                    !(instance && hiddenTeeth.has(instance.id)) &&
                    !rejected.has(`${l.id}|${segment.value}`),
                };
              }),
            };
          }),
          a,
          { x: 0, y: 0, z: 0 },
          shape,
          spacing,
        );
        return [a, image] as const;
      }),
    ).then(
      (items) => {
        if (!abort.signal.aborted)
          setAnalysisResult({
            key: analysisKey,
            overlays: Object.fromEntries(items),
          });
      },
      (e) => {
        if (!abort.signal.aborted)
          setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => abort.abort();
    // selectedIds is represented by selectionKey inside analysisKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    session,
    caseState,
    teeth,
    cursor,
    dimensions,
    spacing,
    compact,
    axis,
    focusId,
    showMode,
    bone,
    analysisKey,
    shownAdded,
  ]);
  const outlinesLoading =
    teeth.length > 0 && !pending && analysisResult?.key !== analysisKey;

  // Teeth on the 3D preview's grid, read the first time they are coloured.
  const [wantTeeth3D, setWantTeeth3D] = useState(false);
  const [teeth3D, setTeeth3D] = useState<{ key: string; ids: string[]; voxels: Uint8Array } | null>(null);
  const teeth3DKey = wantTeeth3D
    ? teeth.map((tooth) => `${tooth.id}:${tooth.review === 'rejected'}`).join()
    : '';
  useEffect(() => {
    const grid = app.prepared3D?.dimensions;
    if (!teeth3DKey || !grid) return;
    let live = true;
    const shown = teeth.filter((tooth) => tooth.review !== 'rejected').slice(0, 250);
    const voxels = new Uint8Array(grid[0] * grid[1] * grid[2]);
    const scale = grid.map((n, a) => dimensions[a] / n);
    void (async () => {
      for (const [index, tooth] of shown.entries()) {
        const box = selectionBounds([tooth], dimensions, 1)!;
        const labels = await labelRegion(tooth.groupId, box.start, box.shape);
        if (!live) return;
        const values = new Set(toothValues(tooth));
        const [from, to] = [0, 1].map((end) =>
          box.start.map((v, a) =>
            Math.min(grid[a] - 1, Math.max(0, Math.floor((v + end * box.shape[a]) / scale[a]))),
          ),
        );
        for (let z = from[2]; z <= to[2]; z += 1)
          for (let y = from[1]; y <= to[1]; y += 1)
            for (let x = from[0]; x <= to[0]; x += 1) {
              const at = [x, y, z].map(
                (v, a) => Math.floor((v + 0.5) * scale[a]) - box.start[a],
              );
              if (at.some((v, a) => v < 0 || v >= box.shape[a])) continue;
              const value = labels[(at[2] * box.shape[1] + at[1]) * box.shape[0] + at[0]];
              if (values.has(value))
                voxels[(z * grid[1] + y) * grid[0] + x] = index + 1;
            }
      }
      setTeeth3D({ key: teeth3DKey, ids: shown.map((tooth) => tooth.id), voxels });
    })().catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // `teeth` is represented by its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teeth3DKey, app.prepared3D, dimensions, labelRegion]);
  const toothLabels3D = useMemo(
    () =>
      teeth3D && teeth3D.key === teeth3DKey
        ? {
            voxels: teeth3D.voxels,
            colors: teeth3D.ids.map((id, i) => {
              const tooth = teeth.find((item) => item.id === id);
              const own = caseState.segmentGroups
                .find((group) => group.id === tooth?.groupId)
                ?.segments.find((segment) => segment.value === tooth?.value)?.color;
              const color = toothColors[id] ?? own ?? '';
              return /^#[0-9a-f]{6}$/i.test(color) ? color : TOOTH_HUES[i % TOOTH_HUES.length];
            }),
          }
        : null,
    [teeth3D, teeth3DKey, teeth, toothColors, caseState.segmentGroups],
  );

  // Full-resolution 3D crop of the selected teeth ---------------------------
  const isoKey =
    showMode === 'selected' && selectedTeeth.length && app.prepared3D
      ? `${selectionKey}|${bone}|${addedKey}`
      : '';
  const isoBox = isoKey
    ? selectionBounds(selectedTeeth, dimensions, bone ? 24 : 6)
    : null;
  const isoTooBig = Boolean(
    isoBox &&
      isoBox.shape[0] * isoBox.shape[1] * isoBox.shape[2] >
        (compact ? 12e6 : 40e6),
  );
  const iso3D =
    isoKey && !isoTooBig && isoResult?.key === isoKey ? isoResult.volume : null;
  const isoStatus = !isoKey
    ? ''
    : isoTooBig
      ? t('dental.teethPanel.isoTooBig')
      : isoResult?.key === isoKey
        ? isoResult.status
        : t('dental.teethPanel.isoLoading');
  useEffect(() => {
    if (!isoKey || isoTooBig || !isoBox) return;
    const box = isoBox;
    const abort = new AbortController();
    const groupIds = [...new Set(selectedTeeth.map((tooth) => tooth.groupId))];
    void Promise.all([
      session.region(box.start, box.shape, abort.signal),
      ...groupIds.map((id) =>
        labelRegion(id, box.start, box.shape, abort.signal),
      ),
    ]).then(
      ([scan, ...labels]) => {
        if (abort.signal.aborted) return;
        setIsoResult({
          key: isoKey,
          status: '',
          volume: buildIsolatedVolume({
            scan: displayVoxels(scan, m.volume),
            labels: labels.map((words, i) => ({
              groupId: groupIds[i],
              words: words as Uint16Array,
            })),
            start: box.start,
            shape: box.shape,
            spacing,
            teeth: selectedTeeth,
            scalarRange: app.prepared3D!.scalarRange,
            threshold: app.prepared3D!.threshold,
            tissue: app.prepared3D!.tissue,
            context: bone,
            maxEdge: compact ? 256 : 512,
          }),
        });
      },
      (e) => {
        if (abort.signal.aborted) return;
        setIsoResult({
          key: isoKey,
          volume: null,
          status: e instanceof Error ? e.message : String(e),
        });
      },
    );
    return () => abort.abort();
    // selectedTeeth and the box are represented by isoKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isoKey, isoTooBig, session, compact]);

  // Interaction ---------------------------------------------------------------
  const labels = useAxisViewportLabels();
  const volume3DLabels = useVolumeViewport3DLabels();
  const measureMode = pending ? 'off' : measureModeForTool(tool);
  const [measurements, setMeasurements] = useState<
    Array<{
      axis: VolumeAxis;
      index: number;
      shape: SliceMeasurementShape;
      record: StudyMeasurement;
    }>
  >([]);
  const host = useEmbeddedHost();
  const hostName = host?.name || t('embed.thisApp');
  const [savingVersion, setSavingVersion] = useState(false);
  const [versionMessage, setVersionMessage] = useState('');
  /** Outlines, notes and corrections as they are now. */
  const currentCase = (): [StudyState, CaseEdits] => [{
        ...caseState,
        selectedInstanceId: focusId ?? undefined,
        toothSelection: selectedIds,
        toothVisibility: showMode,
        showSurroundingBone: bone,
        caseView: { cursor: [cursor.x, cursor.y, cursor.z], axis, windowLevel: wl, zoom, invert },
        measurements: [...caseState.measurements, ...measurements.map(m => m.record)],
      }, caseEdits];
  const saveVersion = async () => {
    if (!editsReady || savingVersion) return;
    setSavingVersion(true);
    setVersionMessage('');
    try {
      const result = await saveStreamVersion(session, ...currentCase());
      if (host?.canSave) {
        await sendVersionToHost(result, app.volume?.scanGroup);
        setVersionMessage(t('embed.saved', { host: hostName }));
        return;
      }
      setVersionMessage(result.addedBytes
        ? t('library.saved', { added: Math.ceil(result.addedBytes / 1024).toLocaleString() })
        : t('library.unchanged'));
    } catch (error) {
      setVersionMessage(error instanceof Error && error.name === 'QuotaExceededError'
        ? t('compare.quota')
        : error instanceof Error ? error.message : t('dental.viewer.saveFailed'));
    } finally {
      setSavingVersion(false);
    }
  };
  // One file with this scan, any others the person ticks, exact or rounded.
  const [exportOpen, setExportOpen] = useState(false);
  const [compareEntry, setCompareEntry] = useState<ScanFolderEntry | null>(
    null,
  );
  const exportFile = async (
    options: ScanExportOptions,
    onProgress: (done: number) => void,
  ) => {
    const analysis = options.caseContents === 'case';
    const others = await Promise.all(
      options.others.map((scan) => scan.load(analysis)),
    );
    const [state, edits] = currentCase();
    const { blob, scans } = await exportScans(
      {
        round: options.round,
        scans: [
          {
            name: options.scanName,
            source: session.source,
            analysis: analysis && {
              study: new TextEncoder().encode(JSON.stringify(state)),
              edits,
            },
          },
          ...others,
        ],
      },
      onProgress,
    );
    downloadBlob(blob, scanPackageFileName(options.name));
    return { bytes: blob.size, scans };
  };
  const exportDialog = exportOpen ? (
    <ExportPackageDialog
      touch={compact}
      scanId={m.name}
      dimensions={dimensions}
      classic={false}
      hasAnalysis={editsReady && teeth.length > 0}
      rounded={Boolean(m.volume.rounding)}
      others={groupCandidates(app.volume?.scanGroup)}
      loadMore={async () => [
        ...(compareEntry ? [entryCandidate(compareEntry)] : []),
        ...(await libraryCandidates(app.volume!)),
      ]}
      onExport={exportFile}
      onClose={() => setExportOpen(false)}
    />
  ) : null;
  const scanSwitcher = (
    <ScanSwitcher
      group={app.volume?.scanGroup}
      busy={app.busy || fullLoading}
      onOpen={(index) => void app.openGroupScan(index)}
    />
  );
  const updateIndex = (a: VolumeAxis, index: number) =>
    setCursor((c) => {
      const limit =
        a === VolumeAxis.Axial
          ? dimensions[2]
          : a === VolumeAxis.Coronal
            ? dimensions[1]
            : dimensions[0];
      return {
        ...c,
        [indexKey(a)]: Math.max(0, Math.min(limit - 1, Math.round(index))),
      };
    });
  const planeVoxel = (a: VolumeAxis, p: { xRatio: number; yRatio: number }) => {
    const shape = planeRegion(a, cursor, dimensions).shape;
    const point = axisPointToVoxel(a, p, { x: 0, y: 0, z: 0 }, shape);
    return (point[2] * shape[1] + point[1]) * shape[0] + point[0];
  };
  const select = (a: VolumeAxis) => (p: { xRatio: number; yRatio: number }) => {
    if (addPick !== null) {
      const voxel = axisPointToVoxel(a, p, cursor, dimensions).map((v) =>
        Math.round(v),
      ) as Vec3;
      setAddPick(null);
      void growAt(voxel, addPick, 0.5);
    }
    if (canalPick) {
      const voxel = axisPointToVoxel(a, p, cursor, dimensions) as Vec3;
      const points = [...canalPick.points, voxel];
      if (points.length >= 2) {
        setCanalPick(null);
        void traceCanal(canalPick.side, points[0], points[1]);
      } else setCanalPick({ side: canalPick.side, points });
    }
    const index = planeVoxel(a, p);
    const layers = analysisPlanes.current.get(a)?.layers;
    const tooth = teeth.find((item) =>
      layers?.some(
        (l) =>
          l.id === item.groupId && toothValues(item).includes(l.words[index]),
      ),
    );
    if (tooth && !canalPick && addPick === null)
      selectTooth(tooth.id, multi, false);
    setCursor((c) =>
      a === VolumeAxis.Axial
        ? {
            ...c,
            x: Math.round(p.xRatio * (dimensions[0] - 1)),
            y: Math.round(p.yRatio * (dimensions[1] - 1)),
          }
        : a === VolumeAxis.Coronal
          ? {
              ...c,
              x: Math.round(p.xRatio * (dimensions[0] - 1)),
              z: Math.round((1 - p.yRatio) * (dimensions[2] - 1)),
            }
          : {
              ...c,
              y: Math.round(p.xRatio * (dimensions[1] - 1)),
              z: Math.round((1 - p.yRatio) * (dimensions[2] - 1)),
            },
    );
  };
  const onProbe = (
    a: VolumeAxis,
    p: { xRatio: number; yRatio: number } | null,
  ) => {
    const plane = planes.current.get(a);
    if (!p || !plane || plane.index !== cursor[indexKey(a)]) {
      setProbe(null);
      return;
    }
    const raw = plane.words[planeVoxel(a, p)];
    if (raw === undefined) return setProbe(null);
    const voxel = axisPointToVoxel(a, p, cursor, dimensions) as Vec3;
    setProbe({ voxel, value: displaySample(raw, m.volume) });
  };
  const applyPreset = (id: DentalWindowPresetId) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    setChosenPreset(id);
    setWl(preset.windowLevel);
  };
  const activePresetId =
    presets.find(
      (p) =>
        p.windowLevel.window === wl.window && p.windowLevel.level === wl.level,
    )?.id ??
    (chosenPreset &&
    presets.find((p) => p.id === chosenPreset)?.windowLevel.window === wl.window
      ? chosenPreset
      : null);
  const dragStart = useRef(wl);
  const onWindowLevelDrag = (
    delta: { x: number; y: number },
    phase: 'start' | 'move' | 'end',
  ) => {
    if (phase === 'start') dragStart.current = wl;
    const span = Math.max(4095, m.scalarRange[1] - m.scalarRange[0]);
    setWl({
      window: Math.max(
        1,
        Math.round(dragStart.current.window + delta.x * span),
      ),
      level: Math.round(dragStart.current.level - delta.y * span),
    });
  };
  const loadFull = async () => {
    setFullLoading(true);
    setError('');
    try {
      onLoadFullMeasurements(
        measurements.map((item) => item.record),
        {
          cursor,
          windowLevel: wl,
          zoom,
          axis,
          selectedIds,
          multi,
          showMode,
          bone,
          invert,
          edits: caseEdits,
        },
      );
      session.setPreferredInstance(focusId ?? '');
      await app.openPackageLevel('full');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setFullLoading(false);
    }
  };
  const exportTeeth = async (request: ToothModelRequest) => {
    setExportBusy(true);
    setExportStatus('');
    // Phones get a smaller memory budget; drop what won't fit up front.
    const union = selectionBounds(selectedTeeth, dimensions, 8);
    const plan = planToothExport({
      teeth: selectedTeeth.length,
      unionVoxels: union ? union.shape[0] * union.shape[1] * union.shape[2] : 0,
      archModel: request.archModel,
      smaller: request.smaller,
      budgetBytes: exportBudgetBytes(),
    });
    try {
      const { zip, reports } = await buildToothModelZip({
        teeth: selectedTeeth.map((tooth) => ({
          ...tooth,
          fdi: shownFdi(tooth),
        })),
        allTeeth: teeth.map((tooth) => ({ ...tooth, fdi: shownFdi(tooth) })),
        dims: dimensions,
        spacing,
        scanName: m.name,
        model: {
          ...request,
          archModel: plan.archModel,
          superiorSign,
          intraoral:
            iosUse && iosFit
              ? {
                  crowns: iosFit.crowns,
                  note: `${iosName} aligned to the CBCT crowns (fit RMS ${iosFit.rms.toFixed(2)} mm; CBCT-to-scan surface distance mean ${iosFit.deviation.mean.toFixed(2)} mm, 95% within ${iosFit.deviation.p95.toFixed(2)} mm). Use these crowns instead of the CBCT crowns where they overlap.`,
                }
              : undefined,
        },
        read: async (groupId, start, shape) => ({
          scan: displayVoxels(await session.region(start, shape), m.volume),
          labels: (await labelRegion(
            groupId,
            start,
            shape,
          )) as Uint16Array,
        }),
        onProgress: (done, total) =>
          setExportStatus(t('dental.toothExport.meshing', { done, total })),
        compute: {
          part: (input) => compute('toothPart', input),
          arch: (options) => compute('archModel', options),
        },
        readLabels: async (groupId, start, shape) =>
          (await labelRegion(groupId, start, shape)) as Uint16Array,
      });
      downloadBlob(
        zip,
        `${m.name}-${request.crownOnly ? 'crowns' : 'teeth'}.zip`,
      );
      const guessed = reports.filter((r) => r.gumlineMeasured === false).length;
      setExportStatus(
        (guessed
          ? t('dental.toothExport.savedGuessed', {
              count: reports.length,
              guessed,
            })
          : t('dental.toothExport.saved', { count: reports.length })) +
          (plan.note ? ` ${plan.note}` : ''),
      );
    } catch (e) {
      setExportStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setExportBusy(false);
    }
  };
  const tilt = useTiltScroll((slices) => {
    if (!wideView && !focusTooth && !mobile3D)
      updateIndex(axis, cursor[indexKey(axis)] + slices);
  });
  // Same keys as the full viewer (see docs/viewer-controls.md).
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKeyRef.current = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="listbox"]',
        )
      )
        return;
      const key = event.key;
      const toolForKey = DENTAL_TOOLS.find(
        (item) => item.shortcut.toLowerCase() === key.toLowerCase(),
      );
      if (key === 'Escape') setTool('crosshair');
      else if (toolForKey) setTool(toolForKey.tool);
      else if (key === 'i' || key === 'I') setInvert((v) => !v);
      else if (/^[1-6]$/.test(key) && presets[Number(key) - 1])
        applyPreset(presets[Number(key) - 1].id);
      else if (key === 'ArrowUp' || key === 'PageUp')
        updateIndex(
          axis,
          cursor[indexKey(axis)] - (event.shiftKey || key === 'PageUp' ? 10 : 1),
        );
      else if (key === 'ArrowDown' || key === 'PageDown')
        updateIndex(
          axis,
          cursor[indexKey(axis)] +
            (event.shiftKey || key === 'PageDown' ? 10 : 1),
        );
      else if (key === '+' || key === '=') setZoom((z) => z * 1.25);
      else if (key === '-' || key === '_') setZoom((z) => z / 1.25);
      else if (key === '0') setZoom(1);
      else if ((key === 'f' || key === 'F') && !compact) togglePane(axis);
      else if (key === ']') stepTooth(1);
      else if (key === '[') stepTooth(-1);
      else return;
      event.preventDefault();
    };
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const shareLink = app.sourceUrl
    ? buildShareLink(window.location.href, {
        url: app.sourceUrl,
        ...(focus && shownFdi(focus) ? { tooth: shownFdi(focus)! } : {}),
        edits: editsToLinkParams(caseEdits),
      })
    : null;
  const copyShareLink = async () => {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(t('dental.teethPanel.copied'));
    } catch {
      setCopied(t('dental.teethPanel.copyFallback'));
    }
  };

  // Intraoral scan: align it to the CBCT crowns and use its crown surfaces --
  const [iosFit, setIosFit] = useState<IntraoralFit | null>(null);
  const [iosName, setIosName] = useState('');
  const [iosBusy, setIosBusy] = useState(false);
  const [iosStatus, setIosStatus] = useState('');
  const [iosShow, setIosShow] = useState(true);
  const [iosUse, setIosUse] = useState(true);
  const importIntraoral = async (file: File) => {
    const target = (selectedTeeth.length ? selectedTeeth : teeth).filter(
      (tooth) => tooth.review !== 'rejected',
    );
    setIosBusy(true);
    setIosFit(null);
    setIosStatus(t('dental.teethPanel.iosReading'));
    try {
      // Align against every crown of the arch(es) involved, then keep the
      // parts of the scan over the chosen teeth.
      const arches = new Set(
        target.map((tooth) => crownDirectionFor(tooth, teeth, superiorSign)),
      );
      const archTeeth = teeth.filter(
        (tooth) =>
          tooth.review !== 'rejected' &&
          arches.has(crownDirectionFor(tooth, teeth, superiorSign)),
      );
      setIosStatus(
        t('dental.teethPanel.iosFinding', { count: archTeeth.length }),
      );
      const common = {
        allTeeth: teeth,
        dims: dimensions,
        spacing,
        read: readCrop,
        superiorSign,
      };
      const archTarget = await crownTargetPoints({
        ...common,
        teeth: archTeeth,
      });
      const keepTarget =
        archTeeth.length === target.length
          ? archTarget
          : await crownTargetPoints({ ...common, teeth: target });
      setIosStatus(t('dental.teethPanel.iosAligning'));
      const fit = await alignInWorker(
        new Uint8Array(await file.arrayBuffer()),
        file.name,
        archTarget,
        keepTarget,
      );
      setIosFit(fit);
      setIosName(file.name);
      setIosStatus('');
    } catch (e) {
      setIosStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setIosBusy(false);
    }
  };

  // Tooth focus and the dark-area check --------------------------------------
  const [focusTooth, setFocusTooth] = useState<ToothInstance | null>(null);
  const [darkCheck, setDarkCheck] = useState<{
    done: number;
    total: number;
    results: Array<{ tooth: ToothInstance; focal: DarkArea[]; pulp: boolean }>;
  } | null>(null);
  const checkAllTeeth = async () => {
    const list = archOrder(
      teeth.filter((tooth) => tooth.review !== 'rejected'),
    );
    const results: Array<{
      tooth: ToothInstance;
      focal: DarkArea[];
      pulp: boolean;
    }> = [];
    setDarkCheck({ done: 0, total: list.length, results: [] });
    for (const [index, tooth] of list.entries()) {
      try {
        const box = selectionBounds(
          [tooth],
          dimensions,
          Math.round(3 / spacing[0]),
        )!;
        const crop = await readCrop(tooth.groupId, box.start, box.shape);
        const { axes, areas } = await compute('toothCheck', {
          scan: crop.scan,
          labels: crop.labels,
          shape: box.shape,
          spacing,
          values: toothValues(tooth),
          flesh: app.prepared3D?.tissue?.flesh,
          crownDirection: crownDirectionFor(tooth, teeth, superiorSign),
        });
        if (axes) {
          const focal = areas.filter((area) => area.kind === 'focal');
          const pulp = areas.some((area) => area.kind === 'pulp-like');
          if (focal.length || !pulp) results.push({ tooth, focal, pulp });
        }
      } catch {
        // A tooth that cannot be read is skipped; the rest still run.
      }
      setDarkCheck({
        done: index + 1,
        total: list.length,
        results: [...results],
      });
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  };

  // Nerve canal tracing ------------------------------------------------------
  const [canals, setCanals] = useState<
    Partial<Record<CanalSide, { centerline: Vec3[]; lengthMm: number }>>
  >({});
  const [canalPick, setCanalPick] = useState<{
    side: CanalSide;
    points: Vec3[];
  } | null>(null);
  const [canalBusy, setCanalBusy] = useState(false);
  const [canalStatus, setCanalStatus] = useState('');
  const [canalDistances, setCanalDistances] = useState<
    Array<{ name: string; distanceMm: number; side: CanalSide }>
  >([]);
  const readBox = async (
    points: Vec3[],
    padMm: number,
  ): Promise<CanalVolumeRead> => {
    const start = [0, 1, 2].map((k) =>
      Math.max(
        0,
        Math.floor(Math.min(...points.map((p) => p[k])) - padMm / spacing[k]),
      ),
    ) as Vec3;
    const end = [0, 1, 2].map((k) =>
      Math.min(
        dimensions[k] - 1,
        Math.ceil(Math.max(...points.map((p) => p[k])) + padMm / spacing[k]),
      ),
    );
    const shape = [0, 1, 2].map((k) => end[k] - start[k] + 1) as Vec3;
    return {
      scan: displayVoxels(await session.region(start, shape), m.volume),
      start,
      shape,
    };
  };
  const traceCanal = async (side: CanalSide, a: Vec3, b: Vec3) => {
    setCanalBusy(true);
    setCanalStatus(t('dental.teethPanel.canalFinding'));
    try {
      const snap = async (point: Vec3) =>
        compute('snapCanal', {
          read: await readBox([point], 4),
          point,
          spacing,
          radiusMm: 2,
        });
      const from = await snap(a),
        to = await snap(b);
      setCanalStatus(t('dental.teethPanel.canalFollowing'));
      const { centerline, lengthMm } = await compute('traceCanal', {
        read: await readBox([from, to], 10),
        from,
        to,
        spacing,
      });
      setCanals((current) => ({
        ...current,
        [side]: { centerline, lengthMm },
      }));
      setCanalStatus(t('dental.teethPanel.canalMeasuring'));
      // Lower-arch teeth: crowns point superiorly.
      const lower = teeth.filter(
        (tooth) =>
          tooth.review !== 'rejected' &&
          crownDirectionFor(tooth, teeth, superiorSign) === superiorSign,
      );
      const labelled = await Promise.all(
        lower.map(async (tooth) => {
          const box = selectionBounds([tooth], dimensions, 1)!;
          return {
            id: tooth.id,
            labels: (await labelRegion(
              tooth.groupId,
              box.start,
              box.shape,
            )) as Uint16Array,
            start: box.start,
            shape: box.shape,
            value: tooth.value,
          };
        }),
      );
      const rows = (
        await compute('canalDistances', {
          centerline,
          radiusMm: 1.25,
          spacing,
          teeth: labelled,
        })
      )
        .sort((x, y) => x.distanceMm - y.distanceMm)
        .slice(0, 4)
        .map((row) => ({
          name: nameOf(teeth.find((tooth) => tooth.id === row.id)!),
          distanceMm: row.distanceMm,
          side,
        }));
      setCanalDistances((current) =>
        [...current.filter((row) => row.side !== side), ...rows].sort(
          (x, y) => x.distanceMm - y.distanceMm,
        ),
      );
      setCanalStatus('');
    } catch (e) {
      setCanalStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setCanalBusy(false);
    }
  };

  // Adding a tooth the model missed -----------------------------------------
  const [addPick, setAddPick] = useState<number | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [addStatus, setAddStatus] = useState('');
  /** Outline the tooth under `seed` (scan voxel); `shown` is its number. */
  const growAt = async (seed: Vec3, shown: number, level: number) => {
    setAddBusy(true);
    setAddStatus('');
    try {
      const fdi = swapSides ? mirrorFdi(shown) : shown;
      // Upper crowns point down (inferior), lower crowns up.
      const crownDirection: 1 | -1 =
        fdiArch(fdi) === 'upper' ? (-superiorSign as 1 | -1) : superiorSign;
      // A box the tooth fits in from a click on its crown: 13 mm across,
      // 12 mm crownward and 27 mm rootward (long canine roots).
      const across = [6.5, 6.5].map((mm, k) => Math.round(mm / spacing[k]));
      const crownward = Math.round(12 / spacing[2]),
        rootward = Math.round(27 / spacing[2]);
      const zLo = crownDirection > 0 ? seed[2] - rootward : seed[2] - crownward,
        zHi = crownDirection > 0 ? seed[2] + crownward : seed[2] + rootward;
      const lo = [seed[0] - across[0], seed[1] - across[1], zLo],
        hi = [seed[0] + across[0], seed[1] + across[1], zHi];
      const start = [0, 1, 2].map((k) => Math.max(0, lo[k])) as Vec3;
      const shape = [0, 1, 2].map(
        (k) => Math.min(dimensions[k] - 1, hi[k]) - start[k] + 1,
      ) as Vec3;
      const scan = displayVoxels(await session.region(start, shape), m.volume);
      // Other teeth's voxels are off limits.
      const taken = new Uint8Array(scan.length);
      const others = rawTeeth.filter(
        (tooth) => tooth.review !== 'rejected' && tooth.id !== draftTooth?.id,
      );
      for (const groupId of new Set(others.map((tooth) => tooth.groupId))) {
        const values = new Set(
          others
            .filter((tooth) => tooth.groupId === groupId)
            .flatMap(toothValues),
        );
        const labels =
          groupId === ADDED_GROUP
            ? addedTeethRegion(addedTeeth, addedMasks, start, shape)
            : await labelRegion(groupId, start, shape);
        for (let i = 0; i < labels.length; i++)
          if (labels[i] && values.has(labels[i])) taken[i] = 1;
      }
      const grown = await compute('growTooth', {
        scan,
        taken,
        shape,
        spacing,
        seed: [seed[0] - start[0], seed[1] - start[1], seed[2] - start[2]],
        level,
        crownDirection,
      });
      if (!grown) {
        setAddStatus(t('dental.teethPanel.addNotFound'));
        return;
      }
      // Keep only the outline's own box.
      const size = [0, 1, 2].map(
        (k) => grown.max[k] - grown.min[k] + 1,
      ) as Vec3;
      const mask = new Uint8Array(size[0] * size[1] * size[2]);
      for (let z = 0; z < size[2]; z++)
        for (let y = 0; y < size[1]; y++)
          for (let x = 0; x < size[0]; x++)
            mask[(z * size[1] + y) * size[0] + x] =
              grown.mask[
                ((z + grown.min[2]) * shape[1] + y + grown.min[1]) * shape[0] +
                  x +
                  grown.min[0]
              ];
      const toScan = (v: Vec3) => v.map((c, k) => c + start[k]) as Vec3;
      setDraftTooth({
        id: draftTooth?.id ?? `added-${fdi ?? 0}-${seed.join('-')}`,
        fdi,
        start: toScan(grown.min),
        shape: size,
        runs: encodeMask(mask),
        voxels: grown.voxels,
        centroid: toScan(grown.centroid),
        bounds: { min: toScan(grown.min), max: toScan(grown.max) },
        seed,
        level,
        leaked: grown.leaked,
      });
    } catch (e) {
      setAddStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setAddBusy(false);
    }
  };
  const keepDraft = () => {
    if (!draftTooth) return;
    const { seed, level, leaked, ...tooth } = draftTooth;
    void seed;
    void level;
    void leaked;
    note({ action: 'add', teeth: [shownFdi(tooth)] });
    setAddedTeeth((current) => [...current, tooth]);
    setMissingTeeth((current) => current.filter((fdi) => fdi !== tooth.fdi));
    setDraftTooth(null);
    setSelectedIds([tooth.id]);
    setFocusId(tooth.id);
    setAddStatus(
      t('dental.teethPanel.addDone', {
        name: addedName(swapSides ? mirrorFdi(tooth.fdi) : tooth.fdi),
      }),
    );
  };
  const presentNumbers = new Set(
    teeth
      .filter((tooth) => tooth.review !== 'rejected' && tooth.id !== draftTooth?.id)
      .map((tooth) => shownFdi(tooth)),
  );
  const missingNumbers = [1, 2, 3, 4].flatMap((q) =>
    [1, 2, 3, 4, 5, 6, 7, 8]
      .map((n) => q * 10 + n)
      .filter((fdi) => !presentNumbers.has(fdi)),
  );
  const [emptyPosition, setEmptyPosition] = useState<number | null>(null);
  /** A number as shown, back to how it is stored. */
  const storedFdi = (fdi: number) => (swapSides ? mirrorFdi(fdi)! : fdi);
  const splitOf = (id: string) =>
    splits.find(
      ({ a, b }) =>
        (a.id === id || b.id === id) && !hasPair(mergedPairs, [a.id, b.id]),
    );
  const joinParts = (pairs: typeof splits) => {
    note({
      action: 'join',
      teeth: pairs.flatMap(({ a, b }) => [shownFdi(a), shownFdi(b)]),
      ...(pairs.length === 1
        ? { to: shownFdi((pairs[0].a.fdi ?? 99) <= (pairs[0].b.fdi ?? 99) ? pairs[0].a : pairs[0].b) ?? undefined }
        : {}),
    });
    const ids = pairs.map(({ a, b }): [string, string] => [a.id, b.id]);
    setMergedPairs((current) => [...current, ...ids]);
    setSeparatedPairs((current) =>
      ids.reduce((left, pair) => withoutPair(left, pair), current),
    );
  };
  const editing: ToothEditing = {
    missing: missingTeeth.map((fdi) => (swapSides ? mirrorFdi(fdi)! : fdi)),
    isJoined: (id) => mergedPairs.some((pair) => pair.includes(id)),
    otherHalf: (id) => {
      const split = splitOf(id);
      return split ? (split.a.id === id ? split.b.id : split.a.id) : null;
    },
    onNumber: (id, fdi) => {
      const from = teeth.find((tooth) => tooth.id === id);
      if (!from) return;
      const { edits, exchanged } = renumberTooth(
        teeth,
        { toothNumbers, mergedPairs, addedTeeth },
        id,
        storedFdi(fdi),
      );
      note(
        exchanged
          ? { action: 'exchange', teeth: [shownFdi(from), fdi] }
          : { action: 'number', teeth: [shownFdi(from)], to: fdi },
      );
      setToothNumbers(edits.toothNumbers);
      setMergedPairs(edits.mergedPairs);
      setAddedTeeth(edits.addedTeeth);
      setMissingTeeth((current) =>
        current.filter((item) => item !== storedFdi(fdi)),
      );
    },
    onNumberMany: (numbers) => {
      const stored = Object.fromEntries(
        Object.entries(numbers).flatMap(([id, fdi]) =>
          joinedIds(id, mergedPairs).map((part) => [part, storedFdi(fdi)]),
        ),
      );
      note({ action: 'sequence', teeth: Object.values(numbers).sort((a, b) => a - b) });
      setToothNumbers((current) => ({ ...current, ...stored }));
      setAddedTeeth((current) =>
        current.map((tooth) =>
          stored[tooth.id] ? { ...tooth, fdi: stored[tooth.id] } : tooth,
        ),
      );
    },
    onJoin: (id) => {
      const split = splitOf(id);
      if (split) joinParts([split]);
    },
    onSeparate: (id) => {
      const tooth = teeth.find((item) => item.id === id);
      const parts = joinedIds(id, mergedPairs);
      const apart = mergedPairs.filter(([a, b]) => parts.includes(a) || parts.includes(b));
      note({ action: 'separate', teeth: [tooth ? shownFdi(tooth) : null] });
      setMergedPairs((current) =>
        apart.reduce((left, pair) => withoutPair(left, pair), current),
      );
      setSeparatedPairs((current) => [...current, ...apart]);
      // Numbers given to the whole tooth would now be on every part.
      setToothNumbers((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([part]) => part === id || !parts.includes(part),
          ),
        ),
      );
    },
    onMissing: (fdi, missing) => {
      note({ action: missing ? 'missing' : 'present', teeth: [fdi] });
      setMissingTeeth((current) =>
        missing
          ? [...new Set([...current, storedFdi(fdi)])].sort((a, b) => a - b)
          : current.filter((item) => item !== storedFdi(fdi)),
      );
    },
    onOutline: (fdi) => {
      setWideView(null);
      setSheet(null);
      setMobile3D(false);
      setCanalPick(null);
      setAddStatus('');
      setTool('crosshair');
      setAddPick(fdi);
    },
    onSwapSides:
      mirrored && !swapSides
        ? () => {
            note({ action: 'swapSides' });
            setSwapSides(true);
          }
        : undefined,
    log: editLog,
    canUndo: past.length > 0,
    onUndo: undoEdit,
  };
  const addToothSection = () =>
    section(
    t('dental.addTooth.title'),
    <AddToothPanel
      fdiChoices={missingNumbers}
      picking={addPick}
      busy={addBusy}
      status={
        addStatus ||
        (editsFailed ? t('dental.teethPanel.editsSaveFailed') : '')
      }
      draft={
        draftTooth
          ? {
              fdi: swapSides ? mirrorFdi(draftTooth.fdi) : draftTooth.fdi,
              volumeMm3:
                draftTooth.voxels * spacing[0] * spacing[1] * spacing[2],
              leaked: draftTooth.leaked,
            }
          : null
      }
      added={addedTeeth.map((tooth) => ({
        id: tooth.id,
        name: addedName(swapSides ? mirrorFdi(tooth.fdi) : tooth.fdi),
      }))}
      onStart={(fdi) => {
        setCanalPick(null);
        setAddStatus('');
        setAddPick(fdi);
      }}
      onCancel={() => setAddPick(null)}
      onKeep={keepDraft}
      onAdjust={(direction) => {
        if (!draftTooth) return;
        const level = Math.min(
          0.85,
          Math.max(0.2, draftTooth.level - direction * 0.08),
        );
        void growAt(
          draftTooth.seed,
          (swapSides ? mirrorFdi(draftTooth.fdi) : draftTooth.fdi) ?? 11,
          level,
        );
      }}
      onDiscard={() => setDraftTooth(null)}
      onRemove={(id) => {
        const gone = addedTeeth.find((tooth) => tooth.id === id);
        note({ action: 'remove', teeth: [gone ? shownFdi(gone) : null] });
        setAddedTeeth((current) => current.filter((tooth) => tooth.id !== id));
        setSelectedIds((current) => current.filter((item) => item !== id));
      }}
    />,
    {
      id: 'add-tooth',
      open: !teeth.length,
      summary: addedTeeth.length
        ? t('dental.teethPanel.summaryAdded', { count: addedTeeth.length })
        : undefined,
    },
    t('dental.addTooth.introMore'),
  );

  // Before/after comparison with another scan of the same person --------------
  const [comparison, setComparison] = useState<ScanComparison | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareStatus, setCompareStatus] = useState('');
  const compareInput = useRef<HTMLInputElement>(null);
  const [linked, setLinked] = useState<LinkedScans | null>(null);
  const [linkedOpen, setLinkedOpen] = useState(false);
  /** What the other scan can settle about this one. */
  const [offer, setOffer] = useState<{
    mirrored: 'this' | 'other' | 'unknown' | null;
    numbers: Record<string, number>;
  } | null>(null);
  const [densities, setDensities] = useState<ToothDensity[] | null>(null);
  const closeComparison = () => {
    setComparison(null);
    setDensities(null);
    setLinked(null);
    setOffer(null);
    setCompareStatus('');
  };
  const compareWith = async (chosen: ScanFolderEntry) => {
    setCompareBusy(true);
    closeComparison();
    setCompareStatus(t('dental.teethPanel.compareOpening'));
    let other: LoadedVolume | null = null;
    try {
      const open = (entry: ScanFolderEntry) =>
        loadVolumeFromFolder({
          kind: ScanFolderSourceKind.FileList,
          label: entry.name,
          entries: [entry],
        });
      let entry = chosen;
      let loaded = await open(entry);
      // A file with several scans, this one first: take the next.
      const scans = loaded.volume.scanGroup?.scans;
      if (
        !chosen.group &&
        scans &&
        scans.length > 1 &&
        loaded.volume.chunked?.manifest.volume.sha256 === m.volume.sha256
      ) {
        loaded.volume.chunked.dispose();
        entry = scans[1];
        loaded = await open(entry);
      }
      setCompareEntry(loaded.volume.scanGroup ? null : entry);
      other = loaded.volume;
      const own = app.volume!;
      const fixed: ScanGrid = {
        voxels: own.voxels,
        dimensions: own.meta.dimensions,
        spacing: own.meta.spacing,
        origin: own.meta.spacing.map((v, a) => (v - spacing[a]) / 2) as Vec3,
      };
      const otherSession = other.chunked;
      const fullSpacing =
        otherSession?.manifest.volume.spacing ?? other.meta.spacing;
      const reduced =
        otherSession || Math.max(...other.meta.dimensions) <= 300
          ? { ...other.meta, voxels: other.voxels }
          : {
              ...downsampleVolumeHalf(other.voxels, other.meta.dimensions),
              spacing: other.meta.spacing.map((v) => v * 2) as Vec3,
            };
      const moving: ScanGrid = {
        voxels: reduced.voxels,
        dimensions: reduced.dimensions,
        spacing: reduced.spacing,
        origin: reduced.spacing.map((v, a) => (v - fullSpacing[a]) / 2) as Vec3,
      };
      const alignment = await alignScansInWorker(fixed, moving, (part) =>
        setCompareStatus(
          t('dental.linked.aligning', { percent: Math.round(part * 100) }),
        ),
      );
      if (alignment.quality === 'failed')
        throw new Error(t('dental.linked.failed'));
      setLinked({ fixed, moving, alignment, name: entry.name.replace(/\.cbct\.zip$/i, '') });
      const knows = Boolean(m.orientation.patientAxes);
      const otherAxes = other.meta.patientAxes;
      const flipped = !alignment.mirrored
        ? null
        : !knows && otherAxes
          ? ('this' as const)
          : knows && !otherAxes
            ? ('other' as const)
            : ('unknown' as const);
      setOffer({ mirrored: flipped, numbers: {} });

      // Teeth the model cut in two are compared whole, joined here or not.
      const ownTeeth = mergeTeethView(rawTeeth, [
        ...mergedPairs,
        ...splits.map(({ a, b }): [string, string] => [a.id, b.id]),
      ]).filter((tooth) => tooth.review !== 'rejected');
      const here = linkedScan(fixed);
      const there = linkedScan(moving);
      const back = invertPose(alignment.matrix);
      const ownFlesh = app.prepared3D?.tissue?.flesh;
      const otherFlesh = loaded.prepared3D?.tissue?.flesh;
      if (
        alignment.quality === 'good' &&
        ownFlesh !== undefined &&
        otherFlesh !== undefined
      ) {
        const source = other;
        const otherDims =
          otherSession?.manifest.volume.dimensions ?? source.meta.dimensions;
        const found: ToothDensity[] = [];
        const list = archOrder(ownTeeth);
        for (const [index, tooth] of list.entries()) {
          setCompareStatus(
            t('dental.density.checking', { n: index + 1, total: list.length }),
          );
          const box = selectionBounds(
            [tooth],
            dimensions,
            Math.ceil(3 / Math.min(...spacing)),
          )!;
          // The same place in the other scan, with room for a tooth that moved.
          const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) =>
            movePoint(
              back,
              box.start.map(
                (v, a) => (v + ((bits >> a) & 1) * box.shape[a]) * spacing[a],
              ) as Vec3,
            ),
          );
          const start = [0, 1, 2].map((a) =>
            Math.max(
              0,
              Math.floor(
                (Math.min(...corners.map((p) => p[a])) - 3) / fullSpacing[a],
              ),
            ),
          ) as Vec3;
          const shape = [0, 1, 2].map(
            (a) =>
              Math.min(
                otherDims[a],
                Math.ceil(
                  (Math.max(...corners.map((p) => p[a])) + 3) / fullSpacing[a],
                ),
              ) - start[a],
          ) as Vec3;
          if (shape.some((n) => n < 8)) {
            found.push({ id: tooth.id, compared: false, less: null, more: null });
            continue;
          }
          const crop = await readCrop(tooth.groupId, box.start, box.shape);
          const change = await compute('densityChange', {
            own: {
              scan: crop.scan,
              shape: box.shape,
              start: box.start,
              spacing,
              flesh: ownFlesh,
              empty: here.empty,
            },
            other: {
              scan: otherSession
                ? displayVoxels(
                    await otherSession.region(start, shape),
                    otherSession.manifest.volume,
                  )
                : cropVoxels(source.voxels, otherDims, start, shape),
              shape,
              start,
              spacing: fullSpacing,
              flesh: otherFlesh,
              empty: there.empty,
            },
            labels: crop.labels,
            values: toothValues(tooth),
            matrix: back,
          });
          found.push({ id: tooth.id, ...change });
        }
        if (list.length) setDensities(found);
      }

      const edits = otherSession?.caseMetadata?.edits;
      const otherParts = (
        otherSession?.caseMetadata?.state.toothInstances ?? []
      ).filter((tooth) => tooth.review !== 'rejected');
      if (!otherSession || !otherParts.length || !ownTeeth.length) {
        setCompareStatus('');
        return;
      }
      const otherSplits = await findSplitTeeth(
        otherParts,
        otherSession.manifest.volume.dimensions,
        fullSpacing,
        async (groupId, start, shape) =>
          (await otherSession.analysisRegion(
            groupId,
            start,
            shape,
          )) as Uint16Array,
        15,
        (input) => compute('sharedSurface', input),
      );
      const otherTeeth = mergeTeethView(otherParts, [
        ...(edits?.mergedPairs ?? []),
        ...otherSplits.map(({ a, b }): [string, string] => [a.id, b.id]),
      ]);
      // Numbers as the other scan would show them, sides put right.
      const swapped =
        edits?.swapSides ??
        (otherAxes
          ? numberingLooksMirrored(otherTeeth, otherAxes.left[0] < 0 ? -1 : 1)
          : false);
      const otherNumber = (tooth: ToothInstance) => {
        const fdi = edits?.toothNumbers?.[tooth.id] ?? tooth.fdi;
        return swapped ? mirrorFdi(fdi) : fdi;
      };
      const clouds = async (
        list: ToothInstance[],
        dims: Vec3,
        grid: Vec3,
        read: (groupId: string, start: Vec3, shape: Vec3) => Promise<Uint16Array>,
        fdiOf: (tooth: ToothInstance) => number | null,
        label: string,
        place: (points: Float32Array) => Float32Array,
      ) => {
        const out: ToothCloud[] = [];
        for (const [index, tooth] of list.entries()) {
          setCompareStatus(
            t('dental.teethPanel.compareReading', {
              scan: label,
              n: index + 1,
              total: list.length,
            }),
          );
          const box = selectionBounds([tooth], dims, 2)!;
          const all = await compute('toothPoints', {
            labels: await read(tooth.groupId, box.start, box.shape),
            shape: box.shape,
            start: box.start,
            spacing: grid,
            values: toothValues(tooth),
          });
          // A tooth mostly outside the other scan cannot be compared.
          const points = place(all);
          if (points.length >= 300 && points.length >= all.length * 0.3)
            out.push({ id: tooth.id, fdi: fdiOf(tooth), points });
        }
        return out;
      };
      const before = await clouds(
        ownTeeth,
        dimensions,
        spacing,
        (groupId, start, shape) => labelRegion(groupId, start, shape),
        shownFdi,
        t('dental.teethPanel.thisScan'),
        (points) => sharedPoints(points, here, there, back),
      );
      const after = await clouds(
        otherTeeth,
        otherSession.manifest.volume.dimensions,
        fullSpacing,
        async (groupId, start, shape) =>
          (await otherSession.analysisRegion(groupId, start, shape)) as Uint16Array,
        otherNumber,
        t('dental.teethPanel.otherScan'),
        (points) =>
          placePoints(
            sharedPoints(points, there, here, alignment.matrix),
            alignment.matrix,
          ),
      );
      setCompareStatus(t('dental.teethPanel.compareAligning'));
      const result = await compareInWorker(before, after, {
        aligned: true,
        voxelSizeMm: Math.max(...spacing, ...fullSpacing),
        superiorSign,
      });
      setComparison(result);
      const unnumbered = new Set(
        ownTeeth.filter((tooth) => !tooth.fdi).map((tooth) => tooth.id),
      );
      setOffer({
        mirrored: flipped,
        numbers: Object.fromEntries(
          result.teeth
            .filter((tooth) => tooth.afterFdi && unnumbered.has(tooth.beforeId))
            .map((tooth) => [tooth.beforeId, tooth.afterFdi!]),
        ),
      });
      setCompareStatus('');
    } catch (e) {
      setCompareStatus(e instanceof Error ? e.message : String(e));
    } finally {
      other?.chunked?.dispose();
      setCompareBusy(false);
    }
  };
  const takeNumbers = () => {
    if (!offer) return;
    const numbers = Object.values(offer.numbers);
    const mirrors = offer.mirrored === 'this' && !mirroredScan;
    if (mirrors) note({ action: 'mirror' });
    if (numbers.length)
      note(
        { action: 'copyNumbers', teeth: numbers },
        mirrors ? { ...caseEdits, mirroredScan: true } : caseEdits,
      );
    setToothNumbers((current) => ({
      ...current,
      ...Object.fromEntries(
        Object.entries(offer.numbers).map(([id, fdi]) => [
          id,
          (swapSides ? mirrorFdi(fdi) : fdi) ?? fdi,
        ]),
      ),
    }));
    if (offer.mirrored === 'this') setMirroredScan(true);
    setOffer({ ...offer, numbers: {} });
  };
  const compareSection = () =>
    section(
      t('dental.teethPanel.compareTitle'),
      <>
        <input
          ref={compareInput}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          aria-label={t('dental.teethPanel.compareInput')}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file)
              void compareWith({ name: file.name, relativePath: file.name, file });
          }}
        />
        <ScanComparePanel
          comparison={comparison}
          densities={densities}
          scanName={linked?.name ?? null}
          busy={compareBusy}
          status={compareStatus}
          doubtful={linked !== null && linked.alignment.quality !== 'good'}
          nameOf={(id) => {
            const number =
              offer?.numbers[id] ??
              comparison?.teeth.find((tooth) => tooth.beforeId === id)?.fdi;
            if (number) return String(number);
            const tooth = teeth.find((item) => item.id === id);
            return tooth ? nameOf(tooth) : '?';
          }}
          mirrored={
            mirroredScan && offer?.mirrored === 'this'
              ? null
              : (offer?.mirrored ?? null)
          }
          numbers={Object.keys(offer?.numbers ?? {}).length}
          onFix={takeNumbers}
          onOpen={() => compareInput.current?.click()}
          others={(app.volume?.scanGroup?.scans ?? [])
            .filter((_, index) => index !== app.volume!.scanGroup!.index)
            .map((scan) => ({
              id: scan.relativePath,
              name: scan.name.replace(/\.cbct\.zip$/i, ''),
              onCompare: () => void compareWith(scan),
            }))}
          onClose={closeComparison}
          onShowBoth={() => setLinkedOpen(true)}
          onGoToTooth={(id) => selectTooth(id, false)}
          onShowPlace={(id, voxel) => {
            selectTooth(id, false);
            setCursor({ x: voxel[0], y: voxel[1], z: voxel[2] });
            setLinkedOpen(true);
          }}
        />
      </>,
      {
        id: 'compare',
        summary: linked ? t('dental.teethPanel.summaryCompared') : undefined,
      },
      <>
        <p>{t('dental.compare.disclaimer')}</p>
        <p className="mt-1.5">{t('dental.density.about')}</p>
      </>,
    );

  const savedShapes = useMemo(() => caseState.measurements.flatMap((record) => {
    if (!record?.visible || !record.plane || !Number.isFinite(record.value) ||
        !record.points?.length || record.kind === 'density' ||
        !record.points.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) return [];
    const plane = record.plane as VolumeAxis;
    const index = record.points[0][plane === VolumeAxis.Axial ? 2 : plane === VolumeAxis.Coronal ? 1 : 0];
    return [{ record, axis: plane, index: Math.round(index), shape: {
      id: record.id,
      kind: record.kind,
      points: record.points.map(p => voxelToAxisPoint(plane, p, dimensions)),
      label: `${record.value.toFixed(2)} ${record.unit}`,
    }}];
  }), [caseState.measurements, dimensions]);
  const visibleMeasurements = [...savedShapes, ...measurements];

  // Case report (with a QR code for the share link) ----------------------------
  const openReport = () => {
    const reportWindow = window.open('', '_blank');
    const snapshots = Object.values(VolumeAxis).flatMap((a) => {
      const base = document.querySelector<HTMLCanvasElement>(
        `canvas[data-slice-canvas="${a}"]`,
      );
      if (!base || !base.width) return [];
      const canvas = document.createElement('canvas');
      canvas.width = base.width;
      canvas.height = base.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return [];
      ctx.drawImage(base, 0, 0);
      const overlay = document.querySelector<HTMLCanvasElement>(
        `canvas[data-slice-overlay="${a}"]`,
      );
      if (overlay?.width)
        ctx.drawImage(overlay, 0, 0, canvas.width, canvas.height);
      return [
        {
          label: t(`dental.views.${a}`),
          dataUrl: canvas.toDataURL('image/png'),
        },
      ];
    });
    const html = buildDentalReportHtml({
      title: `${t('dental.report.title')} — ${m.name}`,
      generatedAt: new Date(),
      scan: {
        id: m.name,
        format: m.source.formatLabel,
        dimensions: t('dental.teethPanel.voxels', {
          dims: dimensions.join(' × '),
        }),
        voxelSize: formatSpacing(spacing),
      },
      snapshots,
      measurements: visibleMeasurements.map((item) => ({
        name: item.record.name,
        value: item.shape.label ?? '',
        plane: t(`dental.views.${item.axis}`),
        slice: String(item.index + 1),
      })),
      findings: (darkCheck?.results ?? []).map(({ tooth, focal, pulp }) => ({
        fdi: shownFdi(tooth) ?? 0,
        tooth: nameOf(tooth),
        conditions: [
          ...focal.map(
            (area) =>
              t('dental.teethPanel.reportDarkArea', {
                volume: area.volumeMm3.toFixed(1),
              }),
          ),
          ...(pulp ? [] : [t('dental.teethPanel.reportNoPulp')]),
        ].join('; '),
        note: t('dental.teethPanel.reportNote'),
        bookmarked: false,
      })).concat(
        editing.missing.map((fdi) => ({
          fdi,
          tooth: localToothName(t, fdi),
          conditions: t('dental.edit.missing'),
          note: '',
          bookmarked: false,
        })),
      ),
      caseNotes: caseState.caseNotes ?? '',
      disclaimer: t('dental.report.disclaimer'),
      shareUrl: shareLink ?? undefined,
      labels: {
        scan: t('dental.report.scan'),
        format: t('dental.report.format'),
        dimensions: t('dental.report.dimensions'),
        voxelSize: t('dental.report.voxelSize'),
        generated: t('dental.report.generated'),
        views: t('dental.report.views'),
        measurements: t('dental.report.measurements'),
        measurementName: t('dental.report.name'),
        measurementValue: t('dental.report.value'),
        measurementPlane: t('dental.report.plane'),
        measurementSlice: t('dental.report.slice'),
        noMeasurements: t('dental.report.noMeasurements'),
        toothChart: t('dental.report.toothChart'),
        tooth: t('dental.report.tooth'),
        findings: t('dental.report.findings'),
        note: t('dental.report.note'),
        noFindings: t('dental.report.noFindings'),
        caseNotes: t('dental.report.caseNotes'),
        print: t('dental.report.print'),
      },
    });
    const blob = new Blob([html], { type: 'text/html' });
    if (reportWindow) {
      reportWindow.location.href = URL.createObjectURL(blob);
      return;
    }
    downloadText(html, `${m.name}-report.html`, 'text/html');
  };

  const shapes = Object.fromEntries(
    Object.values(VolumeAxis).map((a) => [
      a,
      pending
        ? []
        : visibleMeasurements
            .filter((v) => v.axis === a && v.index === cursor[indexKey(a)])
            .map((v) => v.shape),
    ]),
  );
  const toolHint =
    measureMode !== 'off'
      ? t('dental.toolbar.measureHint')
      : tool === 'window-level'
        ? t('dental.toolbar.contrastHint')
        : t('dental.toolbar.navigateHint');
  const statusText = pending
    ? t('streaming.loadingSlices')
    : outlinesLoading
      ? t('dental.teethPanel.loadingOutlines')
      : t('streaming.fullSlices');
  const statusChip = (
    <span
      role="status"
      data-testid="streaming-status"
      // Ready is the normal state, so it is only announced, not shown.
      className={
        pending
          ? 'inline-flex h-7 items-center rounded-full border border-amber-400/40 bg-slate-950/80 px-2.5 text-[11px] text-amber-100'
          : 'sr-only'
      }
    >
      {pending ? t('streaming.loadingSlices') : t('streaming.fullSlices')}
    </span>
  );

  const baseOverlays =
    pending || analysisResult?.key !== analysisKey
      ? undefined
      : analysisResult.overlays;
  // Canal marks and the intraoral outline drawn over the label overlays
  // (cheap when there are none: the overlays pass through unchanged).
  const shownOverlays = (() => {
    const out: Partial<Record<VolumeAxis, SliceImage | null>> = {
      ...(baseOverlays ?? {}),
    };
    const lines = Object.values(canals).filter(
      (line): line is { centerline: Vec3[]; lengthMm: number } => Boolean(line),
    );
    for (const a of Object.values(VolumeAxis)) {
      const size = overlaySize(a, dimensions);
      const index = cursor[indexKey(a)];
      let image = out[a];
      for (const line of lines)
        image = drawCanalMarks(
          image,
          size,
          canalSliceMarks(line.centerline, 1.25, a, index, dimensions, spacing),
        );
      const picked = (canalPick?.points ?? []).filter(
        (p) =>
          Math.abs(
            p[a === VolumeAxis.Axial ? 2 : a === VolumeAxis.Coronal ? 1 : 0] -
              index,
          ) <= 2,
      );
      if (picked.length)
        image = drawDots(
          image,
          size,
          picked.flatMap((p) => {
            const c = voxelToAxisPoint(a, p, dimensions);
            const d = 3 / Math.max(size.width, size.height);
            return [-1, 0, 1].flatMap((dx) =>
              [-1, 0, 1].map((dy) => ({
                xRatio: c.xRatio + dx * d,
                yRatio: c.yRatio + dy * d,
              })),
            );
          }),
          '#f472b6',
        );
      if (iosFit && iosShow) {
        const k = a === VolumeAxis.Axial ? 2 : a === VolumeAxis.Coronal ? 1 : 0;
        image = drawDots(
          image,
          size,
          meshPointsNearSlice(iosFit.crowns.positions, spacing, k, index).map(
            (v) => voxelToAxisPoint(a, v, dimensions),
          ),
          '#22d3ee',
        );
      }
      if (image) out[a] = image;
    }
    return out;
  })();

  const paneLabels = {
    maximize: t('dental.views.maximize'),
    restore: t('dental.views.restore'),
    previous: t('dental.views.previousSlice'),
    next: t('dental.views.nextSlice'),
    slice: t('dental.views.slice'),
  };

  const frame3D = (
    <div className="relative flex h-full flex-col">
      {iso3D ? (
        <p className="px-3 py-1 text-xs text-slate-400">
          {t('dental.teethPanel.iso3d', {
            name:
              selectedTeeth.length === 1
                ? nameOf(selectedTeeth[0])
                : t('dental.teethPanel.selectedTeeth', {
                    count: selectedTeeth.length,
                  }),
          })}
        </p>
      ) : null}
      {isoStatus ? (
        <p role="status" className="px-3 text-xs text-amber-100">
          {isoStatus}
        </p>
      ) : null}
      <ErrorBoundary area="3D view" inline>
        <VolumeViewport3D
          className="min-h-0 flex-1"
          volume={iso3D ?? app.prepared3D}
          teeth={iso3D ? null : toothLabels3D}
          onWantTeeth={
            teeth.length && !iso3D ? () => setWantTeeth3D(true) : undefined
          }
          labels={volume3DLabels}
          actions={
            compact ? undefined : (
              <PaneSizeButton
                maximized={shownPane === 'extra'}
                labels={paneLabels}
                onToggle={() => togglePane('extra')}
              />
            )
          }
        />
      </ErrorBoundary>
    </div>
  );

  const grid = (phone: boolean) => (
    <AxisViewportGrid
      className={phone ? 'h-full' : 'min-h-0 flex-1'}
      cursor={cursor}
      dimensions={dimensions}
      spacing={spacing}
      mprZoom={zoom}
      onZoomChange={setZoom}
      selectedAxis={axis}
      onSelectedAxisChange={setAxis}
      overlays={shownOverlays}
      slices={pending ? preview : result!.slices}
      hasVolume
      compact={phone}
      showAxisSelector={!phone}
      invert={invert}
      theme={appViewerTheme}
      labels={labels}
      onSelectAxis={select}
      onProbeAxis={onProbe}
      onWindowLevelDrag={
        tool === 'window-level' ? onWindowLevelDrag : undefined
      }
      onSliceStep={(a, delta) => updateIndex(a, cursor[indexKey(a)] + delta)}
      onSliceIndexChange={updateIndex}
      measureMode={measureMode}
      measurementShapes={shapes}
      onMeasurementComplete={(a, measurement) =>
        setMeasurements((v) => [
          ...v,
          {
            axis: a,
            index: cursor[indexKey(a)],
            record: createStudyMeasurement(caseState.study?.id ?? `study_${m.name}`, {
              kind: measurement.kind,
              name: t(`dental.teethPanel.measureName.${measurement.kind}`, {
                n: v.length + 1,
              }),
              points: measurement.points.map((point) =>
                axisPointToVoxel(a, point, cursor, dimensions),
              ),
              value: measurement.value,
              unit: measurement.unit,
              plane: a,
            }),
            shape: {
              id: crypto.randomUUID(),
              kind: measurement.kind,
              points: measurement.points,
              label: `${measurement.value.toFixed(2)} ${measurement.unit}`,
            },
          },
        ])
      }
      layout={layout === 'focus' ? 'focus' : 'quad'}
      extraPane={frame3D}
      maximizedPane={shownPane}
      onToggleMaximize={togglePane}
      maximizeLabels={paneLabels}
    />
  );

  // Tools pass `{ id }` and start collapsed, so the panel opens short; the
  // header shows the tool's state, and `info` explains it on request.
  const section = (
    title: string,
    children: ReactNode,
    collapse?: { id: string; summary?: ReactNode; open?: boolean },
    info?: ReactNode,
  ) => (
    <PanelSection
      title={title}
      info={info}
      id={collapse?.id}
      collapsible={Boolean(collapse)}
      defaultOpen={collapse?.open ?? false}
      summary={collapse?.summary}
    >
      {children}
    </PanelSection>
  );

  // Fixes the numbering needs: one line each, details one tap away. Cut teeth
  // are joined on opening, so only those someone checked before are left.
  const openSplits = splits.filter(
    ({ a, b }) =>
      !hasPair(mergedPairs, [a.id, b.id]) &&
      !hasPair(separatedPairs, [a.id, b.id]),
  );
  const teethNotices = (
    <>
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
      ) : swapSides ? (
        <p className="text-xs text-amber-100">
          {t('dental.teethPanel.swapped')}{' '}
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              note({ action: 'unswapSides' });
              setSwapSides(false);
            }}
          >
            {t('dental.teethPanel.undo')}
          </Button>
        </p>
      ) : null}
      {mirroredScan ? (
        <p className="text-xs text-amber-100">
          {t('dental.linked.sidesFixed')}{' '}
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              note({ action: 'unmirror' });
              setMirroredScan(false);
            }}
          >
            {t('dental.teethPanel.undo')}
          </Button>
        </p>
      ) : null}
      {openSplits.length ? (
        <PanelNotice
          more={t('dental.teethPanel.splitsDetail')}
          action={
            <Button
              variant="secondary"
              size="xs"
              onClick={() => joinParts(openSplits)}
            >
              {t('dental.teethPanel.join')}
            </Button>
          }
        >
          {t('dental.teethPanel.splitsShort', { count: openSplits.length })}
        </PanelNotice>
      ) : null}
    </>
  );

  const saveToLibrary = (
    <button
      type="button"
      disabled={!editsReady || savingVersion || fullLoading}
      onClick={() => void saveVersion()}
      title={
        host?.canSave
          ? t('embed.saveHint', { host: hostName })
          : t('library.saveHint')
      }
      className="min-h-9 touch-target flex-1 rounded border border-sky-700 bg-sky-950 px-2.5 text-xs font-medium text-sky-200 hover:bg-sky-900 disabled:opacity-50"
    >
      {savingVersion
        ? t('compare.saving')
        : host?.canSave
          ? t('embed.save', { host: hostName })
          : t('library.save')}
    </button>
  );
  const fullEditorButton = (
    <button
      type="button"
      disabled={fullLoading}
      onClick={() => void loadFull()}
      title={t('streaming.advancedHint')}
      className="min-h-9 touch-target flex-1 rounded border border-slate-600 bg-slate-800 px-2.5 text-xs hover:bg-slate-700 disabled:opacity-50"
    >
      {fullLoading ? t('streaming.loadingFull') : t('streaming.advanced')}
    </button>
  );
  const caseActions = (
    <div className="space-y-1 px-3 py-1.5">
      <div className="flex gap-2">
        {saveToLibrary}
        {fullEditorButton}
      </div>
      <p
        role="status"
        data-testid="save-status"
        className="break-words text-xs leading-4 text-slate-300 empty:hidden"
      >
        {versionMessage}
      </p>
    </div>
  );
  const teethPanel = teeth.length ? (
    <>
      {section(
        t('dental.teethPanel.title', {
          count: teeth.filter((tooth) => tooth.review !== 'rejected').length,
        }),
        <>
          <ToothArchGrid
            teeth={teeth}
            selectedIds={selectedIds}
            focusId={focusId}
            swapSides={swapSides}
            multi={multi}
            touch={compact}
            missing={editing.missing}
            activeEmpty={emptyPosition}
            onEmpty={(fdi) =>
              setEmptyPosition((current) => (current === fdi ? null : fdi))
            }
            onSelect={(id, additive) => {
              setEmptyPosition(null);
              selectTooth(id, additive);
            }}
          />
          {emptyPosition ? (
            <div className="flex h-8 items-center gap-1.5">
              <EmptyPositionControls fdi={emptyPosition} editing={editing} />
            </div>
          ) : focus ? (
            <div className="flex h-8 items-center gap-1.5">
              <button
                type="button"
                aria-label={t('dental.review.previous')}
                className="touch-target inline-flex h-8 w-8 items-center justify-center rounded border border-slate-700 hover:bg-slate-800"
                onClick={() => stepTooth(-1)}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                className="min-w-0 flex-1 truncate text-sm text-slate-100"
                title={nameOf(focus)}
                aria-live="polite"
              >
                {selectedTeeth.length > 1
                  ? t('dental.teethPanel.nSelected', {
                      count: selectedTeeth.length,
                    })
                  : focus.review === 'unreviewed'
                    ? nameOf(focus)
                    : `${nameOf(focus)} · ${reviewWord(focus)}`}
              </span>
              <button
                type="button"
                aria-label={t('dental.review.next')}
                className="touch-target inline-flex h-8 w-8 items-center justify-center rounded border border-slate-700 hover:bg-slate-800"
                onClick={() => stepTooth(1)}
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              {selectedTeeth.length > 1 ? null : (
                <ToothNumberControls
                  tooth={{ id: focus.id, shownFdi: shownFdi(focus) }}
                  used={presentNumbers}
                  editing={editing}
                />
              )}
              <Button
                variant="primary"
                size="icon"
                aria-label={t('dental.teethPanel.focusOn', {
                  name: nameOf(focus),
                })}
                title={t('dental.teethPanel.lookCloser')}
                onClick={() => setFocusTooth(focus)}
              >
                <Focus className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <p className="flex h-8 items-center text-xs text-slate-400">
              {t('dental.edit.choose')}
            </p>
          )}
          {teethNotices}
          <ToothGroupChips
            multi={multi}
            onMultiChange={setMulti}
            available={(group) =>
              teethInGroup(
                teeth.map((tooth) => ({ ...tooth, fdi: shownFdi(tooth) })),
                group,
              ).length
            }
            onPick={pickGroup}
          />
          <div className="flex items-center gap-1.5 *:first:flex-1">
            <ToothShowControl
              mode={showMode}
              hasSelection={selectedIds.length > 0}
              onChange={setShowMode}
            />
            <Toggle
              iconOnly
              label={t('dental.review.showBone')}
              disabled={showMode !== 'selected'}
              checked={bone}
              onChange={setBone}
              icon={<Bone className="h-4 w-4" aria-hidden="true" />}
              className="h-9 w-9"
            />
          </div>
        </>,
        undefined,
        t('dental.teethPanel.teethInfo'),
      )}
      {section(
        t('dental.log.title'),
        <EditLog editing={editing} />,
        {
          id: 'changes',
          summary: editLog.length || undefined,
        },
        t('dental.log.about'),
      )}
      {section(
        t('dental.review.exportTitle'),
        <ToothModelExportForm
          count={selectedTeeth.length}
          selection={selectedTeeth}
          busy={exportBusy}
          status={exportStatus}
          onExport={(request) => void exportTeeth(request)}
        />,
        {
          id: 'export',
          summary: selectedTeeth.length
            ? t('dental.teethPanel.nTeeth', { count: selectedTeeth.length })
            : undefined,
        },
        t('dental.picker.disclaimer'),
      )}
      {section(
        t('dental.teethPanel.checkTitle'),
        <div className="space-y-1.5 text-xs text-slate-300">
          <button
            type="button"
            disabled={Boolean(darkCheck && darkCheck.done < darkCheck.total)}
            onClick={() => void checkAllTeeth()}
            className="inline-flex min-h-8 touch-target w-full items-center justify-center rounded border border-slate-600 bg-slate-800 px-2.5 text-xs hover:bg-slate-700 disabled:opacity-50"
          >
            {darkCheck && darkCheck.done < darkCheck.total
              ? t('dental.teethPanel.checking', {
                  n: darkCheck.done + 1,
                  total: darkCheck.total,
                })
              : t('dental.teethPanel.checkAll')}
          </button>
          {darkCheck && darkCheck.done === darkCheck.total ? (
            darkCheck.results.length ? (
              <ul className="space-y-1">
                {darkCheck.results.map(({ tooth, focal, pulp }) => (
                  <li
                    key={tooth.id}
                    className="rounded border border-amber-400/40 bg-amber-950/30 p-1.5 text-amber-100"
                  >
                    <strong>{nameOf(tooth)}</strong>
                    {focal.map((area, index) => (
                      <span key={index} className="block">
                        {t('dental.teethPanel.darkArea', {
                          volume: area.volumeMm3.toFixed(1),
                          where:
                            area.alongTooth < 0.25
                              ? t('dental.teethPanel.where.crown')
                              : area.alongTooth < 0.5
                                ? t('dental.teethPanel.where.neck')
                                : t('dental.teethPanel.where.root'),
                        })}
                      </span>
                    ))}
                    {pulp ? null : (
                      <span className="block">
                        {t('dental.teethPanel.noPulp')}
                      </span>
                    )}
                    <Button
                      variant="secondary"
                      size="xs"
                      className="mt-1"
                      onClick={() => {
                        selectTooth(tooth.id, false);
                        setFocusTooth(tooth);
                      }}
                    >
                      {t('dental.teethPanel.focusIt')}
                    </Button>
                  </li>
                ))}
                <li className="text-[11px] text-slate-400">
                  {t('dental.teethPanel.checkConfirm')}
                </li>
              </ul>
            ) : (
              <p>
                {t('dental.teethPanel.allClear')}
              </p>
            )
          ) : null}
        </div>,
        {
          id: 'check-teeth',
          summary:
            darkCheck && darkCheck.done === darkCheck.total
              ? darkCheck.results.length
                ? t('dental.teethPanel.summaryFlagged', {
                    count: darkCheck.results.length,
                  })
                : t('dental.teethPanel.summaryClear')
              : undefined,
        },
        t('dental.teethPanel.checkHint'),
      )}
      {compareSection()}
      {section(
        t('dental.teethPanel.layers'),
        <>
          <LayerList
            rows={archOrder(teeth).map((tooth) => ({
              tooth,
              name: nameOf(tooth),
              color:
                toothColors[tooth.id] ??
                caseState.segmentGroups
                  .find((g) => g.id === tooth.groupId)
                  ?.segments.find((seg) => seg.value === tooth.value)?.color ??
                '#94a3b8',
            }))}
            hidden={hiddenTeeth}
            opacity={outlineOpacity}
            onToggle={(id) =>
              setHiddenTeeth((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onShowAll={(visible) =>
              setHiddenTeeth(
                visible ? new Set() : new Set(teeth.map((tooth) => tooth.id)),
              )
            }
            onColor={(id, color) =>
              setToothColors((current) => ({ ...current, [id]: color }))
            }
            onOpacity={setOutlineOpacity}
          />
        </>,
        { id: 'layers' },
      )}
      {section(
        t('dental.teethPanel.canalTitle'),
        <CanalPanel
          traced={{
            right: canals.right?.lengthMm ?? null,
            left: canals.left?.lengthMm ?? null,
          }}
          picking={canalPick?.side ?? null}
          pickedPoints={canalPick?.points.length ?? 0}
          busy={canalBusy}
          status={canalStatus}
          distances={canalDistances}
          onPick={(side) => {
            setCanalPick({ side, points: [] });
            setTool('crosshair');
            if (compact) setSheet(null);
          }}
          onCancel={() => setCanalPick(null)}
          onClear={(side) => {
            setCanals((current) => ({ ...current, [side]: undefined }));
            setCanalDistances((current) =>
              current.filter((row) => row.side !== side),
            );
          }}
        />,
        {
          id: 'canal',
          summary:
            canals.right || canals.left
              ? t('dental.teethPanel.summaryTraced', {
                  count: Number(Boolean(canals.right)) + Number(Boolean(canals.left)),
                })
              : undefined,
        },
        t('dental.canal.hint'),
      )}
      {section(
        t('dental.teethPanel.iosTitle'),
        <div className="space-y-1.5 text-xs text-slate-300">
          <label className="inline-flex min-h-8 touch-target w-full cursor-pointer items-center justify-center rounded border border-slate-600 bg-slate-800 px-2.5 hover:bg-slate-700">
            {iosBusy
              ? t('dental.teethPanel.iosBusy')
              : selectedTeeth.length
                ? t('dental.teethPanel.iosImportSelected', {
                    count: selectedTeeth.length,
                  })
                : t('dental.teethPanel.iosImportAll')}
            <input
              type="file"
              aria-label={t('dental.teethPanel.iosInput')}
              accept=".stl,.ply,.obj"
              className="sr-only"
              disabled={iosBusy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importIntraoral(file);
                e.target.value = '';
              }}
            />
          </label>
          {iosStatus ? <p role="status">{iosStatus}</p> : null}
          {iosFit ? (
            <div className="space-y-1 rounded border border-cyan-500/40 bg-cyan-950/30 p-2 text-cyan-50">
              <p>
                {t('dental.teethPanel.iosFit', {
                  name: iosName,
                  rms: iosFit.rms.toFixed(2),
                  inliers: Math.round(iosFit.inlierRatio * 100),
                  mean: iosFit.deviation.mean.toFixed(2),
                  p95: iosFit.deviation.p95.toFixed(2),
                })}
              </p>
              {iosFit.rms > 0.3 || iosFit.inlierRatio < 0.3 ? (
                <p className="text-amber-200">
                  {t('dental.teethPanel.iosPoor')}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                <Toggle label={t('dental.teethPanel.iosShow')} checked={iosShow} onChange={setIosShow} />
                <Toggle label={t('dental.teethPanel.iosUse')} checked={iosUse} onChange={setIosUse} />
              </div>
            </div>
          ) : null}
        </div>,
        {
          id: 'intraoral',
          summary: iosFit ? t('dental.teethPanel.summaryAligned') : undefined,
        },
        t('dental.teethPanel.iosHint'),
      )}
      {addToothSection()}
    </>
  ) : (
    <>
      {section(
        t('dental.teethPanel.teeth'),
        <p className="text-xs text-slate-400">
          {t('dental.teethPanel.noTeeth')}
        </p>,
      )}
      {addToothSection()}
      {compareSection()}
    </>
  );

  const contrastPanel = section(
    t('dental.toolbar.contrast'),
    <>
      <RangeField
        label={t('streaming.window')}
        aria-label={t('streaming.window')}
        value={wl.window}
        min={1}
        max={Math.max(
          4095,
          m.scalarRange[1] - m.scalarRange[0],
          m.display.window,
        )}
        onChange={(window) => setWl((v) => ({ ...v, window }))}
      />
      <RangeField
        label={t('streaming.level')}
        aria-label={t('streaming.level')}
        value={wl.level}
        min={Math.min(-1024, m.scalarRange[0])}
        max={Math.max(4095, m.scalarRange[1])}
        onChange={(level) => setWl((v) => ({ ...v, level }))}
      />
    </>,
    { id: 'contrast' },
    t('dental.teethPanel.contrastHint'),
  );

  const share = shareLink ? (
    <>
      <button
        type="button"
        onClick={() => void copyShareLink()}
        title={
          focus
            ? t('dental.teethPanel.shareHintTooth', { name: nameOf(focus) })
            : t('dental.teethPanel.shareHint')
        }
        className="inline-flex min-h-8 touch-target w-full items-center justify-center gap-2 rounded border border-slate-600 bg-slate-800 px-2.5 text-xs hover:bg-slate-700"
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
        {t('dental.teethPanel.copyLink')}
      </button>
      <input
        readOnly
        aria-label={t('dental.teethPanel.shareLink')}
        value={shareLink}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-9 w-full rounded border border-slate-700 bg-slate-950 px-2 font-mono text-[11px] text-slate-300"
      />
      {copied ? (
        <p role="status" className="text-xs text-slate-300">
          {copied}
        </p>
      ) : null}
    </>
  ) : null;

  const wideButton = (
    view: 'panorama' | 'model',
    icon: ReactNode,
    label: string,
  ) => (
    <button
      type="button"
      onClick={() => setWideView(view)}
      className="inline-flex min-h-8 touch-target flex-1 items-center justify-center gap-1.5 rounded border border-slate-600 bg-slate-800 px-2.5 text-xs hover:bg-slate-700"
    >
      {icon}
      {label}
    </button>
  );
  const wideButtons = (
    <div className="flex gap-2 border-b border-slate-800 px-3 py-1.5">
      {wideButton(
        'panorama',
        <ScanLine className="h-4 w-4" aria-hidden="true" />,
        t('dental.panorama.open'),
      )}
      {teeth.length
        ? wideButton(
            'model',
            <Box className="h-4 w-4" aria-hidden="true" />,
            t('dental.model3d.open3d'),
          )
        : null}
    </div>
  );

  const scanPanel = section(
    t('dental.teethPanel.scan'),
    <>
      <p className="text-xs text-slate-300">
        {t('dental.teethPanel.scanInfo', {
          dims: dimensions.join(' × '),
          spacing: formatSpacing(spacing),
        })}
      </p>
      <RoundedNote meta={m.volume} />
      {share}
    </>,
    { id: 'scan' },
    <>
      {shareLink ? null : <p>{t('dental.teethPanel.shareLocal')}</p>}
      {calibrated ? null : (
        <p className="mt-1.5">
          {t('dental.overview.uncalibrated')}{' '}
          {t('dental.overview.uncalibratedMore')}
        </p>
      )}
    </>,
  );

  const errorBanner = error ? (
    <p
      role="alert"
      className="border-b border-rose-500/30 bg-rose-950/40 px-3 py-2 text-sm text-rose-200"
    >
      {error}
    </p>
  ) : null;

  const focusModal = focusTooth ? (
    <ErrorBoundary area="tooth focus" inline>
      <ToothFocusView
        key={focusTooth.id}
        tooth={teeth.find((tooth) => tooth.id === focusTooth.id) ?? focusTooth}
        name={nameOf(focusTooth)}
        allTeeth={teeth}
        dims={dimensions}
        spacing={spacing}
        superiorSign={superiorSign}
        flesh={app.prepared3D?.tissue?.flesh}
        read={readCrop}
        windowLevel={wl}
        onClose={() => setFocusTooth(null)}
        onJump={(voxel) => setCursor({ x: voxel[0], y: voxel[1], z: voxel[2] })}
      />
    </ErrorBoundary>
  ) : null;

  const linkedModal =
    linkedOpen && linked ? (
      <ErrorBoundary area="linked scans" inline>
        <LinkedScansView
          scans={linked}
          superiorSign={superiorSign}
          start={[cursor.x, cursor.y, cursor.z]}
          dims={dimensions}
          spacing={spacing}
          compact={compact}
          onClose={() => setLinkedOpen(false)}
          onJump={(voxel) => {
            setCursor({ x: voxel[0], y: voxel[1], z: voxel[2] });
            setMobile3D(false);
            setSheet(null);
            setLinkedOpen(false);
          }}
        />
      </ErrorBoundary>
    ) : null;
  const wideTeeth = () =>
    teeth.map((tooth) => ({
      ...tooth,
      shownFdi: shownFdi(tooth),
      name: nameOf(tooth),
    }));
  const wideModal =
    wideView === 'panorama' ? (
      <ErrorBoundary area="panorama" inline>
        <PanoramaView
          volume={app.volume!}
          teeth={wideTeeth()}
          dims={dimensions}
          spacing={spacing}
          leftSign={leftSign}
          superiorSign={superiorSign}
          anteriorY={anteriorY}
          cursor={[cursor.x, cursor.y, cursor.z]}
          windowLevel={wl}
          wide={!compact}
          swapSides={swapSides}
          editing={editing}
          onExport={() => {
            setWideView(null);
            setExportOpen(true);
          }}
          onClose={() => setWideView(null)}
          onJump={(voxel, toothId) => {
            if (toothId) selectTooth(toothId, false, false);
            setCursor({ x: voxel[0], y: voxel[1], z: voxel[2] });
            setMobile3D(false);
            setSheet(null);
            setWideView(null);
          }}
        />
      </ErrorBoundary>
    ) : wideView === 'model' ? (
      <ErrorBoundary area="3D teeth" inline>
        <Suspense fallback={null}>
          <TeethModelView
            // Built once per set of teeth; joined parts are one solid.
            key={mergedPairs.map((pair) => pair.join('+')).join()}
            teeth={wideTeeth()}
            dims={dimensions}
            spacing={spacing}
            leftSign={leftSign}
            superiorSign={superiorSign}
            anteriorY={anteriorY}
            selectedId={focusId}
            read={labelRegion}
            onClose={() => setWideView(null)}
            onShow={(id) => {
              selectTooth(id, false);
              setMobile3D(false);
              setSheet(null);
              setWideView(null);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    ) : null;

  const dataAttributes = {
    'data-testid': 'progressive-viewer',
    'data-bytes-read': session.stats.bytesRead,
    'data-cache-bytes': session.stats.cacheBytes,
    'data-cache-limit': session.stats.cacheLimitBytes,
    'data-decoded-chunks': session.stats.decodedChunks,
  };

  if (!compact)
    return (
      <main
        className="relative flex h-dvh flex-col overflow-hidden bg-slate-950 text-slate-100"
        {...dataAttributes}
      >
        <DentalToolbar
          scanLabel={m.name}
          formatLabel={`${dimensions.join(' × ')} · ${formatSpacing(spacing)}`}
          status={statusChip}
          activeTool={tool}
          presets={presets}
          activePresetId={activePresetId}
          invert={invert}
          zoom={zoom}
          layout={layout}
          sidebarVisible={sidebar}
          onToolChange={setTool}
          onPresetChange={applyPreset}
          onInvertChange={setInvert}
          onZoomChange={setZoom}
          onLayoutChange={(next) => {
            setMaximizedPane(null);
            setLayout(next);
          }}
          onReport={openReport}
          onExportPackage={() => setExportOpen(true)}
          onClose={fullLoading ? undefined : app.resetViewer}
          onSidebarVisibleChange={setSidebar}
        />
        {errorBanner}
        <div className="flex min-h-0 flex-1">
          {grid(false)}
          {sidebar ? (
            <aside
              aria-label={t('dental.teethPanel.casePanel')}
              className="flex w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-950 xl:w-96"
            >
              <ErrorBoundary area="side panel" inline>
                <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto">
                  {scanSwitcher}
                  {wideButtons}
                  {teethPanel}
                  {contrastPanel}
                  {scanPanel}
                </div>
                <div className="shrink-0 border-t border-slate-800">
                  {caseActions}
                </div>
              </ErrorBoundary>
            </aside>
          ) : null}
        </div>
        <ViewerStatusBar
          cursor={cursor}
          spacing={spacing}
          windowLevel={wl}
          probe={probe}
          toolHint={outlinesLoading ? statusText : toolHint}
        />
        {focusModal}
        {wideModal}
        {linkedModal}
        {exportDialog}
      </main>
    );

  const mobileView: MobileView = mobile3D ? '3d' : axis;
  return (
    <main
      className="relative flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-slate-100"
      {...dataAttributes}
    >
      <MobileTopBar
        scanLabel={m.name}
        view={mobileView}
        onViewChange={(view) => {
          if (view === '3d') return setMobile3D(true);
          setMobile3D(false);
          setAxis(view);
        }}
      />
      {errorBanner}
      <div className="relative min-h-0 flex-1 bg-black">
        {mobile3D ? frame3D : grid(true)}
        <div
          className={cn(
            'pointer-events-none absolute right-2 top-1.5 z-20 flex flex-wrap justify-end gap-1',
            mobile3D && 'hidden',
          )}
        >
          {statusChip}
          {focus ? (
            <span className="rounded-full border border-yellow-400/50 bg-slate-950/80 px-2.5 py-1 text-[11px] text-yellow-100">
              {selectedTeeth.length > 1
                ? t('dental.teethPanel.nTeeth', { count: selectedTeeth.length })
                : nameOf(focus)}
            </span>
          ) : null}
        </div>
        {tool !== 'crosshair' ? (
          <div className="pointer-events-none absolute inset-x-0 top-9 z-30 flex justify-center px-3">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-sky-500/60 bg-slate-950/90 py-1 pl-3 pr-1 text-xs text-sky-100 shadow-lg">
              <span>{toolHint}</span>
              <button
                type="button"
                onClick={() => setTool('crosshair')}
                className="h-8 rounded-full bg-sky-500 px-3 font-semibold text-slate-950"
              >
                {t('dental.teethPanel.ok')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <MobileDock
        activeSheet={sheet}
        navigateActive={tool === 'crosshair'}
        measureActive={measureMode !== 'off'}
        contrastActive={tool === 'window-level'}
        chartCount={selectedIds.length}
        chartLabel={t('dental.teethPanel.teeth')}
        onNavigate={() => {
          setTool('crosshair');
          setSheet(null);
        }}
        onSheetChange={setSheet}
      />
      {sheet ? (
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 z-40',
            sheet === 'contrast' ? 'bg-transparent' : 'bg-slate-950/30',
          )}
          onClick={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'measure' ? (
        <BottomSheet
          title={t('dental.measures.title')}
          onClose={() => setSheet(null)}
        >
          <div className="grid grid-cols-2 gap-2">
            {MEASURE_TOOLS.map((item) => (
              <MobileActionButton
                key={item.tool}
                icon={<item.icon className="h-5 w-5" aria-hidden="true" />}
                label={t(`dental.toolbar.${item.labelKey}`)}
                active={tool === item.tool}
                onClick={() => {
                  setTool(item.tool);
                  setSheet(null);
                  setMobile3D(false);
                }}
              />
            ))}
          </div>
        </BottomSheet>
      ) : null}
      {sheet === 'contrast' ? (
        <BottomSheet
          title={t('dental.presets.title')}
          onClose={() => setSheet(null)}
        >
          <div className="grid grid-cols-3 gap-2">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={activePresetId === preset.id}
                onClick={() => applyPreset(preset.id)}
                className={cn(
                  'h-12 rounded-lg border px-1 text-xs font-medium transition',
                  activePresetId === preset.id
                    ? 'border-sky-500 bg-sky-500/15 text-sky-100'
                    : 'border-slate-700 bg-slate-950 text-slate-200 active:bg-slate-800',
                )}
              >
                {t(`dental.presets.${preset.id}`)}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <MobileActionButton
              icon={<SunMoon className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.invert')}
              active={invert}
              onClick={() => setInvert((v) => !v)}
            />
            <MobileActionButton
              icon={
                <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              }
              label={t('dental.toolbar.contrastDrag')}
              active={tool === 'window-level'}
              onClick={() => {
                setTool('window-level');
                setSheet(null);
              }}
            />
          </div>
          <div className="mt-3 space-y-2">
            <RangeField
              label={t('streaming.window')}
              aria-label={t('streaming.window')}
              value={wl.window}
              min={1}
              max={Math.max(
                4095,
                m.scalarRange[1] - m.scalarRange[0],
                m.display.window,
              )}
              onChange={(window) => setWl((v) => ({ ...v, window }))}
            />
            <RangeField
              label={t('streaming.level')}
              aria-label={t('streaming.level')}
              value={wl.level}
              min={Math.min(-1024, m.scalarRange[0])}
              max={Math.max(4095, m.scalarRange[1])}
              onChange={(level) => setWl((v) => ({ ...v, level }))}
            />
          </div>
        </BottomSheet>
      ) : null}
      {sheet === 'chart' ? (
        <BottomSheet
          title={t('dental.teethPanel.teeth')}
          onClose={() => setSheet(null)} tall>
          <ErrorBoundary area="teeth panel" inline>
            <div className="-mx-3">
              {scanSwitcher}
              {caseActions}
              {teethPanel}
            </div>
          </ErrorBoundary>
        </BottomSheet>
      ) : null}
      {sheet === 'more' ? (
        <BottomSheet
          title={t('dental.toolbar.more')}
          onClose={() => setSheet(null)}
          tall
        >
          <div className="grid grid-cols-2 gap-2">
            <MobileActionButton
              icon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.panorama.open')}
              onClick={() => setWideView('panorama')}
            />
            {teeth.length ? (
              <MobileActionButton
                icon={<Box className="h-5 w-5" aria-hidden="true" />}
                label={t('dental.model3d.open3d')}
                onClick={() => setWideView('model')}
              />
            ) : null}
            <MobileActionButton
              icon={<FileText className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.report')}
              onClick={openReport}
            />
            <MobileActionButton
              icon={<FileArchive className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.exportPackage')}
              onClick={() => {
                setSheet(null);
                setExportOpen(true);
              }}
            />
            <MobileActionButton
              icon={<Smartphone className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.overview.tilt')}
              active={tilt.state === 'on'}
              onClick={() => {
                if (tilt.state === 'on') return tilt.stop();
                void tilt.start();
              }}
            />
            <MobileActionButton
              icon={<Expand className="h-5 w-5" aria-hidden="true" />}
              label={
                fullLoading ? t('streaming.loadingFull') : t('streaming.advanced')
              }
              disabled={fullLoading}
              onClick={() => void loadFull()}
            />
            <MobileActionButton
              icon={<LogOut className="h-5 w-5" aria-hidden="true" />}
              label={t('streaming.close')}
              disabled={fullLoading}
              onClick={() => app.resetViewer()}
            />
          </div>
          {tilt.state === 'off' ? null : (
            <p role="status" className="mt-2 text-xs text-slate-300">
              {t(`dental.overview.tiltState.${tilt.state}`)}
            </p>
          )}
          <div className="-mx-3 mt-2">
            {scanSwitcher}
            {scanPanel}
          </div>
        </BottomSheet>
      ) : null}
      {focusModal}
      {wideModal}
      {linkedModal}
      {exportDialog}
    </main>
  );
}
