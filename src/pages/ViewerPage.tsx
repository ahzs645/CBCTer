import { useEmbeddedHost } from '../app/sources/embeddedHost';
import { sendVersionToHost } from '../app/sources/hostSave';
import {
  BUNDLED_DETECTOR,
  type DetectorEvent,
  type DetectorInfo,
  type DetectorStatus,
} from '../lib/segmentation/reviewDetector';
import type { DetectorWindow } from '../lib/segmentation/scanWindow';
import { archAxesFromMeta } from '../lib/segmentation/toothFdi';
import type { DetectorControls } from '../components/dental/DetectorReview';
import type { ToothYoloRequest } from '../workers/toothSegYolo.worker';
import {
  comparisonSlice,
  compareCounts,
  outlinePair,
  readLabels,
} from '../lib/case/compareOutlines';
import type { CompareControls } from '../components/dental/OutlineComparison';
import { selectModelResult } from '../lib/project/modelExport';
import { ToothReviewPanel } from '../components/dental/ToothReviewPanel';
import { mergeModelResult } from '../lib/case/importModelResult';
import { analysisBudgetBytes } from '../lib/import/scanPackage';
import {
  summarizeTeeth,
  splitTooth,
  mergeTeeth,
  FDI_NUMBERS,
} from '../lib/case/teeth';
import type { ToothInstance } from '../lib/case/types';
import {
  buildIsolatedVolume,
  cropVolume,
  hideTeethInPreview,
  mirrorFdi,
  numberingLooksMirrored,
  findSplitTeeth,
  overlappingTeeth,
  selectionBounds,
  selectionIds,
  teethInGroup,
  toothValues,
  type ToothGroupId,
} from '../lib/case/toothSelection';
import {
  buildToothModelZip,
  type ToothCropReader,
} from '../lib/case/toothExport';
import { ToothFocusView } from '../components/dental/ToothFocusView';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { buildShareLink } from '../app/shareLink';
import type { ToothModelRequest } from '../components/dental/ToothPicker';
import { bindVolume, assertProjectBinding } from '../lib/case/binding';
import type { CaseWorkspace } from '../lib/case/types';
import ProgressiveViewerPage, {
  type StreamingViewState,
} from './ProgressiveViewerPage';
import {
  ArrowLeft,
  Box,
  Camera,
  FileArchive,
  Maximize2,
  Minimize2,
  FileText,
  FolderInput,
  Layers,
  Layers3,
  PanelRightClose,
  ScanLine,
  SlidersHorizontal,
  SunMoon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ViewerApp } from '../app/useViewerApp';
import { useCompactViewerLayout } from '../app/viewer-layout';
import { Button } from '../components/Button';
import { ViewerSidebar } from '../components/ViewerSidebar';
import { DentalToolbar } from '../components/dental/DentalToolbar';
import { MeasurementsPanel } from '../components/dental/MeasurementsPanel';
import {
  BottomSheet,
  MobileActionButton,
  MobileDock,
  MobileTopBar,
  type MobileSheet,
  type MobileView,
} from '../components/dental/MobileChrome';
import { ExportPackageDialog } from '../components/dental/ExportPackageDialog';
import { PackageLevelSwitch } from '../components/dental/PackageLevelSwitch';
import { ShortcutsDialog } from '../components/dental/ShortcutsDialog';
import {
  type ScanPackageContents,
  scanPackageFileName,
} from '../lib/import/scanPackage';
import { packScanPackage } from '../lib/import/scanPackageZip';
import {
  type Dentition,
  ToothChartPanel,
} from '../components/dental/ToothChartPanel';
import {
  DENTAL_TOOLS,
  type DentalLayout,
  MEASURE_TOOLS,
  measureModeForTool,
} from '../components/dental/tools';
import { ViewerStatusBar } from '../components/dental/ViewerStatusBar';
import { RangeField } from '../components/RangeField';
import {
  AxisViewportGrid,
  type AxisViewportPaneId,
  type CompletedSliceMeasurement,
  type SliceMeasurementShape,
  ViewportFrame,
  VolumeViewport3D,
  type VolumeViewport3DHandle,
} from '../viewer';
import {
  appViewerTheme,
  useAxisViewportLabels,
  useVolumeViewport3DLabels,
} from '../app/viewer-i18n';
import { APP_ROUTES, PLANE_COLORS } from '../constants';
import {
  createEmptyStudyState,
  createFullCropBounds,
  createStudyAnnotation,
  createStudyImageLayer,
  createStudyMeasurement,
  createStudyMask,
  createStudySegment,
  createStudySegmentGroup,
  createStudySurface,
  normalizeStudyState,
} from '../domain/studyState';
import type {
  ScanStudy,
  StudyMeasurement,
  StudyState,
  StudyTool,
  ToothCondition,
  ToothFinding,
} from '../domain/types';
import {
  buildDentalReportHtml,
  formatMeasurementValue,
  measurementSliceNumber,
  measurementsToCsv,
  toothFindingsToCsv,
} from '../lib/dental/report';
import { useUnsavedWarning } from '../app/useUnsavedWarning';
import { applyStreamedCorrections } from '../lib/case/applyCorrections';
import { compute } from '../lib/dental/computeClient';
import {
  composeSnapshots,
  downloadBlob,
  downloadCanvas,
  downloadText,
  renderSliceSnapshot,
  type SnapshotShape,
} from '../lib/dental/snapshot';
import {
  toggleToothCondition,
  toothConditionDefinition,
  toothName,
  upsertToothFinding,
} from '../lib/dental/toothChart';
import {
  computeDentalWindowPresets,
  type DentalWindowPresetId,
} from '../lib/dental/windowPresets';
import { createAppId } from '../domain/ids';
import { useTranslation } from '../i18n';
import { densityStats } from '../lib/measurements/geometry';
import {
  buildProjectArchive,
  loadLatestProject,
  projectArchiveName,
  readProjectArchive,
  type ProjectArchive,
} from '../lib/project';
import {
  latestForVolume,
  openVersionWorkspace,
  saveEditorVersion,
} from '../lib/project/scanLibrary';
import {
  countMaskVoxels,
  extractLabelmapOverlayImage,
  extractMaskOverlayImage,
  fillMaskHoles,
  keepLargestMaskComponent,
  removeSmallComponentsPerLabel,
  regionGrowMask,
  thresholdVolume,
} from '../lib/segmentation/maskOperations';
import {
  axisPointToVoxel,
  labelmapToMask,
  paintLabelmapStroke,
} from '../lib/segmentation/paintBrush';
import { maskToAsciiPly } from '../lib/segmentation/maskMesh';
import { maskToBinaryStl } from '../lib/segmentation/maskMesh';
import { maskProjectionDataUrl } from '../lib/segmentation/maskPreview';
import { FDI_NUMBERING } from '../lib/segmentation/fdiNumbering';
import { addManualToothItem } from '../lib/segmentation/manualToothLibrary';
import {
  keepLargestMaskComponentInWorker,
  splitMaskComponentsInWorker,
} from '../lib/segmentation/runMaskWorker';
import {
  extractTissueOverlayImage,
  TISSUE_PRESETS,
  type TissuePresetId,
} from '../lib/segmentation/tissuePresets';
import {
  type DentalAnatomyProgress,
  segmentDentalAnatomy,
} from '../lib/segmentation/dentalSegmentation';
import { buildAnatomySurfaceArchive } from '../lib/segmentation/anatomyExport';
import {
  buildDentalSegmentGroup,
  type DentalClassStat,
  summarizeDentalLabels,
  summarizeDentalVariant,
} from '../lib/segmentation/dentalSegmentGroup';
import {
  getDentalSegVariant,
  UNIVERSAL_FDI_BY_VALUE,
  type DentalSegVariantId,
} from '../lib/segmentation/dentalSegVariants';
import {
  FACE_SURFACE_COLOR,
  softTissueMask,
} from '../lib/segmentation/faceSurface';
import {
  generateSurfaceInWorker,
  type SurfaceGenerationQuality,
} from '../lib/surface';
import type { SurfaceMeshPreview } from '../lib/volume/three-preview';
import { resampleLabelmap } from '../lib/volume';
import { VolumeAxis, type SliceImage, type Vec3 } from '../types';
import { cn } from '../utils/cn';

interface ViewerPageProps {
  app: ViewerApp;
}

type MaskBufferMap = Record<string, Uint8Array>;
type SurfaceBlobMap = Record<string, Blob>;
type SurfaceUrlMap = Record<string, string>;
type LabelmapBufferMap = Record<string, Uint8Array>;
type TissueOverlayMode = 'off' | 'interpretation';
type AnatomyHistoryEntry = {
  scanId: string;
  createdAt: number;
  labelmap: Uint16Array;
  stats: ReturnType<typeof summarizeDentalLabels>;
  groupName?: string;
};
type SliceProbe = {
  axis: VolumeAxis;
  voxel: [number, number, number];
  value: number;
  label?: string;
} | null;
type ManualToothRecoveryTarget = {
  fdi: number;
  fdiName: string;
  source?: string;
  createdAt?: number;
};

interface MaskSnapshot {
  toothSelection?: string[];
  toothVisibility?: StudyState['toothVisibility'];
  outlineComparison?: StudyState['outlineComparison'];
  activeSegmentGroupId?: string;
  toothInstances?: StudyState['toothInstances'];
  analysisLayers?: StudyState['analysisLayers'];
  analysisModels?: StudyState['analysisModels'];
  selectedInstanceId?: string;
  analysisRevisions?: StudyState['analysisRevisions'];
  toothFindings: StudyState['toothFindings'];
  masks: StudyState['masks'];
  segmentGroups: StudyState['segmentGroups'];
  activeMaskId?: string;
  buffers: MaskBufferMap;
  labelmaps: LabelmapBufferMap;
}

interface MaskEditSession {
  snapshot: MaskSnapshot;
  maskId: string;
  buffer: Uint8Array;
  labelmapGroupId?: string;
  labelmap?: Uint16Array;
  segmentValue?: number;
  touched: Set<number>;
  lastVoxel?: [number, number, number];
}

function cloneMaskBuffers(buffers: MaskBufferMap): MaskBufferMap {
  return Object.fromEntries(
    Object.entries(buffers).map(([id, buffer]) => [id, new Uint8Array(buffer)]),
  );
}

function volumeMaskDims(dimensions: [number, number, number]): [number, number, number] {
  return [dimensions[2], dimensions[1], dimensions[0]];
}

function sameVec3(
  left: [number, number, number],
  right: [number, number, number],
): boolean {
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}

function byteRangeToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function uint16ArrayToBytes(values: Uint16Array): Uint8Array {
  return new Uint8Array(
    values.buffer.slice(
      values.byteOffset,
      values.byteOffset + values.byteLength,
    ),
  );
}

function bytesToUint16Array(bytes: Uint8Array): Uint16Array {
  const copy = new Uint8Array(bytes);
  return new Uint16Array(copy.buffer);
}

function summarizeSegmentGroupLabels(
  labelmap: Uint16Array,
  group: StudyState['segmentGroups'][number],
  spacing: [number, number, number],
): DentalClassStat[] {
  const counts = new Map<number, number>();
  for (let index = 0; index < labelmap.length; index += 1) {
    const value = labelmap[index];
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const voxelMm3 = spacing[0] * spacing[1] * spacing[2];
  return group.segments.map((segment) => {
    const voxelCount = counts.get(segment.value) ?? 0;
    return {
      value: segment.value,
      key: String(segment.value),
      name: segment.name,
      color: segment.color,
      voxelCount,
      volumeMm3: voxelCount * voxelMm3,
    };
  });
}

function buildLabelmapBuffers(
  groups: StudyState['segmentGroups'],
  maskBuffers: MaskBufferMap,
  voxelCount: number,
): LabelmapBufferMap {
  const labelmaps: LabelmapBufferMap = {};
  for (const group of groups) {
    const labelmap = new Uint16Array(voxelCount);
    for (const segment of group.segments) {
      if (!segment.maskId) continue;
      const mask = maskBuffers[segment.maskId];
      if (!mask) continue;
      for (let index = 0; index < Math.min(mask.length, labelmap.length); index += 1) {
        if (mask[index]) labelmap[index] = segment.value;
      }
    }
    labelmaps[group.id] = uint16ArrayToBytes(labelmap);
  }
  return labelmaps;
}

function maskToLabelmap(mask: Uint8Array, value: number): Uint16Array {
  const labelmap = new Uint16Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index]) labelmap[index] = value;
  }
  return labelmap;
}

function clampIndex(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

function pointInPolygon(
  point: { xRatio: number; yRatio: number },
  polygon: Array<{ xRatio: number; yRatio: number }>,
): boolean {
  let inside = false;
  for (
    let index = 0, previous = polygon.length - 1;
    index < polygon.length;
    previous = index, index += 1
  ) {
    const currentPoint = polygon[index];
    const previousPoint = polygon[previous];
    if (
      currentPoint.yRatio > point.yRatio !== previousPoint.yRatio > point.yRatio &&
      point.xRatio <
        ((previousPoint.xRatio - currentPoint.xRatio) *
          (point.yRatio - currentPoint.yRatio)) /
          (previousPoint.yRatio - currentPoint.yRatio || Number.EPSILON) +
          currentPoint.xRatio
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInMeasurementRoi(
  point: { xRatio: number; yRatio: number },
  roi: CompletedSliceMeasurement['densityRoi'],
): boolean {
  if (!roi) return false;
  if (roi.kind === 'polygon') return pointInPolygon(point, roi.points);
  const [first, second] = roi.points;
  if (!first || !second) return false;
  const centerX = (first.xRatio + second.xRatio) / 2;
  const centerY = (first.yRatio + second.yRatio) / 2;
  const radiusX = Math.abs(second.xRatio - first.xRatio) / 2;
  const radiusY = Math.abs(second.yRatio - first.yRatio) / 2;
  if (radiusX <= 0 || radiusY <= 0) return false;
  const normalizedX = (point.xRatio - centerX) / radiusX;
  const normalizedY = (point.yRatio - centerY) / radiusY;
  return normalizedX * normalizedX + normalizedY * normalizedY <= 1;
}

function blankSeedOverlay(
  axis: VolumeAxis,
  dimensions: [number, number, number],
  spacing: [number, number, number],
): SliceImage {
  const [width, height, depth] = dimensions;
  const shape =
    axis === VolumeAxis.Axial
      ? { width, height }
      : axis === VolumeAxis.Coronal
        ? { width, height: depth }
        : { width: height, height: depth };
  const displayAspect =
    axis === VolumeAxis.Axial
      ? spacing[0] / spacing[1] || 1
      : axis === VolumeAxis.Coronal
        ? spacing[0] / spacing[2] || 1
        : spacing[1] / spacing[2] || 1;
  return {
    ...shape,
    data: new Uint8ClampedArray(shape.width * shape.height * 4),
    displayAspect,
    pixelated: true,
  };
}

function drawMarkerPixel(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  color: [number, number, number],
): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const offset = (y * width + x) * 4;
  data[offset] = color[0];
  data[offset + 1] = color[1];
  data[offset + 2] = color[2];
  data[offset + 3] = 235;
}

function withWatershedSeedMarkers(
  image: SliceImage | null,
  axis: VolumeAxis,
  cursor: { x: number; y: number; z: number },
  dimensions: [number, number, number],
  spacing: [number, number, number],
  seeds: StudyState['maskWorkflow']['watershedSeeds'],
): SliceImage | null {
  if (seeds.length === 0) return image;
  const overlay = image
    ? { ...image, data: new Uint8ClampedArray(image.data) }
    : blankSeedOverlay(axis, dimensions, spacing);
  let drew = false;
  const [, , depth] = dimensions;
  for (const seed of seeds) {
    const [x, y, z] = seed.point;
    let sx: number;
    let sy: number;
    if (axis === VolumeAxis.Axial) {
      if (z !== cursor.z) continue;
      sx = x;
      sy = y;
    } else if (axis === VolumeAxis.Coronal) {
      if (y !== cursor.y) continue;
      sx = x;
      sy = depth - 1 - z;
    } else {
      if (x !== cursor.x) continue;
      sx = y;
      sy = depth - 1 - z;
    }
    const color: [number, number, number] =
      seed.kind === 'foreground' ? [34, 197, 94] : [248, 113, 113];
    for (let delta = -3; delta <= 3; delta += 1) {
      drawMarkerPixel(overlay.data, overlay.width, overlay.height, sx + delta, sy, color);
      drawMarkerPixel(overlay.data, overlay.width, overlay.height, sx, sy + delta, color);
    }
    drawMarkerPixel(overlay.data, overlay.width, overlay.height, sx, sy, [255, 255, 255]);
    drew = true;
  }
  return drew ? overlay : image;
}

export default function ViewerPage({ app }: ViewerPageProps) {
  const [streamingHandoff, setStreamingHandoff] = useState<{
    records: StudyMeasurement[];
    view: StreamingViewState;
  } | null>(null);
  return app.volume?.chunked ? (
    <ProgressiveViewerPage
      key={app.volume.chunked.id}
      app={app}
      session={app.volume.chunked}
      onLoadFullMeasurements={(records, view) => setStreamingHandoff({ records, view })}
    />
  ) : (
    <DenseViewerPage
      app={app}
      initialMeasurements={streamingHandoff?.records}
      initialView={streamingHandoff?.view}
    />
  );
}

function DenseViewerPage({ app, initialMeasurements = [], initialView }:
  ViewerPageProps & { initialMeasurements?: StudyMeasurement[]; initialView?: StreamingViewState }) {
  const measurementHandoff = useRef(initialMeasurements);
  // Corrections made while streaming (swap, merges, added teeth).
  const correctionsHandoff = useRef(initialView?.edits);
  const selectionHandoff = useRef(initialView);
  const viewHandoff = useRef(initialView);
  useEffect(() => {
    const view = viewHandoff.current;
    if (!view) return;
    viewHandoff.current = undefined;
    app.setCursor(view.cursor);
    app.applyWindowLevel(view.windowLevel);
    app.setMprZoom(view.zoom);
    app.setSelectedAxis(view.axis);
  }, [app]);
  const compactLayout = useCompactViewerLayout();
  const { t } = useTranslation();
  const axisLabels = useAxisViewportLabels();
  const volume3DLabels = useVolumeViewport3DLabels();
  const navigate = useNavigate();
  const openTeeth = () => navigate(APP_ROUTES.teeth);
  const openPanoramic = () => navigate(APP_ROUTES.panoramic);
  const viewport3DRef = useRef<VolumeViewport3DHandle>(null);
  const [studyState, setStudyState] = useState<StudyState>(() =>
    createEmptyStudyState(),
  );
  const studyStateRef = useRef(studyState);
  useEffect(() => { studyStateRef.current = studyState; }, [studyState]);
  const [predictions, setPredictions] = useState<
    NonNullable<CaseWorkspace['predictions']>
  >([]);
  const [readyVolume, setReadyVolume] = useState<typeof app.volume>(null);
  const appRef = useRef(app);
  const streamingStartRef = useRef(Boolean(initialView));
  useEffect(() => {
    appRef.current = app;
  }, [app]);
  const workspaceRef = useRef(app.caseWorkspace);
  useEffect(() => {
    workspaceRef.current = app.caseWorkspace;
  }, [app.caseWorkspace]);
  const setCaseWorkspace = app.setCaseWorkspace;
  const [maskBuffers, setMaskBuffers] = useState<MaskBufferMap>({});
  const [labelmapBuffers, setLabelmapBuffers] = useState<LabelmapBufferMap>({});
  const [anatomyRunning, setAnatomyRunning] = useState(false);
  const [anatomyProgress, setAnatomyProgress] =
    useState<DentalAnatomyProgress | null>(null);
  const [anatomyHistory, setAnatomyHistory] = useState<AnatomyHistoryEntry[]>([]);
  const [faceRunning, setFaceRunning] = useState(false);
  const [faceProgress, setFaceProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [surfaceBlobs, setSurfaceBlobs] = useState<SurfaceBlobMap>({});
  const [surfaceUrls, setSurfaceUrls] = useState<SurfaceUrlMap>({});
  const [surfacePreviews, setSurfacePreviews] = useState<SurfaceMeshPreview[]>([]);
  const [surfaceStatus, setSurfaceStatus] = useState<string | undefined>();
  const [maskStatus, setMaskStatus] = useState<string | undefined>();
  const [tissueOverlayMode, setTissueOverlayMode] =
    useState<TissueOverlayMode>('off');
  const [visibleTissuePresets, setVisibleTissuePresets] = useState<
    Record<TissuePresetId, boolean>
  >(() =>
    Object.fromEntries(
      TISSUE_PRESETS.map((preset) => [preset.id, preset.id !== 'dentalMaterial']),
    ) as Record<TissuePresetId, boolean>,
  );
  const [sliceProbe, setSliceProbe] = useState<SliceProbe>(null);
  const [manualToothTarget, setManualToothTarget] =
    useState<ManualToothRecoveryTarget | null>(() => {
      const raw = window.localStorage.getItem('cbcter.manualToothRecovery');
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as ManualToothRecoveryTarget;
        if (typeof parsed.fdi === 'number' && parsed.fdiName) return parsed;
      } catch {
        window.localStorage.removeItem('cbcter.manualToothRecovery');
      }
      return null;
    });
  const surfaceUrlsRef = useRef<SurfaceUrlMap>({});
  const dicomImportEngineRef = useRef(app.dicomImportEngine);
  const surfaceAbortRef = useRef<AbortController | null>(null);
  const maskAbortRef = useRef<AbortController | null>(null);
  const anatomyAbortRef = useRef<AbortController | null>(null);
  const maskEditSessionRef = useRef<MaskEditSession | null>(null);
  const [undoStack, setUndoStack] = useState<MaskSnapshot[]>([]);
  // Edits since the last "Save case locally": warn before the tab closes.
  const [savedState, setSavedState] = useState<StudyState | null>(null);
  const [unsavedModel, setUnsavedModel] = useState(false);
  const [redoStack, setRedoStack] = useState<MaskSnapshot[]>([]);
  useUnsavedWarning(
    (unsavedModel || undoStack.length > 0 || redoStack.length > 0) &&
      studyState !== savedState,
  );
  // Dentist-facing viewer chrome.
  const [invertSlices, setInvertSlices] = useState(
    initialView?.invert ?? app.caseWorkspace?.state.caseView?.invert ?? false,
  );
  const [maximizedPane, setMaximizedPane] = useState<AxisViewportPaneId | null>(
    null,
  );
  const [activeAxis, setActiveAxis] = useState<VolumeAxis>(
    initialView?.axis ?? VolumeAxis.Axial,
  );
  const [mobile3D, setMobile3D] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<MobileSheet | null>(null);
  const [mobileStudyPanel, setMobileStudyPanel] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [dentition, setDentition] = useState<Dentition>('permanent');
  const [chosenPreset, setChosenPreset] = useState<DentalWindowPresetId | null>(
    null,
  );
  const [savingCase, setSavingCase] = useState(false);
  const [localSize, setLocalSize] = useState('');
  const [caseStatus, setCaseStatus] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewMulti, setReviewMulti] = useState(initialView?.multi ?? false);
  const [separationBusy, setSeparationBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [modelExportBusy, setModelExportBusy] = useState(false);
  const [modelExportStatus, setModelExportStatus] = useState('');
  const [detectorStatus, setDetectorStatus] = useState<DetectorStatus | null>(
    null,
  );
  const detectorWorker = useRef<Worker | null>(null);
  useEffect(
    () => () => {
      detectorWorker.current?.terminate();
      detectorWorker.current = null;
      setDetectorStatus(null);
    },
    [app.volume],
  );
  const separationWorker = useRef<Worker | null>(null);
  useEffect(() => () => separationWorker.current?.terminate(), []);
  const [packageDialogOpen, setPackageDialogOpen] = useState(false);

  const clearManualToothTarget = () => {
    window.localStorage.removeItem('cbcter.manualToothRecovery');
    setManualToothTarget(null);
  };

  const exportManualToothTarget = () => {
    if (!manualToothTarget || !app.volume || !studyState.activeMaskId) return;
    const sourceMask = studyState.masks.find(
      (mask) => mask.id === studyState.activeMaskId,
    );
    const sourceBuffer = maskBuffers[studyState.activeMaskId];
    if (!sourceMask || !sourceBuffer) return;

    const [width, height, depth] = app.volume.meta.dimensions;
    const coords: Array<[number, number, number]> = [];
    for (let z = 0; z < depth; z += 1) {
      for (let y = 0; y < height; y += 1) {
        const row = (z * height + y) * width;
        for (let x = 0; x < width; x += 1) {
          if (sourceBuffer[row + x]) coords.push([z, y, x]);
        }
      }
    }
    if (coords.length === 0) {
      setMaskStatus(`Manual FDI ${manualToothTarget.fdi} mask is empty`);
      return;
    }

    let z0 = depth;
    let y0 = height;
    let x0 = width;
    let z1 = 0;
    let y1 = 0;
    let x1 = 0;
    let sumZ = 0;
    let sumY = 0;
    let sumX = 0;
    for (const [z, y, x] of coords) {
      z0 = Math.min(z0, z);
      y0 = Math.min(y0, y);
      x0 = Math.min(x0, x);
      z1 = Math.max(z1, z + 1);
      y1 = Math.max(y1, y + 1);
      x1 = Math.max(x1, x + 1);
      sumZ += z;
      sumY += y;
      sumX += x;
    }

    const subDepth = z1 - z0;
    const subHeight = y1 - y0;
    const subWidth = x1 - x0;
    const subMask = new Uint8Array(subDepth * subHeight * subWidth);
    for (const [z, y, x] of coords) {
      subMask[((z - z0) * subHeight + (y - y0)) * subWidth + (x - x0)] = 1;
    }

    const label =
      (Math.floor(manualToothTarget.fdi / 10) - 1) * 8 +
      (manualToothTarget.fdi % 10);
    const stlBlob = maskToBinaryStl(
      subMask,
      [subDepth, subHeight, subWidth],
      app.volume.meta.spacing,
      [x0, y0, z0],
      Math.max(subDepth, subHeight, subWidth) > 96 ? 2 : 1,
      { extraction: 'iso', smoothIterations: 8, decimateReduction: 0.2 },
    );
    const stlUrl = URL.createObjectURL(stlBlob);
    const preview = maskProjectionDataUrl(
      subMask,
      [subDepth, subHeight, subWidth],
      0xf59e0b,
    );
    addManualToothItem(
      {
        source: 'manual',
        label,
        name: `FDI ${manualToothTarget.fdi} · ${manualToothTarget.fdiName}`,
        preview,
        stl: stlUrl,
        assignedVoxels: coords.length,
        centroidZYX: [
          Number((sumZ / coords.length).toFixed(2)),
          Number((sumY / coords.length).toFixed(2)),
          Number((sumX / coords.length).toFixed(2)),
        ],
        bboxZYX: [z0, y0, x0, z1, y1, x1],
        extentZYX: [subDepth, subHeight, subWidth],
        qualityStatus: 'review',
        qualityReasons: ['manual-recovery'],
        qualityScore: 0.5,
        fdi: manualToothTarget.fdi,
        fdiName: FDI_NUMBERING[manualToothTarget.fdi],
        quadrant: Math.floor(manualToothTarget.fdi / 10),
      },
      [stlUrl],
    );
    setMaskStatus(`Manual FDI ${manualToothTarget.fdi} exported to teeth`);
    clearManualToothTarget();
    navigate(APP_ROUTES.teeth);
  };

  useEffect(() => {
    if (!manualToothTarget || !studyState.study || !studyState.activeImageId || !app.volume) {
      return;
    }
    const targetName = `Manual FDI ${manualToothTarget.fdi}`;
    const existingGroup = studyState.segmentGroups.find(
      (group) => group.name === targetName,
    );
    const existingSegment = existingGroup?.segments[0];
    if (existingGroup && existingSegment?.maskId) {
      if (
        studyState.activeMaskId === existingSegment.maskId &&
        studyState.activeSegmentGroupId === existingGroup.id &&
        studyState.activeTool === 'mask-brush' &&
        existingGroup.activeSegmentValue === existingSegment.value
      ) {
        return;
      }
      const timer = window.setTimeout(() => {
        setStudyState((current) => ({
          ...current,
          activeMaskId: existingSegment.maskId,
          activeSegmentGroupId: existingGroup.id,
          activeTool: 'mask-brush',
          segmentGroups: current.segmentGroups.map((group) =>
            group.id === existingGroup.id
              ? {
                  ...group,
                  activeSegmentValue: existingSegment.value,
                  updatedAt: Date.now(),
                }
              : group,
          ),
        }));
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const voxelCount = app.volume.voxels.length;
    const color = '#f59e0b';
    const mask = createStudyMask(studyState.study.id, studyState.activeImageId, {
      name: `${targetName} · ${manualToothTarget.fdiName}`,
      color,
      voxelCount: 0,
    });
    const segment = createStudySegment({
      value: manualToothTarget.fdi,
      name: `${manualToothTarget.fdi} · ${manualToothTarget.fdiName}`,
      color,
      maskId: mask.id,
      voxelCount: 0,
    });
    const group = createStudySegmentGroup(
      studyState.study.id,
      studyState.activeImageId,
      {
        name: targetName,
        segments: [segment],
      },
    );
    const timer = window.setTimeout(() => {
      setMaskBuffers((current) => ({
        ...current,
        [mask.id]: new Uint8Array(voxelCount),
      }));
      setLabelmapBuffers((current) => ({
        ...current,
        [group.id]: uint16ArrayToBytes(new Uint16Array(voxelCount)),
      }));
      setStudyState((current) => ({
        ...current,
        masks: [...current.masks, mask],
        segmentGroups: [...current.segmentGroups, group],
        activeMaskId: mask.id,
        activeSegmentGroupId: group.id,
        activeTool: 'mask-brush',
      }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    app.volume,
    manualToothTarget,
    studyState.activeImageId,
    studyState.activeMaskId,
    studyState.activeSegmentGroupId,
    studyState.activeTool,
    studyState.segmentGroups,
    studyState.study,
  ]);

  useEffect(() => {
    dicomImportEngineRef.current = app.dicomImportEngine;
  }, [app.dicomImportEngine]);

  const scanStudy = useMemo<ScanStudy | null>(() => {
    if (!app.volume) return null;
    return {
      id: `study_${app.volume.meta.scanId}`,
      name: app.volume.meta.scanId,
      source: app.sourceLabel.toLowerCase().includes('sample')
        ? 'sample'
        : 'local-folder',
      fileCount: app.volume.meta.sliceCount,
      totalBytes: app.volume.voxels.byteLength,
      modality: app.volume.meta.formatLabel,
      status: 'indexed',
      createdAt: 0,
      updatedAt: 0,
    };
  }, [app.sourceLabel, app.volume]);
  // A mask edit tool captures the slice drag (paint instead of scrub) — but only
  // while there's actually an active mask to paint into. Gating on activeMaskId
  // means that if the mask disappears (deleted, segment removed, study switched)
  // drag falls back to scrub navigation immediately, so the user is never
  // stranded in an edit tool with no way to move the view.
  const maskSliceEditEnabled =
    !studyState.outlineComparison &&
    Boolean(studyState.activeMaskId || studyState.activeSegmentGroupId) &&
    (studyState.activeTool === 'mask-brush' ||
      studyState.activeTool === 'mask-erase' ||
      studyState.activeTool === 'mask-threshold' ||
      studyState.activeTool === 'mask-watershed-seed');

  const pair = useMemo(
    () =>
      reviewOpen && app.volume
        ? outlinePair(studyState, labelmapBuffers, app.volume.voxels.length)
        : null,
    [reviewOpen, app.volume, studyState, labelmapBuffers],
  );
  const comparisonCounts = useMemo(
    () =>
      pair && app.volume
        ? compareCounts(pair, app.volume.meta.dimensions)
        : null,
    [pair, app.volume],
  );

  const maskOverlays = useMemo<
    Partial<Record<VolumeAxis, SliceImage | null>>
  >(() => {
    if (!app.cursor || !app.volume) return {};
    if (pair) {
      const { dimensions, spacing } = app.volume.meta;
      const cursor = app.cursor;
      const plane = (axis: VolumeAxis) =>
        comparisonSlice(pair, axis, cursor, dimensions, spacing);
      return {
        [VolumeAxis.Axial]: plane(VolumeAxis.Axial),
        [VolumeAxis.Coronal]: plane(VolumeAxis.Coronal),
        [VolumeAxis.Sagittal]: plane(VolumeAxis.Sagittal),
      };
    }
    const tissueLayers = TISSUE_PRESETS.map((preset) => ({
      preset,
      visible:
        tissueOverlayMode === 'interpretation' &&
        (visibleTissuePresets[preset.id] ?? true),
    }));
    const labelmapLayers = studyState.segmentGroups
      .map((group) => {
        const buffer = labelmapBuffers[group.id];
        if (!buffer) return null;
        return {
          labelmap: new Uint16Array(
            buffer.buffer,
            buffer.byteOffset,
            buffer.byteLength / 2,
          ),
          opacity: group.opacity,
          visible: group.visible,
          segments: group.segments.map((segment) => {
            const selected = studyState.toothInstances?.find(
                (t) => t.id === studyState.selectedInstanceId,
              ),
              role = studyState.analysisLayers?.find(
                (l) => l.id === group.id,
              )?.role;
            const isTooth = role === 'teeth',
              anatomyTooth =
                role === 'anatomy' && /tooth|teeth/i.test(segment.name);
            const chosen = selectionIds({
              toothSelection: studyState.toothSelection,
              selectedInstanceId: studyState.selectedInstanceId,
            });
            const permitted =
              studyState.toothVisibility === 'selected'
                ? isTooth
                  ? studyState.toothInstances?.some(
                      (t) =>
                        chosen.includes(t.id) &&
                        t.groupId === group.id &&
                        toothValues(t).includes(segment.value),
                    )
                  : studyState.showSurroundingBone && !anatomyTooth
                : studyState.toothVisibility === 'hide-teeth'
                  ? !isTooth && !anatomyTooth
                  : true;
            return {
              value: segment.value,
              color:
                selected?.groupId === group.id &&
                toothValues(selected).includes(segment.value)
                  ? '#facc15'
                  : segment.color,
              opacity: segment.opacity,
              visible:
                segment.visible &&
                Boolean(permitted) &&
                !(
                  isTooth &&
                  studyState.toothInstances?.some(
                    (t) =>
                      t.groupId === group.id &&
                      toothValues(t).includes(segment.value) &&
                      t.review === 'rejected',
                  )
                ),
            };
          }),
        };
      })
      .filter((layer): layer is NonNullable<typeof layer> => layer != null);
    const layers = studyState.masks
      .map((mask) => {
        const buffer = maskBuffers[mask.id];
        if (!buffer) return null;
        return {
          mask: buffer,
          color: mask.color,
          opacity: mask.opacity,
          visible: mask.visible && studyState.toothVisibility !== 'selected',
        };
      })
      .filter((layer): layer is NonNullable<typeof layer> => layer != null);

      const tissueCoronal =
        tissueOverlayMode === 'interpretation'
          ? extractTissueOverlayImage(
              app.volume.voxels,
              tissueLayers,
              VolumeAxis.Coronal,
              app.cursor,
              app.volume.meta.dimensions,
              app.volume.meta.spacing,
            )
          : null;
      const tissueSagittal =
        tissueOverlayMode === 'interpretation'
          ? extractTissueOverlayImage(
              app.volume.voxels,
              tissueLayers,
              VolumeAxis.Sagittal,
              app.cursor,
              app.volume.meta.dimensions,
              app.volume.meta.spacing,
            )
          : null;
      const tissueAxial =
        tissueOverlayMode === 'interpretation'
          ? extractTissueOverlayImage(
              app.volume.voxels,
              tissueLayers,
              VolumeAxis.Axial,
              app.cursor,
              app.volume.meta.dimensions,
              app.volume.meta.spacing,
            )
          : null;

      const coronal = tissueCoronal ?? (labelmapLayers.length
        ? extractLabelmapOverlayImage(
          labelmapLayers,
          VolumeAxis.Coronal,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        )
        : extractMaskOverlayImage(
          layers,
          VolumeAxis.Coronal,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        ));
      const sagittal = tissueSagittal ?? (labelmapLayers.length
        ? extractLabelmapOverlayImage(
          labelmapLayers,
          VolumeAxis.Sagittal,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        )
        : extractMaskOverlayImage(
          layers,
          VolumeAxis.Sagittal,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        ));
      const axial = tissueAxial ?? (labelmapLayers.length
        ? extractLabelmapOverlayImage(
          labelmapLayers,
          VolumeAxis.Axial,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        )
        : extractMaskOverlayImage(
          layers,
          VolumeAxis.Axial,
          app.cursor,
          app.volume.meta.dimensions,
          app.volume.meta.spacing,
        ));

    return {
      [VolumeAxis.Coronal]: withWatershedSeedMarkers(
        coronal,
        VolumeAxis.Coronal,
        app.cursor,
        app.volume.meta.dimensions,
        app.volume.meta.spacing,
        studyState.maskWorkflow.watershedSeeds,
      ),
      [VolumeAxis.Sagittal]: withWatershedSeedMarkers(
        sagittal,
        VolumeAxis.Sagittal,
        app.cursor,
        app.volume.meta.dimensions,
        app.volume.meta.spacing,
        studyState.maskWorkflow.watershedSeeds,
      ),
      [VolumeAxis.Axial]: withWatershedSeedMarkers(
        axial,
        VolumeAxis.Axial,
        app.cursor,
        app.volume.meta.dimensions,
        app.volume.meta.spacing,
        studyState.maskWorkflow.watershedSeeds,
      ),
    };
  }, [
    app.cursor,
    app.volume,
    maskBuffers,
    labelmapBuffers,
    pair,
    tissueOverlayMode,
    visibleTissuePresets,
    studyState.maskWorkflow.watershedSeeds,
    studyState.toothInstances,
    studyState.selectedInstanceId,
    studyState.toothSelection,
    studyState.toothVisibility,
    studyState.showSurroundingBone,
    studyState.analysisLayers,
    studyState.masks,
    studyState.segmentGroups,
  ]);

  const cropRects = useMemo(() => {
    const crop = studyState.cropBounds;
    if (!crop || !app.volume) return {};
    const [width, height, depth] = app.volume.meta.dimensions;
    return {
      [VolumeAxis.Axial]: {
        enabled: crop.enabled,
        min: {
          xRatio: crop.min[0] / Math.max(1, width - 1),
          yRatio: crop.min[1] / Math.max(1, height - 1),
        },
        max: {
          xRatio: crop.max[0] / Math.max(1, width - 1),
          yRatio: crop.max[1] / Math.max(1, height - 1),
        },
      },
      [VolumeAxis.Coronal]: {
        enabled: crop.enabled,
        min: {
          xRatio: crop.min[0] / Math.max(1, width - 1),
          yRatio: 1 - crop.max[2] / Math.max(1, depth - 1),
        },
        max: {
          xRatio: crop.max[0] / Math.max(1, width - 1),
          yRatio: 1 - crop.min[2] / Math.max(1, depth - 1),
        },
      },
      [VolumeAxis.Sagittal]: {
        enabled: crop.enabled,
        min: {
          xRatio: crop.min[1] / Math.max(1, height - 1),
          yRatio: 1 - crop.max[2] / Math.max(1, depth - 1),
        },
        max: {
          xRatio: crop.max[1] / Math.max(1, height - 1),
          yRatio: 1 - crop.min[2] / Math.max(1, depth - 1),
        },
      },
    };
  }, [app.volume, studyState.cropBounds]);

  const annotationOverlays = useMemo(() => {
    if (!app.cursor || !app.volume) return {};
    const [width, height, depth] = app.volume.meta.dimensions;
    const drawnMeasurementIds = new Set(
      studyState.measurements
        .filter((measurement) => measurement.plane)
        .map((measurement) => measurement.id),
    );
    type Marker = {
      id: string;
      point: [number, number, number];
      label: string;
      color: string;
      selected: boolean;
    };
    const markers: Marker[] = [
      ...studyState.annotations
        .filter(
          (annotation) =>
            annotation.visible &&
            !(annotation.measurementId && drawnMeasurementIds.has(annotation.measurementId)),
        )
        .map((annotation) => ({
          id: annotation.id,
          point: annotation.point,
          label: annotation.name,
          color: annotation.color,
          selected: annotation.id === studyState.activeAnnotationId,
        })),
      ...studyState.toothFindings
        .filter((finding) => finding.point)
        .map((finding) => ({
          id: `tooth:${finding.fdi}`,
          point: finding.point as [number, number, number],
          label: String(finding.fdi),
          color: finding.conditions[0]
            ? toothConditionDefinition(finding.conditions[0]).color
            : '#7dd3fc',
          selected: finding.fdi === selectedTooth,
        })),
    ];
    const toOverlay = (marker: Marker, xRatio: number, yRatio: number) => ({
      id: marker.id,
      point: { xRatio, yRatio },
      label: marker.label,
      color: marker.color,
      selected: marker.selected,
    });
    return {
      [VolumeAxis.Axial]: markers
        .filter((marker) => marker.point[2] === app.cursor?.z)
        .map((marker) =>
          toOverlay(
            marker,
            marker.point[0] / Math.max(1, width - 1),
            marker.point[1] / Math.max(1, height - 1),
          ),
        ),
      [VolumeAxis.Coronal]: markers
        .filter((marker) => marker.point[1] === app.cursor?.y)
        .map((marker) =>
          toOverlay(
            marker,
            marker.point[0] / Math.max(1, width - 1),
            1 - marker.point[2] / Math.max(1, depth - 1),
          ),
        ),
      [VolumeAxis.Sagittal]: markers
        .filter((marker) => marker.point[0] === app.cursor?.x)
        .map((marker) =>
          toOverlay(
            marker,
            marker.point[1] / Math.max(1, height - 1),
            1 - marker.point[2] / Math.max(1, depth - 1),
          ),
        ),
    };
  }, [
    app.cursor,
    app.volume,
    selectedTooth,
    studyState.activeAnnotationId,
    studyState.annotations,
    studyState.measurements,
    studyState.toothFindings,
  ]);

  // Saved measurements drawn persistently on the slice they were taken on.
  const measurementShapes = useMemo(() => {
    const result: Partial<Record<VolumeAxis, SliceMeasurementShape[]>> = {};
    if (!app.cursor || !app.volume) return result;
    const [width, height, depth] = app.volume.meta.dimensions;
    const toRatio = (
      plane: VolumeAxis,
      point: [number, number, number],
    ): { xRatio: number; yRatio: number } =>
      plane === VolumeAxis.Axial
        ? {
            xRatio: point[0] / Math.max(1, width - 1),
            yRatio: point[1] / Math.max(1, height - 1),
          }
        : plane === VolumeAxis.Coronal
          ? {
              xRatio: point[0] / Math.max(1, width - 1),
              yRatio: 1 - point[2] / Math.max(1, depth - 1),
            }
          : {
              xRatio: point[1] / Math.max(1, height - 1),
              yRatio: 1 - point[2] / Math.max(1, depth - 1),
            };
    const densityByPoints = new Map(
      studyState.measurements
        .filter((measurement) => measurement.kind === 'density')
        .map((measurement) => [JSON.stringify(measurement.points), measurement]),
    );
    for (const measurement of studyState.measurements) {
      if (
        !measurement.visible ||
        !measurement.plane ||
        measurement.kind === 'density'
      ) {
        continue;
      }
      const plane = measurement.plane as VolumeAxis;
      const sliceIndex = (measurementSliceNumber(measurement) ?? 0) - 1;
      const current =
        plane === VolumeAxis.Axial
          ? app.cursor.z
          : plane === VolumeAxis.Coronal
            ? app.cursor.y
            : app.cursor.x;
      if (sliceIndex !== current) continue;
      const density = densityByPoints.get(JSON.stringify(measurement.points));
      const value = formatMeasurementValue(measurement);
      (result[plane] ??= []).push({
        id: measurement.id,
        kind: measurement.kind,
        points: measurement.points.map((point) => toRatio(plane, point)),
        label: density ? `${value} · μ ${Math.round(density.value)}` : value,
        selected:
          measurement.id === studyState.activeMeasurementId ||
          density?.id === studyState.activeMeasurementId,
      });
    }
    return result;
  }, [app.cursor, app.volume, studyState.activeMeasurementId, studyState.measurements]);

  const brushPreviews = useMemo(() => {
    if (!app.volume || !maskSliceEditEnabled) return {};
    const [width, height, depth] = app.volume.meta.dimensions;
    const [sx, sy, sz] = app.volume.meta.spacing;
    const radiusMm = Math.max(0.25, studyState.maskWorkflow.brushSizeMm / 2);
    const activeGroup = studyState.segmentGroups.find(
      (group) => group.id === studyState.activeSegmentGroupId,
    );
    const activeSegment = activeGroup?.segments.find(
      (segment) => segment.value === activeGroup.activeSegmentValue,
    );
    const activeMask = studyState.masks.find(
      (mask) => mask.id === studyState.activeMaskId,
    );
    const color = activeSegment?.color ?? activeMask?.color ?? '#38bdf8';
    return {
      [VolumeAxis.Axial]: {
        visible: true,
        color,
        radiusXRatio: radiusMm / Math.max(0.001, sx) / Math.max(1, width - 1),
        radiusYRatio: radiusMm / Math.max(0.001, sy) / Math.max(1, height - 1),
      },
      [VolumeAxis.Coronal]: {
        visible: true,
        color,
        radiusXRatio: radiusMm / Math.max(0.001, sx) / Math.max(1, width - 1),
        radiusYRatio: radiusMm / Math.max(0.001, sz) / Math.max(1, depth - 1),
      },
      [VolumeAxis.Sagittal]: {
        visible: true,
        color,
        radiusXRatio: radiusMm / Math.max(0.001, sy) / Math.max(1, height - 1),
        radiusYRatio: radiusMm / Math.max(0.001, sz) / Math.max(1, depth - 1),
      },
    };
  }, [
    app.volume,
    maskSliceEditEnabled,
    studyState.activeMaskId,
    studyState.activeSegmentGroupId,
    studyState.maskWorkflow.brushSizeMm,
    studyState.masks,
    studyState.segmentGroups,
  ]);

  // Push cursor changes to the 3D viewport imperatively so scrubbing never
  // re-renders (and re-serializes) the heavy prepared-volume prop.
  useEffect(() => {
    viewport3DRef.current?.focusCursor(app.cursor);
  }, [app.cursor]);

  useEffect(() => {
    viewport3DRef.current?.setRenderOptions(
      tissueOverlayMode === 'interpretation'
        ? {
            renderStyle: 'mip',
            threshold: 0.42,
            opacity: 0.42,
            climLow: 0.08,
            climHigh: 0.95,
            colormap: 'bone',
          }
        : {
            renderStyle: 'lit',
            look: 'natural',
            threshold: 0.5,
            opacity: 1,
            climLow: 0,
            climHigh: 1,
            colormap: 'grayscale',
          },
    );
  }, [tissueOverlayMode]);

  useEffect(() => {
    const controller = new AbortController();
    if (!app.volume || !scanStudy) {
      queueMicrotask(() => {
        if (!controller.signal.aborted) setStudyState(createEmptyStudyState());
      });
      return () => controller.abort();
    }

    queueMicrotask(() => {
      if (controller.signal.aborted || !app.volume) return;
      setUnsavedModel(false);
      setLocalSize('');
      setCaseStatus('');
      let restored = workspaceRef.current ?? app.volume.caseWorkspace;
      const corrections = correctionsHandoff.current;
      correctionsHandoff.current = undefined;
      if (restored && corrections) {
        try {
          const applied = applyStreamedCorrections({
            instances: restored.state.toothInstances ?? [],
            labels: Object.fromEntries(
              (restored.labelmaps ?? []).map((m) => [
                m.id,
                bytesToUint16Array(m.data),
              ]),
            ),
            dims: app.volume.meta.dimensions,
            edits: corrections,
          });
          const changed = new Set(applied.changedGroups);
          const hidden = new Set(corrections.hiddenTeeth);
          const styled = (group: StudyState['segmentGroups'][number]) => ({
            ...group,
            segments: group.segments.map(segment => {
              const tooth = applied.instances.find(t => t.groupId === group.id && t.value === segment.value);
              return {
                ...segment,
                color: (tooth && corrections.toothColors?.[tooth.id]) ?? segment.color,
                visible: tooth && corrections.hiddenTeeth ? !hidden.has(tooth.id) : segment.visible,
                opacity: Math.min(1, segment.opacity * (corrections.outlineOpacity ?? 1)),
              };
            }),
          });
          restored = {
            ...restored,
            state: {
              ...restored.state,
              toothInstances: applied.instances,
              segmentGroups: restored.state.segmentGroups.map((group) => {
                if (!changed.has(group.id)) return styled(group);
                const values = new Set(
                  applied.instances
                    .filter((t) => t.groupId === group.id)
                    .map((t) => t.value),
                );
                return styled({
                  ...group,
                  segments: [
                    ...group.segments.filter((seg) => values.has(seg.value)),
                    ...applied.added
                      .filter((a) => a.groupId === group.id)
                      .map((a) =>
                        createStudySegment({
                          value: a.value,
                          name: a.fdi ? `FDI ${a.fdi}` : 'Added tooth',
                          color: '#34d399',
                        }),
                      ),
                  ],
                });
              }),
            },
            labelmaps: (restored.labelmaps ?? []).map((m) =>
              changed.has(m.id)
                ? { ...m, data: uint16ArrayToBytes(applied.labels[m.id]) }
                : m,
            ),
          };
        } catch {
          // Corrections that no longer fit the case are dropped.
        }
      }
      const incoming = selectionHandoff.current;
      selectionHandoff.current = undefined;
      if (restored) {
        const liveIds = new Set(
          restored.state.toothInstances?.map((t) => t.id),
        );
        const chosen = incoming?.selectedIds.filter((id) => liveIds.has(id));
        setStudyState({
          ...normalizeStudyState(restored.state),
          ...(incoming && chosen
            ? {
                toothSelection: chosen,
                toothVisibility:
                  incoming.showMode === 'selected' && !chosen.length
                    ? 'all'
                    : incoming.showMode,
                showSurroundingBone: incoming.bone,
              }
            : {}),
          measurements: [
            ...restored.state.measurements,
            ...measurementHandoff.current,
          ],
        });
        measurementHandoff.current = [];
        setMaskBuffers(
          Object.fromEntries(restored.masks.map((m) => [m.id, m.data])),
        );
        setLabelmapBuffers(
          Object.fromEntries(
            (restored.labelmaps ?? []).map((m) => [m.id, m.data]),
          ),
        );
        if (restored.state.caseView && !streamingStartRef.current) {
          const view = restored.state.caseView;
          appRef.current.setCursor({ x: view.cursor[0], y: view.cursor[1], z: view.cursor[2] });
          appRef.current.applyWindowLevel(view.windowLevel);
          appRef.current.setMprZoom(view.zoom);
          appRef.current.setSelectedAxis(view.axis);
          setActiveAxis(view.axis);
          setInvertSlices(view.invert);
        }
        setPredictions(restored.predictions ?? []);
        setSelectedTooth(
          restored.state.toothInstances?.find(
            (t) => t.id === restored.state.selectedInstanceId,
          )?.fdi ?? null,
        );
        const blobs = Object.fromEntries(
          restored.surfaces.map((m) => [
            m.id,
            new Blob([byteRangeToArrayBuffer(m.data)], { type: 'model/stl' }),
          ]),
        );
        setSurfaceBlobs(blobs);
        setSurfaceUrls(
          Object.fromEntries(
            Object.entries(blobs).map(([id, blob]) => [
              id,
              URL.createObjectURL(blob),
            ]),
          ),
        );
        setReadyVolume(app.volume);
        return;
      }
      const image = createStudyImageLayer(scanStudy.id, {
        name: app.volume.meta.scanId,
        source: scanStudy.source,
        dimensions: app.volume.meta.dimensions,
        spacing: app.volume.meta.spacing,
      });

      setStudyState({
        ...createEmptyStudyState(scanStudy),
        images: [image],
        activeImageId: image.id,
        measurements: measurementHandoff.current.map((record) => ({
          ...record,
          studyId: scanStudy.id,
        })),
        dicomImportEngine: dicomImportEngineRef.current,
        cropBounds: createFullCropBounds(app.volume.meta.dimensions),
      });
      measurementHandoff.current = [];
      setPredictions([]);
      setReadyVolume(app.volume);
      setMaskBuffers({});
      setLabelmapBuffers({});
      setSurfaceBlobs({});
      setSurfacePreviews([]);
      setSurfaceUrls((current) => {
        Object.values(current).forEach((url) => URL.revokeObjectURL(url));
        return {};
      });
      setUndoStack([]);
      setRedoStack([]);
    });
    return () => controller.abort();
  }, [app.volume?.meta.scanId, app.volume, scanStudy]);

  const caseX = app.cursor?.x, caseY = app.cursor?.y, caseZ = app.cursor?.z;
  const caseWindow = app.windowLevel.window, caseLevel = app.windowLevel.level;
  const caseAxis = compactLayout ? app.selectedAxis : activeAxis;
  const caseZoom = app.mprZoom;
  const stateWithView = useMemo(() => ({
    ...studyState,
    caseView: caseX !== undefined && caseY !== undefined && caseZ !== undefined
      ? {
          cursor: [caseX, caseY, caseZ] as Vec3,
          axis: caseAxis,
          zoom: caseZoom,
          windowLevel: { window: caseWindow, level: caseLevel },
          invert: invertSlices,
        }
      : studyState.caseView,
  }), [studyState, caseX, caseY, caseZ, caseWindow, caseLevel, caseAxis, caseZoom, invertSlices]);
  useEffect(() => {
    if (!app.volume || readyVolume !== app.volume || !stateWithView.study) return;
    setCaseWorkspace((current) => ({
      state: stateWithView,
      masks: Object.entries(maskBuffers).map(([id, data]) => ({ id, data })),
      labelmaps: Object.entries(labelmapBuffers).map(([id, data]) => ({ id, data })),
      predictions,
      surfaces: current?.surfaces ?? [],
    }));
  }, [stateWithView, maskBuffers, labelmapBuffers, predictions, readyVolume, app.volume, setCaseWorkspace]);
  useEffect(() => {
    if (!app.volume || readyVolume !== app.volume) return;
    let cancelled = false;
    void Promise.all(Object.entries(surfaceBlobs).map(async ([id, blob]) => ({
      id,
      data: new Uint8Array(await blob.arrayBuffer()),
    }))).then((surfaces) => {
      if (!cancelled) setCaseWorkspace((current) => current ? { ...current, surfaces } : current);
    });
    return () => { cancelled = true; };
  }, [surfaceBlobs, readyVolume, app.volume, setCaseWorkspace]);

  useEffect(() => {
    surfaceUrlsRef.current = surfaceUrls;
  }, [surfaceUrls]);

  useEffect(() => {
    let canceled = false;
    const surfaces = studyState.surfaces;
    void Promise.all(
      surfaces.map(async (surface) => {
        const blob = surfaceBlobs[surface.id];
        if (!blob) return null;
        return {
          id: surface.id,
          stl: await blob.arrayBuffer(),
          color: surface.color,
          opacity: surface.opacity,
          visible: surface.visible,
        } satisfies SurfaceMeshPreview;
      }),
    ).then((items) => {
      if (!canceled) setSurfacePreviews(items.filter((item) => item !== null));
    });
    return () => {
      canceled = true;
    };
  }, [studyState.surfaces, surfaceBlobs]);

  useEffect(
    () => () => {
      Object.values(surfaceUrlsRef.current).forEach((url) =>
        URL.revokeObjectURL(url),
      );
    },
    [],
  );

  const snapshotMasks = (metadataOnly = false): MaskSnapshot => ({
    toothSelection: studyState.toothSelection,
    toothVisibility: studyState.toothVisibility,
    outlineComparison: studyState.outlineComparison,
    activeSegmentGroupId: studyState.activeSegmentGroupId,
    toothFindings: structuredClone(studyState.toothFindings),
    toothInstances: structuredClone(studyState.toothInstances),
    analysisLayers: structuredClone(studyState.analysisLayers),
    analysisModels: structuredClone(studyState.analysisModels),
    selectedInstanceId: studyState.selectedInstanceId,
    analysisRevisions: structuredClone(studyState.analysisRevisions),
    masks: studyState.masks.map((mask) => ({ ...mask })),
    segmentGroups: studyState.segmentGroups.map((group) => ({
      ...group,
      segments: group.segments.map((segment) => ({ ...segment })),
    })),
    activeMaskId: studyState.activeMaskId,
    // Review changes do not mutate layers. Painting starts from a private copy.
    buffers: metadataOnly ? maskBuffers : cloneMaskBuffers(maskBuffers),
    labelmaps: metadataOnly
      ? labelmapBuffers
      : cloneMaskBuffers(labelmapBuffers),
  });

  const commitMaskEdit = (
    nextMasks: StudyState['masks'],
    nextBuffers: MaskBufferMap,
    activeMaskId: string | undefined,
    activeTool: StudyState['activeTool'],
  ) => {
    const nextUndo = [...undoStack, snapshotMasks()].slice(-24);
    setUndoStack(nextUndo);
    setRedoStack([]);
    setMaskBuffers(nextBuffers);
    setStudyState((current) => ({
      ...current,
      masks: nextMasks,
      activeMaskId,
      activeTool,
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: nextUndo.length > 0,
        canRedo: false,
      },
    }));
  };

  const appendMaskSegmentGroup = (
    mask: StudyState['masks'][number],
    name = `${mask.name} labels`,
  ): StudyState['segmentGroups'][number] | null => {
    if (!studyState.study || !studyState.activeImageId) return null;
    return createStudySegmentGroup(studyState.study.id, studyState.activeImageId, {
      name,
      segments: [
        createStudySegment({
          value: 1,
          name: mask.name,
          color: mask.color,
          opacity: mask.opacity,
          visible: mask.visible,
          maskId: mask.id,
          voxelCount: mask.voxelCount,
        }),
      ],
    });
  };

  const restoreAnatomyHistoryEntry = (entry: AnatomyHistoryEntry) => {
    if (!studyState.study || !studyState.activeImageId) return;
    const group = buildDentalSegmentGroup(
      studyState.study.id,
      studyState.activeImageId,
      entry.stats,
      entry.groupName,
    );
    setLabelmapBuffers((current) => ({
      ...current,
      [group.id]: uint16ArrayToBytes(entry.labelmap),
    }));
    setStudyState((current) => ({
      ...current,
      segmentGroups: [...current.segmentGroups, group],
      activeSegmentGroupId: group.id,
    }));
  };

  // Run DentalSegmentator full-anatomy segmentation in-place and add the result
  // as a multi-label segment group, rendered by the existing overlay pipeline.
  const runFullAnatomy = async (variant: DentalSegVariantId = 'full') => {
    if (
      !app.volume ||
      !studyState.study ||
      !studyState.activeImageId ||
      anatomyRunning
    ) {
      return;
    }
    const controller = new AbortController();
    const scanId = app.volume.meta.scanId;
    anatomyAbortRef.current = controller;
    setAnatomyRunning(true);
    setAnatomyProgress({ completed: 0, total: 1 });
    try {
      const result = await segmentDentalAnatomy(
        app.volume,
        setAnatomyProgress,
        {
          signal: controller.signal,
          variant,
        },
      );
      if (
        result.labelmap.length !== app.volume.voxels.length ||
        !sameVec3(result.dims, volumeMaskDims(app.volume.meta.dimensions)) ||
        !sameVec3(result.spacing, app.volume.meta.spacing)
      )
        throw new Error('Model output is not aligned to the loaded scan.');
      const config = getDentalSegVariant(result.variant);
      const modelId = createAppId('model'),
        predictionId = createAppId('prediction');
      const groupName = config.groupName;
      setPredictions((p) => [
        ...p,
        {
          id: predictionId,
          data: uint16ArrayToBytes(new Uint16Array(result.labelmap)),
        },
      ]);
      const stats = summarizeDentalVariant(
        result.labelmap,
        result.spacing,
        result.variant,
      );
      setAnatomyHistory((current) => [
        {
          scanId,
          createdAt: Date.now(),
          labelmap: new Uint16Array(result.labelmap),
          stats,
          groupName,
        },
        ...current.filter((entry) => entry.scanId !== scanId),
      ].slice(0, 8));
      const group = buildDentalSegmentGroup(
        studyState.study.id,
        studyState.activeImageId,
        stats,
        groupName,
      );
      const toothLabels =
        result.variant === 'universal'
          ? result.labelmap.map((v) => (UNIVERSAL_FDI_BY_VALUE[v] ? v : 0))
          : undefined;
      const toothGroup = toothLabels
        ? createStudySegmentGroup(
            studyState.study.id,
            studyState.activeImageId,
            { name: 'Model tooth instances' },
          )
        : undefined;
      const modelTeeth =
        toothLabels && toothGroup
          ? summarizeTeeth(
              toothLabels,
              app.volume.meta.dimensions,
              toothGroup.id,
              [],
              'model',
            ).map((t) => ({ ...t, fdi: UNIVERSAL_FDI_BY_VALUE[t.value] }))
          : [];
      if (toothGroup)
        toothGroup.segments = modelTeeth.map((t) =>
          createStudySegment({
            value: t.value,
            name: `FDI ${t.fdi}`,
            color: '#38bdf8',
            voxelCount: t.voxelCount,
          }),
        );
      setLabelmapBuffers((current) => ({
        ...current,
        [group.id]: uint16ArrayToBytes(result.labelmap),
        ...(toothGroup && toothLabels
          ? { [toothGroup.id]: uint16ArrayToBytes(toothLabels) }
          : {}),
      }));
      setStudyState((current) => ({
        ...current,
        segmentGroups: [
          ...current.segmentGroups,
          group,
          ...(toothGroup ? [toothGroup] : []),
        ],
        toothInstances: [...(current.toothInstances ?? []), ...modelTeeth],
        activeSegmentGroupId: group.id,
        analysisLayers: [
          ...(current.analysisLayers ?? []),
          { id: group.id, role: 'anatomy', modelId, predictionId },
          { id: predictionId, role: 'prediction', modelId },
          ...(toothGroup
            ? [
                {
                  id: toothGroup.id,
                  role: 'teeth' as const,
                  modelId,
                  predictionId,
                },
              ]
            : []),
        ],
        analysisModels: [
          ...(current.analysisModels ?? []),
          {
            id: modelId,
            name: config.name,
            version: null,
            weightsSha256: result.weightsSha256 ?? null,
            createdAt: Date.now(),
            preprocessing: {
              variant: result.variant,
              modelFile: config.modelFile,
              spacing: config.spacing,
              patchSize: config.patchSize,
              normalization: JSON.stringify(config.normalization),
              overlap: 0,
              minComponentMm3: 60,
            },
          },
        ],
        analysisRevisions: [
          ...(current.analysisRevisions ?? []),
          {
            id: createAppId('revision'),
            at: Date.now(),
            action: 'model prediction',
            instanceIds: [],
            modelId,
          },
        ],
      }));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        const message =
          error instanceof Error
            ? error.message
            : 'Anatomy segmentation failed.';
        setCaseStatus(message);
        setReviewError(message);
        console.error('Full anatomy segmentation failed', error);
      }
    } finally {
      setAnatomyRunning(false);
      setAnatomyProgress(null);
      if (anatomyAbortRef.current === controller) anatomyAbortRef.current = null;
    }
  };

  const cancelFullAnatomy = () => {
    anatomyAbortRef.current?.abort();
  };

  const currentAnatomyHistory = app.volume
    ? anatomyHistory.filter((entry) => entry.scanId === app.volume?.meta.scanId)
    : [];

  // Threshold the soft-tissue face and add its outer surface as a 3-D face.
  const runFaceSurface = async () => {
    if (!app.volume || !studyState.study || faceRunning) return;
    setFaceRunning(true);
    setFaceProgress({ completed: 0, total: 2 });
    try {
      // Threshold the air↔soft-tissue boundary — robust across CBCT HU
      // calibrations where an ML skin segmenter goes out-of-distribution. The
      // outer shell of everything denser than air is the face.
      const { mask, dims } = softTissueMask(app.volume);
      // A face needs no sub-mm detail: downsample to ~0.7 mm so the mesh stays
      // light enough to load + draw, then keep the largest blob (drops the
      // headrest/table/speckle) and fill enclosed cavities (sinus/airway) so the
      // surface is just the outer skin, not internal air pockets.
      const coarse = resampleLabelmap(
        mask,
        dims,
        app.volume.meta.spacing,
        [0.7, 0.7, 0.7],
      );
      const { mask: head, voxels: headVoxels } =
        await keepLargestMaskComponentInWorker({
          mask: coarse.data,
          dims: coarse.dims,
          connectivity: 26,
        });
      if (!headVoxels) return;
      setFaceProgress({ completed: 1, total: 2 });
      const solid = fillMaskHoles(head, coarse.dims);
      const generated = await generateSurfaceInWorker({
        mask: solid,
        dims: coarse.dims,
        spacing: coarse.spacing,
        quality: 'draft',
      });
      const surface = createStudySurface(studyState.study.id, {
        name: 'Face (skin surface)',
        color: FACE_SURFACE_COLOR,
        areaMm2: generated.areaMm2,
        triangleCount: generated.triangleCount,
        volumeMm3: generated.volumeMm3,
      });
      const url = URL.createObjectURL(generated.blob);
      setSurfaceBlobs((current) => ({ ...current, [surface.id]: generated.blob }));
      setSurfaceUrls((current) => ({ ...current, [surface.id]: url }));
      setStudyState((current) => ({
        ...current,
        surfaces: [...current.surfaces, surface],
        activeSurfaceId: surface.id,
        activeTool: 'surface-select',
      }));
      // Feature the face: hide the volume render so the surface stands out, then
      // fit the camera to the surface bounds. Surfaces now share the volume's
      // world space (surfaceRoot is scaled by 1/minSpacing in three-preview), so
      // frameSurfaces() frames the head correctly; it defers until the STL loads.
      viewport3DRef.current?.setRenderOptions({ opacity: 0 });
      viewport3DRef.current?.frameSurfaces();
    } catch (error) {
      console.error('Face surface generation failed', error);
    } finally {
      setFaceRunning(false);
      setFaceProgress(null);
    }
  };

  const updateStudyViewState = (
    patch: Partial<
      Pick<
        StudyState,
        | 'dicomImportEngine'
        | 'cropBounds'
        | 'layoutPreset'
        | 'activeSegmentGroupId'
        | 'activeAnnotationId'
      >
    >,
  ) => {
    setStudyState((current) => ({ ...current, ...patch }));
    if (patch.dicomImportEngine) {
      app.setDicomImportEngine(patch.dicomImportEngine);
    }
    if (patch.layoutPreset) {
      app.setAxisViewsVisible(patch.layoutPreset !== 'single');
    }
  };

  const updateCropFromAxis = (
    axis: VolumeAxis,
    rect: {
      min: { xRatio: number; yRatio: number };
      max: { xRatio: number; yRatio: number };
      enabled: boolean;
    },
  ) => {
    if (!app.volume) return;
    const volume = app.volume;
    const [width, height, depth] = volume.meta.dimensions;
    setStudyState((current) => {
      const crop =
        current.cropBounds ?? createFullCropBounds(volume.meta.dimensions, true);
      const next = {
        ...crop,
        enabled: rect.enabled,
        min: [...crop.min] as [number, number, number],
        max: [...crop.max] as [number, number, number],
      };
      if (axis === VolumeAxis.Axial) {
        next.min[0] = clampIndex(Math.round(rect.min.xRatio * (width - 1)), width - 1);
        next.max[0] = clampIndex(Math.round(rect.max.xRatio * (width - 1)), width - 1);
        next.min[1] = clampIndex(Math.round(rect.min.yRatio * (height - 1)), height - 1);
        next.max[1] = clampIndex(Math.round(rect.max.yRatio * (height - 1)), height - 1);
      } else if (axis === VolumeAxis.Coronal) {
        next.min[0] = clampIndex(Math.round(rect.min.xRatio * (width - 1)), width - 1);
        next.max[0] = clampIndex(Math.round(rect.max.xRatio * (width - 1)), width - 1);
        next.max[2] = clampIndex(Math.round((1 - rect.min.yRatio) * (depth - 1)), depth - 1);
        next.min[2] = clampIndex(Math.round((1 - rect.max.yRatio) * (depth - 1)), depth - 1);
      } else {
        next.min[1] = clampIndex(Math.round(rect.min.xRatio * (height - 1)), height - 1);
        next.max[1] = clampIndex(Math.round(rect.max.xRatio * (height - 1)), height - 1);
        next.max[2] = clampIndex(Math.round((1 - rect.min.yRatio) * (depth - 1)), depth - 1);
        next.min[2] = clampIndex(Math.round((1 - rect.max.yRatio) * (depth - 1)), depth - 1);
      }
      return { ...current, cropBounds: next };
    });
  };

  const updateProbeFromAxis = (
    axis: VolumeAxis,
    point: { xRatio: number; yRatio: number } | null,
  ) => {
    if (!point || !app.volume || !app.cursor) {
      setSliceProbe(null);
      return;
    }
    const voxel = axisPointToVoxel(axis, point, app.cursor, app.volume.meta.dimensions);
    const [x, y, z] = voxel;
    const [width, height] = app.volume.meta.dimensions;
    const index = (z * height + y) * width + x;
    const label = studyState.segmentGroups
      .flatMap((group) => {
        const bytes = labelmapBuffers[group.id];
        if (!bytes) return [];
        const labelmap = new Uint16Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength / 2,
        );
        const value = labelmap[index];
        return group.segments
          .filter((segment) => segment.value === value)
          .map((segment) => segment.name);
      })[0];
    setSliceProbe({ axis, voxel, value: app.volume.voxels[index], label });
  };

  const selectAnnotation = (annotationId: string) => {
    if (annotationId.startsWith('tooth:')) {
      setSelectedTooth(Number(annotationId.slice('tooth:'.length)));
      return;
    }
    setStudyState((current) => ({
      ...current,
      activeAnnotationId: annotationId,
      annotations: current.annotations.map((annotation) => ({
        ...annotation,
        selected: annotation.id === annotationId,
      })),
    }));
  };

  const moveAnnotation = (
    axis: VolumeAxis,
    annotationId: string,
    point: { xRatio: number; yRatio: number },
  ) => {
    if (!app.volume || !app.cursor) return;
    const voxel = axisPointToVoxel(axis, point, app.cursor, app.volume.meta.dimensions);
    if (annotationId.startsWith('tooth:')) {
      const fdi = Number(annotationId.slice('tooth:'.length));
      setStudyState((current) => ({
        ...current,
        toothFindings: upsertToothFinding(current.toothFindings, fdi, { point: voxel }),
      }));
      return;
    }
    setStudyState((current) => ({
      ...current,
      annotations: current.annotations.map((annotation) =>
        annotation.id === annotationId
          ? { ...annotation, point: voxel, updatedAt: Date.now() }
          : annotation,
      ),
    }));
  };

  const createThresholdMask = (preset: {
    label: string;
    range: [number, number];
    color: string;
  }) => {
    if (!app.volume || !studyState.study || !studyState.activeImageId) return;
    const mask = thresholdVolume(app.volume.voxels, preset.range);
    const voxelCount = countMaskVoxels(mask);
    const nextMask = createStudyMask(
      studyState.study.id,
      studyState.activeImageId,
      {
        name: preset.label,
        color: preset.color,
        thresholdRange: preset.range,
        voxelCount,
      },
    );
    const nextGroup = appendMaskSegmentGroup(nextMask);
    commitMaskEdit(
      [...studyState.masks, nextMask],
      { ...maskBuffers, [nextMask.id]: mask },
      nextMask.id,
      'mask-threshold',
    );
    setStudyState((current) => ({
      ...current,
      segmentGroups: nextGroup
        ? [...current.segmentGroups, nextGroup]
        : current.segmentGroups,
      activeSegmentGroupId: nextGroup?.id ?? current.activeSegmentGroupId,
      maskWorkflow: {
        ...current.maskWorkflow,
        operation: 'threshold',
        thresholdRange: preset.range,
      },
    }));
    if (nextGroup) {
      setLabelmapBuffers((current) => ({
        ...current,
        [nextGroup.id]: uint16ArrayToBytes(maskToLabelmap(mask, 1)),
      }));
    }
  };

  const toggleTissuePreset = (presetId: TissuePresetId) => {
    setVisibleTissuePresets((current) => ({
      ...current,
      [presetId]: !(current[presetId] ?? true),
    }));
  };

  const createTissueMask = (presetId: TissuePresetId) => {
    const preset = TISSUE_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    createThresholdMask({
      label: preset.label,
      range: preset.range,
      color: preset.color,
    });
  };

  const regionGrowFromCursor = (preset: {
    label: string;
    range: [number, number];
    color: string;
  }) => {
    if (!app.volume || !app.cursor || !studyState.study || !studyState.activeImageId) return;
    const dims = volumeMaskDims(app.volume.meta.dimensions);
    const mask = regionGrowMask(
      app.volume.voxels,
      dims,
      [app.cursor.x, app.cursor.y, app.cursor.z],
      preset.range,
      6,
    );
    const voxelCount = countMaskVoxels(mask);
    const nextMask = createStudyMask(
      studyState.study.id,
      studyState.activeImageId,
      {
        name: `${preset.label} region`,
        color: preset.color,
        thresholdRange: preset.range,
        voxelCount,
      },
    );
    const nextGroup = appendMaskSegmentGroup(nextMask, `${nextMask.name} labels`);
    commitMaskEdit(
      [...studyState.masks, nextMask],
      { ...maskBuffers, [nextMask.id]: mask },
      nextMask.id,
      'mask-region-grow',
    );
    if (nextGroup) {
      setLabelmapBuffers((current) => ({
        ...current,
        [nextGroup.id]: uint16ArrayToBytes(maskToLabelmap(mask, 1)),
      }));
      setStudyState((current) => ({
        ...current,
        segmentGroups: [...current.segmentGroups, nextGroup],
        activeSegmentGroupId: nextGroup.id,
      }));
    }
  };

  const updateActiveMaskBuffer = (
    transform: (buffer: Uint8Array) => Uint8Array,
    activeTool: StudyState['activeTool'],
  ) => {
    const activeMaskId = studyState.activeMaskId;
    if (!app.volume || !activeMaskId || !maskBuffers[activeMaskId]) return;
    const nextBuffer = transform(maskBuffers[activeMaskId]);
    const voxelCount = countMaskVoxels(nextBuffer);
    const nextMasks = studyState.masks.map((mask) =>
      mask.id === activeMaskId
        ? { ...mask, voxelCount, edited: true, updatedAt: Date.now() }
        : mask,
    );
    commitMaskEdit(
      nextMasks,
      { ...maskBuffers, [activeMaskId]: nextBuffer },
      activeMaskId,
      activeTool,
    );
  };

  const updateActiveSegmentLabelmap = (
    transform: (labelmap: Uint16Array, segmentValue: number) => Uint16Array,
  ) => {
    const group = studyState.segmentGroups.find(
      (item) => item.id === studyState.activeSegmentGroupId,
    );
    const segmentValue = group?.activeSegmentValue;
    if (!group || segmentValue === undefined) return;
    const bytes = labelmapBuffers[group.id];
    if (!bytes) return;
    const snapshot = snapshotMasks();
    const nextLabelmap = transform(bytesToUint16Array(bytes), segmentValue);
    const counts = new Map<number, number>();
    for (let index = 0; index < nextLabelmap.length; index += 1) {
      const value = nextLabelmap[index];
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    setUndoStack((current) => [...current, snapshot].slice(-24));
    setRedoStack([]);
    setLabelmapBuffers((current) => ({
      ...current,
      [group.id]: uint16ArrayToBytes(nextLabelmap),
    }));
    setStudyState((current) => ({
      ...current,
      segmentGroups: current.segmentGroups.map((item) =>
        item.id === group.id
          ? {
              ...item,
              segments: item.segments.map((segment) => ({
                ...segment,
                voxelCount: counts.get(segment.value) ?? 0,
                updatedAt: Date.now(),
              })),
              updatedAt: Date.now(),
            }
          : item,
      ),
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: true,
        canRedo: false,
      },
    }));
  };

  const keepLargestSegmentIsland = () => {
    if (!app.volume) return;
    const dims = volumeMaskDims(app.volume.meta.dimensions);
    updateActiveSegmentLabelmap((labelmap, segmentValue) => {
      const kept = keepLargestMaskComponent(
        labelmapToMask(labelmap, segmentValue),
        dims,
        26,
      );
      const out = new Uint16Array(labelmap);
      for (let index = 0; index < out.length; index += 1) {
        if (labelmap[index] === segmentValue && !kept[index]) out[index] = 0;
      }
      return out;
    });
  };

  const removeSmallSegmentIslands = () => {
    if (!app.volume) return;
    const dims = volumeMaskDims(app.volume.meta.dimensions);
    updateActiveSegmentLabelmap((labelmap, segmentValue) => {
      const cleaned = removeSmallComponentsPerLabel(
        labelmap,
        dims,
        app.volume?.meta.spacing ?? [1, 1, 1],
        60,
        { connectivity: 26 },
      );
      const out = new Uint16Array(labelmap);
      for (let index = 0; index < out.length; index += 1) {
        if (labelmap[index] === segmentValue) out[index] = cleaned[index];
      }
      return out;
    });
  };

  const keepLargestActiveMaskComponent = async () => {
    if (!app.volume || maskStatus) return;
    const selectedGroup = studyState.segmentGroups.find(
      (g) => g.id === studyState.activeSegmentGroupId,
    );
    const activeMaskId =
      studyState.activeMaskId ??
      (selectedGroup && labelmapBuffers[selectedGroup.id]
        ? `${selectedGroup.id}:${selectedGroup.activeSegmentValue}`
        : undefined);
    if (!activeMaskId) return;
    const activeSegment = studyState.segmentGroups
      .flatMap((group) => group.segments)
      .find((segment) => segment.maskId === activeMaskId);
    if (activeSegment?.locked) return;
    const dims = volumeMaskDims(app.volume.meta.dimensions);
    const controller = new AbortController();
    maskAbortRef.current = controller;
    setMaskStatus('Keeping largest component');
    try {
      const result = await keepLargestMaskComponentInWorker({
        mask: maskBuffers[activeMaskId],
        dims,
        connectivity: 26,
        signal: controller.signal,
      });
      updateActiveMaskBuffer(() => result.mask, 'mask-region-grow');
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        window.alert(error instanceof Error ? error.message : 'Mask operation failed.');
      }
    } finally {
      if (maskAbortRef.current === controller) maskAbortRef.current = null;
      setMaskStatus(undefined);
    }
  };

  const fillActiveMaskHoles = () => {
    if (!app.volume) return;
    const dims = volumeMaskDims(app.volume.meta.dimensions);
    updateActiveMaskBuffer((buffer) => fillMaskHoles(buffer, dims), 'mask-brush');
  };

  const splitActiveMaskComponents = async () => {
    const activeMaskId = studyState.activeMaskId;
    if (
      !app.volume ||
      !studyState.study ||
      !studyState.activeImageId ||
      !activeMaskId ||
      maskStatus
    ) {
      return;
    }
    const sourceMask = studyState.masks.find((mask) => mask.id === activeMaskId);
    const sourceBuffer = maskBuffers[activeMaskId];
    if (!sourceMask || !sourceBuffer) return;

    const dims = volumeMaskDims(app.volume.meta.dimensions);
    const controller = new AbortController();
    maskAbortRef.current = controller;
    setMaskStatus('Splitting components');
    let components: Awaited<ReturnType<typeof splitMaskComponentsInWorker>>;
    try {
      components = await splitMaskComponentsInWorker({
        mask: sourceBuffer,
        dims,
        connectivity: 26,
        limit: 24,
        signal: controller.signal,
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        window.alert(error instanceof Error ? error.message : 'Mask operation failed.');
      }
      return;
    } finally {
      if (maskAbortRef.current === controller) maskAbortRef.current = null;
      setMaskStatus(undefined);
    }
    if (components.length <= 1) return;

    const nextMasks = studyState.masks.filter((mask) => mask.id !== activeMaskId);
    const nextBuffers = { ...maskBuffers };
    const nextGroups: StudyState['segmentGroups'] = [];
    delete nextBuffers[activeMaskId];
    for (const [index, component] of components.entries()) {
      const nextMask = createStudyMask(
        studyState.study.id,
        studyState.activeImageId,
        {
          name: `${sourceMask.name} ${index + 1}`,
          color: sourceMask.color,
          opacity: sourceMask.opacity,
          thresholdRange: sourceMask.thresholdRange,
          voxelCount: component.voxels,
        },
      );
      nextMasks.push({ ...nextMask, edited: true });
      nextBuffers[nextMask.id] = component.mask;
      const group = appendMaskSegmentGroup(nextMask, `${nextMask.name} labels`);
      if (group) nextGroups.push(group);
    }
    commitMaskEdit(nextMasks, nextBuffers, nextMasks.at(-1)?.id, 'mask-region-grow');
    if (nextGroups.length > 0) {
      setLabelmapBuffers((current) => {
        const next = { ...current };
        for (const [index, group] of nextGroups.entries()) {
          next[group.id] = uint16ArrayToBytes(
            maskToLabelmap(components[index].mask, 1),
          );
        }
        return next;
      });
      setStudyState((current) => ({
        ...current,
        segmentGroups: [
          ...current.segmentGroups.filter(
            (group) =>
              !group.segments.some((segment) => segment.maskId === activeMaskId),
          ),
          ...nextGroups,
        ],
        activeSegmentGroupId: nextGroups.at(-1)?.id,
      }));
    }
  };

  const cancelMaskOperation = () => {
    maskAbortRef.current?.abort();
  };

  const selectMask = (maskId: string) => {
    setStudyState((current) => ({
      ...current,
      activeMaskId: maskId,
      activeSegmentGroupId:
        current.segmentGroups.find((group) =>
          group.segments.some((segment) => segment.maskId === maskId),
        )?.id ?? current.activeSegmentGroupId,
      segmentGroups: current.segmentGroups.map((group) => {
        const segment = group.segments.find((item) => item.maskId === maskId);
        return segment
          ? { ...group, activeSegmentValue: segment.value, updatedAt: Date.now() }
          : group;
      }),
    }));
  };

  const selectSegment = (groupId: string, segmentId: string) => {
    setStudyState((current) => {
      const group = current.segmentGroups.find((item) => item.id === groupId);
      const segment = group?.segments.find((item) => item.id === segmentId);
      if (!group || !segment) return current;
      return {
        ...current,
        activeMaskId: segment.maskId ?? current.activeMaskId,
        activeSegmentGroupId: groupId,
        segmentGroups: current.segmentGroups.map((item) =>
          item.id === groupId
            ? { ...item, activeSegmentValue: segment.value, updatedAt: Date.now() }
            : item,
        ),
      };
    });
  };

  const addSegment = (groupId: string) => {
    if (!studyState.study || !studyState.activeImageId || !app.volume) return;
    const group = studyState.segmentGroups.find((item) => item.id === groupId);
    if (!group) return;
    const voxelCount = app.volume.voxels.length;
    const nextValue =
      Math.max(0, ...group.segments.map((segment) => segment.value)) + 1;
    const colors = ['#38bdf8', '#fb7185', '#34d399', '#fbbf24', '#a78bfa', '#f97316'];
    const color = colors[(nextValue - 1) % colors.length];
    const mask = createStudyMask(studyState.study.id, studyState.activeImageId, {
      name: `Segment ${nextValue}`,
      color,
      voxelCount: 0,
    });
    const segment = createStudySegment({
      value: nextValue,
      name: mask.name,
      color,
      maskId: mask.id,
      voxelCount: 0,
    });
    const nextUndo = [...undoStack, snapshotMasks()].slice(-24);
    setUndoStack(nextUndo);
    setRedoStack([]);
    setMaskBuffers((current) => ({
      ...current,
      [mask.id]: new Uint8Array(voxelCount),
    }));
    setLabelmapBuffers((current) => ({
      ...current,
      [groupId]: current[groupId] ?? uint16ArrayToBytes(new Uint16Array(voxelCount)),
    }));
    setStudyState((current) => ({
      ...current,
      masks: [...current.masks, mask],
      activeMaskId: mask.id,
      activeSegmentGroupId: groupId,
      segmentGroups: current.segmentGroups.map((item) =>
        item.id === groupId
          ? {
              ...item,
              activeSegmentValue: segment.value,
              updatedAt: Date.now(),
              segments: [...item.segments, segment],
            }
          : item,
      ),
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: nextUndo.length > 0,
        canRedo: false,
      },
    }));
  };

  const deleteSegment = (groupId: string, segmentId: string) => {
    const group = studyState.segmentGroups.find((item) => item.id === groupId);
    const segment = group?.segments.find((item) => item.id === segmentId);
    if (!group || !segment) return;
    const nextUndo = [...undoStack, snapshotMasks()].slice(-24);
    setUndoStack(nextUndo);
    setRedoStack([]);
    setLabelmapBuffers((current) => {
      const bytes = current[groupId];
      if (!bytes) return current;
      const labelmap = bytesToUint16Array(bytes);
      for (let index = 0; index < labelmap.length; index += 1) {
        if (labelmap[index] === segment.value) labelmap[index] = 0;
      }
      return { ...current, [groupId]: uint16ArrayToBytes(labelmap) };
    });
    setMaskBuffers((current) => {
      if (!segment.maskId) return current;
      const next = { ...current };
      delete next[segment.maskId];
      return next;
    });
    setStudyState((current) => {
      const nextGroups = current.segmentGroups.map((item) => {
        if (item.id !== groupId) return item;
        const segments = item.segments.filter((entry) => entry.id !== segmentId);
        return {
          ...item,
          segments,
          activeSegmentValue:
            item.activeSegmentValue === segment.value
              ? segments[0]?.value
              : item.activeSegmentValue,
          updatedAt: Date.now(),
        };
      });
      const nextActiveSegment = nextGroups
        .find((item) => item.id === groupId)
        ?.segments.find(
          (item) =>
            item.value ===
            nextGroups.find((nextGroup) => nextGroup.id === groupId)
              ?.activeSegmentValue,
        );
      const nextActiveMaskId =
        current.activeMaskId === segment.maskId
          ? nextActiveSegment?.maskId
          : current.activeMaskId;
      const isMaskEditTool =
        current.activeTool === 'mask-brush' ||
        current.activeTool === 'mask-erase' ||
        current.activeTool === 'mask-threshold' ||
        current.activeTool === 'mask-watershed-seed';
      return {
        ...current,
        masks: segment.maskId
          ? current.masks.filter((mask) => mask.id !== segment.maskId)
          : current.masks,
        activeMaskId: nextActiveMaskId,
        // Drop back to navigate if the mask we were editing is now gone.
        activeTool:
          isMaskEditTool && !nextActiveMaskId ? 'crosshair' : current.activeTool,
        segmentGroups: nextGroups,
        maskWorkflow: {
          ...current.maskWorkflow,
          canUndo: nextUndo.length > 0,
          canRedo: false,
        },
      };
    });
  };

  const updateMaskAppearance = (
    maskId: string,
    patch: Partial<Pick<StudyState['masks'][number], 'color' | 'opacity'>>,
  ) => {
    setStudyState((current) => ({
      ...current,
      masks: current.masks.map((mask) =>
        mask.id === maskId
          ? {
              ...mask,
              ...patch,
              opacity:
                patch.opacity === undefined
                  ? mask.opacity
                  : Math.min(1, Math.max(0.05, patch.opacity)),
              updatedAt: Date.now(),
            }
          : mask,
      ),
    }));
  };

  const updateMaskWorkflow = (
    patch: Partial<StudyState['maskWorkflow']> & {
      activeTool?: StudyState['activeTool'];
    },
  ) => {
    const { activeTool, ...workflowPatch } = patch;
    setStudyState((current) => ({
      ...current,
      activeTool: activeTool ?? current.activeTool,
      maskWorkflow: {
        ...current.maskWorkflow,
        ...workflowPatch,
      },
    }));
  };

  const updateSegment = (
    groupId: string,
    segmentId: string,
    patch: Partial<
      Pick<
        StudyState['segmentGroups'][number]['segments'][number],
        'color' | 'opacity' | 'visible' | 'locked'
      >
    >,
  ) => {
    setStudyState((current) => ({
      ...current,
      segmentGroups: current.segmentGroups.map((group) =>
        group.id === groupId
          ? {
              ...group,
              updatedAt: Date.now(),
              segments: group.segments.map((segment) =>
                segment.id === segmentId
                  ? { ...segment, ...patch, updatedAt: Date.now() }
                  : segment,
              ),
            }
          : group,
      ),
    }));
  };

  const finishMaskEditSession = () => {
    const session = maskEditSessionRef.current;
    if (!session) return;
    maskEditSessionRef.current = null;
    if (session.touched.size === 0) return;

    const voxelCount = countMaskVoxels(session.buffer);
    const nextMasks = studyState.masks.map((mask) =>
      mask.id === session.maskId
        ? { ...mask, voxelCount, edited: true, updatedAt: Date.now() }
        : mask,
    );
    const nextUndo = [...undoStack, session.snapshot].slice(-24);
    setUndoStack(nextUndo);
    setRedoStack([]);
    if (session.labelmapGroupId && session.labelmap && session.segmentValue) {
      const mask = labelmapToMask(session.labelmap, session.segmentValue);
      if (studyState.masks.some((m) => m.id === session.maskId))
        setMaskBuffers((current) => ({
          ...current,
          [session.maskId]: mask,
        }));
      setLabelmapBuffers((current) => ({
        ...current,
        [session.labelmapGroupId as string]: uint16ArrayToBytes(session.labelmap as Uint16Array),
      }));
    } else {
      setMaskBuffers((current) => ({
        ...current,
        [session.maskId]: session.buffer,
      }));
    }
    const updatedTeeth=session.labelmap&&session.labelmapGroupId&&app.volume&&studyState.analysisLayers?.some(l=>l.id===session.labelmapGroupId&&l.role==='teeth')?
      (studyState.toothInstances??[]).filter(t=>t.groupId!==session.labelmapGroupId).concat(summarizeTeeth(session.labelmap,app.volume.meta.dimensions,session.labelmapGroupId,studyState.toothInstances,'manual').map(t=>({...t,review:'corrected' as const}))):studyState.toothInstances;
    const editedTooth=updatedTeeth?.find(t=>t.groupId===session.labelmapGroupId&&t.value===session.segmentValue);
    setStudyState((current) => ({
      ...current,
      masks: nextMasks,
      toothInstances:updatedTeeth,
      selectedInstanceId:editedTooth?.id??current.selectedInstanceId,
      analysisRevisions: [
        ...(current.analysisRevisions ?? []),
        {
          id: createAppId('revision'),
          at: Date.now(),
          action: 'paint correction',
          instanceIds: current.selectedInstanceId
            ? [current.selectedInstanceId]
            : [],
        },
      ],
      segmentGroups: current.segmentGroups.map((group) => ({
        ...group,
        segments: group.segments.map((segment) =>
          segment.maskId === session.maskId||(group.id===session.labelmapGroupId&&segment.value===session.segmentValue)
            ? { ...segment, voxelCount, updatedAt: Date.now() }
            : segment,
        ),
      })),
      activeMaskId: current.masks.some((m) => m.id === session.maskId)
        ? session.maskId
        : undefined,
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: nextUndo.length > 0,
        canRedo: false,
      },
    }));
  };

  const addWatershedSeed = (point: [number, number, number]) => {
    setStudyState((current) => ({
      ...current,
      activeTool: 'mask-watershed-seed',
      maskWorkflow: {
        ...current.maskWorkflow,
        watershedSeeds: [
          ...current.maskWorkflow.watershedSeeds,
          {
            id: createAppId('seed'),
            kind: current.maskWorkflow.watershedSeedKind,
            point,
          },
        ],
      },
    }));
  };

  const addWatershedSeedAtCursor = () => {
    if (!app.cursor) return;
    addWatershedSeed([app.cursor.x, app.cursor.y, app.cursor.z]);
  };

  const clearWatershedSeeds = () => {
    setStudyState((current) => ({
      ...current,
      maskWorkflow: {
        ...current.maskWorkflow,
        watershedSeeds: [],
      },
    }));
  };

  const applyWatershedSeeds = () => {
    const volume = app.volume;
    if (!volume) return;
    const seeds = studyState.maskWorkflow.watershedSeeds;
    if (seeds.length === 0) return;
    const dims = volumeMaskDims(volume.meta.dimensions);
    updateActiveMaskBuffer((buffer) => {
      const next = new Uint8Array(buffer);
      for (const seed of seeds) {
        const grown = regionGrowMask(
          volume.voxels,
          dims,
          seed.point,
          studyState.maskWorkflow.thresholdRange,
          6,
        );
        for (let index = 0; index < next.length; index += 1) {
          if (!grown[index]) continue;
          next[index] = seed.kind === 'background' || seed.kind === 'erase' ? 0 : 1;
        }
      }
      return next;
    }, 'mask-watershed-seed');
    clearWatershedSeeds();
  };

  const editMaskOnSlice = (
    axis: VolumeAxis,
    point: { xRatio: number; yRatio: number },
    phase: 'start' | 'move' | 'end',
  ) => {
    if (!app.volume || !app.cursor) return;
    if (studyState.activeTool === 'mask-watershed-seed') {
      if (phase === 'start') {
        addWatershedSeed(
          axisPointToVoxel(axis, point, app.cursor, app.volume.meta.dimensions),
        );
      }
      return;
    }
    if (
      studyState.activeTool !== 'mask-brush' &&
      studyState.activeTool !== 'mask-erase' &&
      studyState.activeTool !== 'mask-threshold'
    ) {
      return;
    }

    const selectedGroup = studyState.segmentGroups.find(
      (g) => g.id === studyState.activeSegmentGroupId,
    );
    const activeMaskId =
      studyState.activeMaskId ??
      (selectedGroup && labelmapBuffers[selectedGroup.id]
        ? `${selectedGroup.id}:${selectedGroup.activeSegmentValue}`
        : undefined);
    if (!activeMaskId) return;
    const activeGroup =
      studyState.segmentGroups.find(
        (group) => group.id === studyState.activeSegmentGroupId,
      ) ??
      studyState.segmentGroups.find((group) =>
        group.segments.some((segment) => segment.maskId === activeMaskId),
      );
    const activeSegment =
      activeGroup?.segments.find((segment) => segment.maskId === activeMaskId) ??
      activeGroup?.segments.find(
        (segment) => segment.value === activeGroup.activeSegmentValue,
      ) ??
      activeGroup?.segments[0];
    if (activeSegment?.locked) return;
    const segmentValue = activeSegment?.value ?? 1;
    const groupId = activeGroup?.id;
    if (phase === 'start' || !maskEditSessionRef.current) {
      const labelmap =
        groupId && labelmapBuffers[groupId]
          ? bytesToUint16Array(labelmapBuffers[groupId])
          : maskToLabelmap(maskBuffers[activeMaskId], segmentValue);
      maskEditSessionRef.current = {
        snapshot: snapshotMasks(),
        maskId: activeMaskId,
        buffer: maskBuffers[activeMaskId]
          ? new Uint8Array(maskBuffers[activeMaskId])
          : labelmapToMask(labelmap, segmentValue),
        labelmapGroupId: groupId,
        labelmap,
        segmentValue,
        touched: new Set<number>(),
      };
    }
    const session = maskEditSessionRef.current;
    if (!session || session.maskId !== activeMaskId) return;
    if (!session.labelmap || session.segmentValue !== segmentValue) return;
    const voxel = axisPointToVoxel(
      axis,
      point,
      app.cursor,
      app.volume.meta.dimensions,
    );
    paintLabelmapStroke(
      session.labelmap,
      session.lastVoxel,
      voxel,
      session.touched,
      {
        axis,
        cursor: app.cursor,
        dimensions: app.volume.meta.dimensions,
        spacing: app.volume.meta.spacing,
        voxels: app.volume.voxels,
        brushSizeMm: studyState.maskWorkflow.brushSizeMm,
        brushShape: studyState.maskWorkflow.brushShape,
        operation:
          studyState.activeTool === 'mask-erase'
            ? 'erase'
            : studyState.activeTool === 'mask-threshold'
              ? 'threshold'
              : 'draw',
        thresholdRange: studyState.maskWorkflow.thresholdRange,
        segmentValue,
        lockedValues: new Set(
          activeGroup?.segments
            .filter((segment) => segment.locked)
            .map((segment) => segment.value) ?? [],
        ),
      },
    );
    session.buffer = labelmapToMask(session.labelmap, segmentValue);
    session.lastVoxel = voxel;
    if (studyState.masks.some((m) => m.id === session.maskId))
      setMaskBuffers((current) => ({
        ...current,
        [session.maskId]: new Uint8Array(session.buffer),
      }));
    if (session.labelmapGroupId) {
      setLabelmapBuffers((current) => ({
        ...current,
        [session.labelmapGroupId as string]: uint16ArrayToBytes(
          session.labelmap as Uint16Array,
        ),
      }));
    }
    if (phase === 'end') finishMaskEditSession();
  };

  const addSliceMeasurement = (
    axis: VolumeAxis,
    measurement: CompletedSliceMeasurement,
  ) => {
    const volume = app.volume;
    const cursor = app.cursor;
    if (!volume || !cursor || !studyState.study) return;
    const points = measurement.points.map((point) =>
      axisPointToVoxel(axis, point, cursor, volume.meta.dimensions),
    );
    const nextMeasurement = createStudyMeasurement(studyState.study.id, {
      kind: measurement.kind,
      name:
        measurement.kind === 'distance'
          ? `Distance ${studyState.measurements.length + 1}`
          : measurement.kind === 'angle'
            ? `Angle ${studyState.measurements.length + 1}`
            : measurement.kind === 'ellipse'
              ? `Ellipse ROI ${studyState.measurements.length + 1}`
              : `Polygon ROI ${studyState.measurements.length + 1}`,
      points,
      value: measurement.value,
      unit: measurement.unit,
      plane: axis,
    });
    const densityMeasurement = (() => {
      if (!measurement.densityRoi) return null;
      const values: number[] = [];
      const [width, height, depth] = volume.meta.dimensions;
      const sliceStride = width * height;
      const planeWidth =
        axis === VolumeAxis.Sagittal ? height : width;
      const planeHeight =
        axis === VolumeAxis.Axial ? height : depth;
      for (let v = 0; v < planeHeight; v += 1) {
        for (let u = 0; u < planeWidth; u += 1) {
          const ratioPoint = {
            xRatio: planeWidth > 1 ? u / (planeWidth - 1) : 0,
            yRatio: planeHeight > 1 ? v / (planeHeight - 1) : 0,
          };
          if (!pointInMeasurementRoi(ratioPoint, measurement.densityRoi)) {
            continue;
          }
          const x =
            axis === VolumeAxis.Sagittal ? cursor.x : u;
          const y =
            axis === VolumeAxis.Coronal
              ? cursor.y
              : axis === VolumeAxis.Sagittal
                ? u
                : v;
          const z =
            axis === VolumeAxis.Axial ? cursor.z : depth - 1 - v;
          values.push(volume.voxels[z * sliceStride + y * width + x]);
        }
      }
      const stats = densityStats(values);
      if (stats.count === 0) return null;
      return createStudyMeasurement(studyState.study.id, {
        kind: 'density',
        name: `${nextMeasurement.name} density (${stats.min.toFixed(0)} to ${stats.max.toFixed(0)} HU)`,
        points,
        value: stats.mean,
        unit: 'HU',
        plane: axis,
      });
    })();
    const measurementAnnotation = createStudyAnnotation(studyState.study.id, {
      kind: 'measurement',
      name: nextMeasurement.name,
      text: `${nextMeasurement.value.toFixed(1)} ${
        nextMeasurement.unit === 'degrees' ? 'deg' : nextMeasurement.unit
      }`,
      point: points[0] ?? [cursor.x, cursor.y, cursor.z],
      measurementId: nextMeasurement.id,
      selected: true,
    });
    setStudyState((current) => ({
      ...current,
      measurements: [
        ...current.measurements,
        nextMeasurement,
        ...(densityMeasurement ? [densityMeasurement] : []),
      ],
      annotations: [
        ...current.annotations.map((annotation) => ({
          ...annotation,
          selected: false,
        })),
        measurementAnnotation,
      ],
      activeMeasurementId: densityMeasurement?.id ?? nextMeasurement.id,
      activeAnnotationId: measurementAnnotation.id,
      activeTool:
        measurement.kind === 'distance'
          ? 'measure-distance'
          : measurement.kind === 'angle'
            ? 'measure-angle'
            : measurement.kind === 'ellipse'
              ? 'measure-ellipse'
              : 'measure-polygon',
    }));
  };

  const deleteMeasurement = (measurementId: string) => {
    setStudyState((current) => ({
      ...current,
      measurements: current.measurements.filter(
        (measurement) => measurement.id !== measurementId,
      ),
      annotations: current.annotations.filter(
        (annotation) => annotation.measurementId !== measurementId,
      ),
      activeMeasurementId:
        current.activeMeasurementId === measurementId
          ? undefined
          : current.activeMeasurementId,
      activeAnnotationId:
        current.annotations.find((annotation) => annotation.measurementId === measurementId)
          ?.id === current.activeAnnotationId
          ? undefined
          : current.activeAnnotationId,
    }));
  };

  const undoMaskEdit = () => {
    const previous = undoStack.at(-1);
    if (!previous) return;
    const unchanged =
      previous.buffers === maskBuffers &&
      previous.labelmaps === labelmapBuffers;
    const nextRedo = [snapshotMasks(unchanged), ...redoStack].slice(0, 24);
    const nextUndo = undoStack.slice(0, -1);
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    if (!unchanged) {
      setMaskBuffers(cloneMaskBuffers(previous.buffers));
      setLabelmapBuffers(cloneMaskBuffers(previous.labelmaps));
    }
    setStudyState((current) => ({
      ...current,
      toothFindings: previous.toothFindings,
      toothInstances: previous.toothInstances,
      toothSelection: previous.toothSelection,
      toothVisibility: previous.toothVisibility,
      outlineComparison: previous.outlineComparison,
      activeSegmentGroupId: previous.activeSegmentGroupId,
      analysisLayers: previous.analysisLayers,
      analysisModels: previous.analysisModels,
      selectedInstanceId: previous.selectedInstanceId,
      analysisRevisions: previous.analysisRevisions,
      masks: previous.masks,
      segmentGroups: previous.segmentGroups,
      activeMaskId: previous.activeMaskId,
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: nextUndo.length > 0,
        canRedo: true,
      },
    }));
  };

  const redoMaskEdit = () => {
    const next = redoStack[0];
    if (!next) return;
    const unchanged =
      next.buffers === maskBuffers && next.labelmaps === labelmapBuffers;
    const nextUndo = [...undoStack, snapshotMasks(unchanged)].slice(-24);
    const nextRedo = redoStack.slice(1);
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    if (!unchanged) {
      setMaskBuffers(cloneMaskBuffers(next.buffers));
      setLabelmapBuffers(cloneMaskBuffers(next.labelmaps));
    }
    setStudyState((current) => ({
      ...current,
      toothFindings: next.toothFindings,
      toothInstances: next.toothInstances,
      toothSelection: next.toothSelection,
      toothVisibility: next.toothVisibility,
      outlineComparison: next.outlineComparison,
      activeSegmentGroupId: next.activeSegmentGroupId,
      analysisLayers: next.analysisLayers,
      analysisModels: next.analysisModels,
      selectedInstanceId: next.selectedInstanceId,
      analysisRevisions: next.analysisRevisions,
      masks: next.masks,
      segmentGroups: next.segmentGroups,
      activeMaskId: next.activeMaskId,
      maskWorkflow: {
        ...current.maskWorkflow,
        canUndo: true,
        canRedo: nextRedo.length > 0,
      },
    }));
  };

  const toggleMaskVisibility = (maskId: string) => {
    setStudyState((current) => ({
      ...current,
      masks: current.masks.map((mask) =>
        mask.id === maskId
          ? { ...mask, visible: !mask.visible, updatedAt: Date.now() }
          : mask,
      ),
    }));
  };

  const createSurfaceFromActiveMask = async (
    quality: SurfaceGenerationQuality = 'balanced',
  ) => {
    const selected = studyState.toothInstances?.find(
      (t) => t.id === studyState.selectedInstanceId,
    );
    const activeMaskId = studyState.activeMaskId ?? selected?.id;
    if (!app.volume || !studyState.study || !activeMaskId || surfaceStatus)
      return;
    const activeGroup = studyState.segmentGroups.find(
      (group) => group.id === studyState.activeSegmentGroupId,
    );
    const activeSegment = activeGroup?.segments.find(
      (segment) =>
        segment.maskId === activeMaskId ||
        segment.value === activeGroup.activeSegmentValue,
    );
    const labelmapBytes = activeGroup ? labelmapBuffers[activeGroup.id] : undefined;
    const labelmapMask =
      labelmapBytes && activeSegment
        ? labelmapToMask(bytesToUint16Array(labelmapBytes), activeSegment.value)
        : undefined;
    const sourceBuffer = labelmapMask ?? maskBuffers[activeMaskId];
    const sourceMask =
      studyState.masks.find((item) => item.id === activeSegment?.maskId) ??
      studyState.masks.find((item) => item.id === activeMaskId) ??
      (selected
        ? {
            name: selected.fdi ? `FDI ${selected.fdi}` : 'Selected tooth',
            color: activeSegment?.color ?? '#38bdf8',
            voxelCount: selected.voxelCount,
          }
        : undefined);
    if (!sourceBuffer || !sourceMask || !sourceMask.voxelCount) return;

    const dims = volumeMaskDims(app.volume.meta.dimensions);
    const controller = new AbortController();
    surfaceAbortRef.current = controller;
    setSurfaceStatus('Preparing surface');
    try {
      const generated = await generateSurfaceInWorker({
        mask: sourceBuffer,
        dims,
        spacing: app.volume.meta.spacing,
        quality,
        signal: controller.signal,
        onProgress: (phase) => {
          setSurfaceStatus(
            phase === 'preprocess'
              ? 'Preparing mask'
              : phase === 'mesh'
                ? 'Generating mesh'
                : 'Measuring surface',
          );
        },
      });
      const surface = createStudySurface(studyState.study.id, {
        maskId: studyState.activeMaskId,
        name: `${activeSegment?.name ?? sourceMask.name} ${quality} surface`,
        color: activeSegment?.color ?? sourceMask.color,
        areaMm2: generated.areaMm2,
        triangleCount: generated.triangleCount,
        volumeMm3: generated.volumeMm3,
      });
      surface.toothInstanceId = selected?.id;
      const url = URL.createObjectURL(generated.blob);

      setSurfaceBlobs((current) => ({ ...current, [surface.id]: generated.blob }));
      setSurfaceUrls((current) => ({ ...current, [surface.id]: url }));
      setStudyState((current) => ({
        ...current,
        surfaces: [...current.surfaces, surface],
        activeSurfaceId: surface.id,
        activeTool: 'surface-select',
      }));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        window.alert(
          error instanceof Error ? error.message : 'Surface generation failed.',
        );
      }
    } finally {
      if (surfaceAbortRef.current === controller) surfaceAbortRef.current = null;
      setSurfaceStatus(undefined);
    }
  };

  const cancelSurfaceGeneration = () => {
    surfaceAbortRef.current?.abort();
  };

  const toggleSurfaceVisibility = (surfaceId: string) => {
    setStudyState((current) => ({
      ...current,
      surfaces: current.surfaces.map((surface) =>
        surface.id === surfaceId
          ? { ...surface, visible: !surface.visible, updatedAt: Date.now() }
          : surface,
      ),
    }));
  };

  const downloadSurface = (surfaceId: string) => {
    const surface = studyState.surfaces.find((item) => item.id === surfaceId);
    const url = surfaceUrls[surfaceId];
    if (!surface || !url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = `${surface.name.replace(/[^a-z0-9_-]+/gi, '_')}.stl`;
    link.click();
  };

  const downloadSurfacePly = (surfaceId: string) => {
    const surface = studyState.surfaces.find((item) => item.id === surfaceId);
    if (!app.volume || !surface?.maskId) return;
    const mask = maskBuffers[surface.maskId];
    if (!mask) return;
    const sourceMask = studyState.masks.find((item) => item.id === surface.maskId);
    const stride = (sourceMask?.voxelCount ?? 0) > 750_000 ? 2 : 1;
    const blob = maskToAsciiPly(
      mask,
      volumeMaskDims(app.volume.meta.dimensions),
      app.volume.meta.spacing,
      [0, 0, 0],
      stride,
      {
        extraction: 'iso',
        smoothIterations: 0,
        decimateReduction: 0,
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${surface.name.replace(/[^a-z0-9_-]+/gi, '_')}.ply`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const exportProject = async (modelId?: string) => {
    const volume = app.volume;
    if (!volume) return;
    const surfaces = modelId ? [] : await Promise.all(
      studyState.surfaces
        .map((surface) => {
          const blob = surfaceBlobs[surface.id];
          return blob ? { surface, blob } : null;
        })
        .filter((item): item is { surface: StudyState['surfaces'][number]; blob: Blob } => item != null)
        .map(async ({ surface, blob }) => ({
          id: surface.id,
          data: new Uint8Array(await blob.arrayBuffer()),
        })),
    );

    const input = {
      binding: await bindVolume(volume),
      predictions,
      state: stateWithView,
      masks: Object.entries(maskBuffers).map(([id, data]) => ({
        id,
        data,
      })),
      labelmaps: Object.entries({
        ...buildLabelmapBuffers(
          studyState.segmentGroups.filter((g) => !labelmapBuffers[g.id]),
          maskBuffers,
          volume.voxels.length,
        ),
        ...labelmapBuffers,
      }).map(([id, data]) => ({ id, data })),
      surfaces,
    };
    const archive = await buildProjectArchive(modelId ? selectModelResult(input, modelId) : input);
    const url = URL.createObjectURL(archive);
    const link = document.createElement('a');
    link.href = url;
    link.download = modelId
      ? `model-${(studyState.analysisModels?.findIndex(m => m.id === modelId) ?? 0) + 1}.cbcter.zip`
      : projectArchiveName(studyState);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const exportActiveAnatomy = async () => {
    const volume = app.volume;
    const group = studyState.segmentGroups.find(
      (item) => item.id === studyState.activeSegmentGroupId,
    );
    if (!volume || !group) return;
    const bytes = labelmapBuffers[group.id];
    if (!bytes) return;
    try {
      const labelmap = bytesToUint16Array(bytes);
      const stats = summarizeSegmentGroupLabels(
        labelmap,
        group,
        volume.meta.spacing,
      );
      const archive = await buildAnatomySurfaceArchive({
        labelmap,
        stats,
        dims: volumeMaskDims(volume.meta.dimensions),
        spacing: volume.meta.spacing,
        quality: 'balanced',
      });
      const url = URL.createObjectURL(archive);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${group.name.replace(/[^a-z0-9_-]+/gi, '_')}-exports.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Anatomy export failed.');
    }
  };

  const applyProjectArchive = async (
    archive: Omit<ProjectArchive, 'manifest'> & {
      manifest: Pick<ProjectArchive['manifest'], 'state' | 'binding'>;
    },
  ) => {
    const volume = app.volume;
    if (!volume) return;
    await assertProjectBinding(archive.manifest.binding, volume);
    if (appRef.current.volume !== volume) {
      throw new Error('The scan changed during restore. Open the matching scan.');
    }
    const restoredImage = archive.manifest.state.images.find((image) =>
      sameVec3(image.dimensions, volume.meta.dimensions),
    );
    if (!restoredImage) {
      throw new Error(
        'Project package does not match the loaded volume dimensions.',
      );
    }

    const expectedMaskBytes =
      volume.meta.dimensions[0] *
      volume.meta.dimensions[1] *
      volume.meta.dimensions[2];
    const nextMaskBuffers: MaskBufferMap = {};
    for (const mask of archive.masks) {
      if (mask.data.byteLength !== expectedMaskBytes) {
        throw new Error(`Mask ${mask.id} does not match this volume.`);
      }
      // Each freshly decoded archive already owns independent arrays.
      nextMaskBuffers[mask.id] = mask.data;
    }
    for (const labelmap of archive.labelmaps) {
      if (labelmap.data.byteLength !== expectedMaskBytes * 2) {
        throw new Error(`Labelmap ${labelmap.id} does not match this volume.`);
      }
    }
    const nextLabelmapBuffers: LabelmapBufferMap = Object.fromEntries(
      archive.labelmaps.map(({ id, data }) => [id, data]),
    );

    setSurfaceBlobs({});
    setSurfaceUrls((current) => {
      Object.values(current).forEach((url) => URL.revokeObjectURL(url));
      return {};
    });
    const nextSurfaceBlobs: SurfaceBlobMap = {};
    const nextSurfaceUrls: SurfaceUrlMap = {};
    for (const surface of archive.surfaces) {
      const blob = new Blob([byteRangeToArrayBuffer(surface.data)], {
        type: 'model/stl',
      });
      nextSurfaceBlobs[surface.id] = blob;
      nextSurfaceUrls[surface.id] = URL.createObjectURL(blob);
    }

    const restoredState = normalizeStudyState(archive.manifest.state);
    app.setDicomImportEngine(restoredState.dicomImportEngine);
    const view = restoredState.caseView;
    if (view && Array.isArray(view.cursor) && view.cursor.length === 3 &&
        view.cursor.every((v,i)=>Number.isInteger(v) && v>=0 && v<volume.meta.dimensions[i]) &&
        Object.values(VolumeAxis).includes(view.axis) && Number.isFinite(view.zoom) &&
        Number.isFinite(view.windowLevel?.window) && Number.isFinite(view.windowLevel?.level)) {
      app.setCursor({ x: view.cursor[0], y: view.cursor[1], z: view.cursor[2] });
      app.applyWindowLevel(view.windowLevel);
      app.setMprZoom(Math.min(8, Math.max(1, view.zoom)));
      app.setSelectedAxis(view.axis);
      setActiveAxis(view.axis);
      setInvertSlices(Boolean(view.invert));
    }
    setSelectedTooth(restoredState.toothInstances?.find(
      (t) => t.id === restoredState.selectedInstanceId,
    )?.fdi ?? null);
    setStudyState({
      ...restoredState,
      study: scanStudy ?? archive.manifest.state.study,
      images: restoredState.images.map((image) =>
        image.id === restoredImage.id
          ? {
              ...image,
              dimensions: volume.meta.dimensions,
              spacing: volume.meta.spacing,
            }
          : image,
      ),
      activeImageId: restoredImage.id,
    });
    setUnsavedModel(false);
    setPredictions(archive.predictions ?? []);
    setMaskBuffers(nextMaskBuffers);
    setLabelmapBuffers(nextLabelmapBuffers);
    setSurfaceBlobs(nextSurfaceBlobs);
    setSurfaceUrls(nextSurfaceUrls);
    setUndoStack([]);
    setRedoStack([]);
  };

  const importProject = async (file: File) => {
    if (!app.volume) return;
    try {
      await applyProjectArchive(await readProjectArchive(file));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Project import failed.');
    }
  };

  const importModelResult = async (file: File) => {
    const volume = app.volume;
    if (!volume || separationBusy || anatomyRunning) return;
    setReviewError('');
    setSeparationBusy(true);
    try {
      const heldBytes = volume.voxels.length * 5.25 +
        Object.values(maskBuffers).reduce((n, v) => n + v.byteLength, 0) +
        Object.values(labelmapBuffers).reduce((n, v) => n + v.byteLength, 0) +
        predictions.reduce((n, v) => n + v.data.byteLength, 0) +
        Object.values(surfaceBlobs).reduce((n, v) => n + v.size, 0);
      const budget = analysisBudgetBytes();
      const available = (budget - heldBytes - file.size * 2) / 2;
      if (available <= 0)
        throw new Error(
          'This result exceeds the editing memory budget. Open the complete result as a streamed case or use a desktop.',
        );
      const archive = await readProjectArchive(file, available);
      await assertProjectBinding(archive.manifest.binding, volume);
      if (appRef.current.volume !== volume)
        throw new Error(
          'The scan changed during import. Import the result into its matching scan.',
        );
      const next = mergeModelResult(
        studyStateRef.current,
        archive,
        volume.voxels.length,
      );
      setStudyState(next);
      setLabelmapBuffers((current) => ({
        ...current,
        ...Object.fromEntries(archive.labelmaps.map((l) => [l.id, l.data])),
      }));
      setPredictions((current) => [...current, ...(archive.predictions ?? [])]);
      setUnsavedModel(true);
      setUndoStack([]);
      setRedoStack([]);
    } catch (error) {
      setReviewError(
        error instanceof Error ? error.message : 'Model import failed.',
      );
    } finally {
      setSeparationBusy(false);
    }
  };

  const host = useEmbeddedHost();
  const saveCaseLabel = host?.canSave
    ? t('embed.save', { host: host.name || t('embed.thisApp') })
    : t('dental.viewer.saveCase');
  const persistLocalProject = async (state: StudyState, caseView: StudyState['caseView']) => {
    const surfaces = await Promise.all(
      Object.entries(surfaceBlobs).map(async ([id, blob]) => ({
        id,
        data: new Uint8Array(await blob.arrayBuffer()),
      })),
    );
    if (!app.volume) return;
    if (app.volume.meta.packageLevel === 'half' && app.volume.meta.packageLevels?.some(l => l.id === 'full'))
      throw new Error(t('library.needFull'));
    return saveEditorVersion(app.volume, {
      binding: await bindVolume(app.volume),
      predictions,
      labelmaps: Object.entries({
        ...buildLabelmapBuffers(
          studyState.segmentGroups.filter((g) => !labelmapBuffers[g.id]),
          maskBuffers,
          app.volume.voxels.length,
        ),
        ...labelmapBuffers,
      }).map(([id, data]) => ({ id, data })),
      state: { ...state, caseView },
      masks: Object.entries(maskBuffers).map(([id, data]) => ({ id, data })),
      surfaces,
    });
  };

  const saveLocalProject = async (saving = studyState, caseView = stateWithView.caseView) => {
    if (savingCase) return;
    setSavingCase(true);
    setLocalSize('');
    setCaseStatus(t('compare.saving'));
    try {
      const result = await persistLocalProject(saving, caseView);
      if (!result || appRef.current.volume !== app.volume) return;
      if (studyStateRef.current.analysisModels === saving.analysisModels)
        setUnsavedModel(false);
      setSavedState(saving);
      if (host?.canSave) {
        await sendVersionToHost(result);
        setCaseStatus(t('embed.saved', { host: host.name || t('embed.thisApp') }));
        return;
      }
      setCaseStatus(t('dental.viewer.caseSaved'));
      const kb = (bytes: number) => Math.ceil(bytes / 1024).toLocaleString();
      setLocalSize(
        t('compare.storage', {
          scan: kb(result.version.scanBytes),
          added: kb(result.addedBytes),
        }),
      );
    } catch (e) {
      setCaseStatus(
        e instanceof Error && e.name === 'QuotaExceededError'
          ? t('compare.quota')
          : e instanceof Error
            ? e.message
            : t('dental.viewer.saveFailed'),
      );
    } finally {
      setSavingCase(false);
    }
  };
  const restoreLocalProject = async () => {
    try {
      const volume = app.volume;
      if (!volume) return;
      const version = await latestForVolume(volume);
      if (version && appRef.current.volume === volume) {
        const native = volume.native?.metadata;
        if (version.hasStreamEdits || volume.meta.sourceOffset?.some(n => n !== 0) ||
            (native && (!sameVec3(native.dimensions, volume.meta.dimensions) ||
                        !sameVec3(native.spacing, volume.meta.spacing)))) {
          await app.openSavedVersion(version.id);
          return;
        }
        const data = await openVersionWorkspace(version.id, volume);
        await applyProjectArchive({
          ...data,
          manifest: { state: data.state, binding: data.binding },
          labelmaps: data.labelmaps ?? [],
        });
        return;
      }
      const archive = await loadLatestProject();
      if (!archive) throw new Error(t('dental.viewer.nothingSaved'));
      await applyProjectArchive(archive);
    } catch (error) {
      window.alert(
        error instanceof Error ? error.message : t('dental.viewer.restoreFailed'),
      );
    }
  };

  // ---------------------------------------------------------------------
  // Dental viewer chrome: tools, contrast presets, chart, report, shortcuts
  // ---------------------------------------------------------------------

  const { min: windowMin, max: windowMax } = app.windowBounds;
  const { min: levelMin, max: levelMax } = app.levelBounds;
  // Clamped to the slider bounds so a preset reads back as "active" after
  // the viewer applies (and clamps) it.
  const windowPresets = useMemo(
    () =>
      app.volume
        ? computeDentalWindowPresets(app.volume).map((preset) => ({
            ...preset,
            windowLevel: {
              window: Math.min(windowMax, Math.max(windowMin, preset.windowLevel.window)),
              level: Math.min(levelMax, Math.max(levelMin, preset.windowLevel.level)),
            },
          }))
        : [],
    [app.volume, windowMin, windowMax, levelMin, levelMax],
  );
  const presetMatchesDraft = (id: DentalWindowPresetId | null) => {
    const preset = windowPresets.find((item) => item.id === id);
    return (
      preset != null &&
      preset.windowLevel.window === app.windowLevelDraft.window &&
      preset.windowLevel.level === app.windowLevelDraft.level
    );
  };
  // Prefer the preset the user picked (several can coincide on flat data),
  // otherwise whichever preset the current window/level happens to match.
  const activePresetId: DentalWindowPresetId | null = presetMatchesDraft(chosenPreset)
    ? chosenPreset
    : (windowPresets.find((preset) => presetMatchesDraft(preset.id))?.id ?? null);
  const measureMode = measureModeForTool(studyState.activeTool);
  const dentalLayout: DentalLayout =
    studyState.layoutPreset === 'single'
      ? '3d'
      : studyState.layoutPreset === 'mpr-only'
        ? 'focus'
        : 'quad';
  const mobileView: MobileView = mobile3D ? '3d' : app.selectedAxis;
  const keyboardAxis = compactLayout ? app.selectedAxis : activeAxis;
  const scanLabel = app.volume?.meta.scanId ?? app.sourceLabel;

  const setTool = (tool: StudyTool) => {
    setStudyState((current) => ({ ...current, activeTool: tool }));
  };

  const applyPreset = (id: DentalWindowPresetId) => {
    const preset = windowPresets.find((item) => item.id === id);
    if (!preset) return;
    setChosenPreset(id);
    app.applyWindowLevel(preset.windowLevel);
  };

  const setDentalLayout = (layout: DentalLayout) => {
    setMaximizedPane(null);
    updateStudyViewState({
      layoutPreset:
        layout === '3d' ? 'single' : layout === 'focus' ? 'mpr-only' : 'mpr-3d',
    });
  };

  const setZoom = (zoom: number) => app.setMprZoom(Math.min(8, Math.max(1, zoom)));

  const selectAxisFromPane =
    (axis: VolumeAxis) => (point: { xRatio: number; yRatio: number }) => {
      setActiveAxis(axis);
      app.updateCursor(axis)(point);
      if (app.cursor && app.volume) {
        const p = axisPointToVoxel(
            axis,
            point,
            app.cursor,
            app.volume.meta.dimensions,
          ),
          i =
            (p[2] * app.volume.meta.dimensions[1] + p[1]) *
              app.volume.meta.dimensions[0] +
            p[0];
        const tooth = studyState.toothInstances?.find((t) => {
          const b = labelmapBuffers[t.groupId];
          return (
            b &&
            new Uint16Array(b.buffer, b.byteOffset, b.byteLength / 2)[i] ===
              t.value
          );
        });
        if (tooth) selectInstance(tooth.id, false);
      }
    };

  const stepSliceOnAxis = (axis: VolumeAxis, delta: number) => {
    setActiveAxis(axis);
    app.stepSlice(axis, delta);
  };

  const setSliceOnAxis = (axis: VolumeAxis, index: number) => {
    setActiveAxis(axis);
    app.setSliceIndex(axis, index);
  };

  const toggleMaximize = (pane: AxisViewportPaneId) =>
    setMaximizedPane((current) => (current === pane ? null : pane));

  // Measurements ---------------------------------------------------------

  const goToMeasurement = (measurement: StudyMeasurement) => {
    const point = measurement.points[0];
    if (!point) return;
    app.setCursor({ x: point[0], y: point[1], z: point[2] });
    if (measurement.plane) {
      const plane = measurement.plane as VolumeAxis;
      setActiveAxis(plane);
      if (compactLayout) {
        app.setSelectedAxis(plane);
        setMobile3D(false);
        setMobileSheet(null);
      }
    }
    setStudyState((current) => ({
      ...current,
      activeMeasurementId: measurement.id,
      measurements: current.measurements.map((item) =>
        item.id === measurement.id ? { ...item, visible: true } : item,
      ),
    }));
  };

  const toggleMeasurementVisible = (measurementId: string) => {
    setStudyState((current) => ({
      ...current,
      measurements: current.measurements.map((measurement) =>
        measurement.id === measurementId
          ? { ...measurement, visible: !measurement.visible }
          : measurement,
      ),
    }));
  };

  const renameMeasurement = (measurementId: string, name: string) => {
    setStudyState((current) => ({
      ...current,
      measurements: current.measurements.map((measurement) =>
        measurement.id === measurementId
          ? { ...measurement, name, updatedAt: Date.now() }
          : measurement,
      ),
      annotations: current.annotations.map((annotation) =>
        annotation.measurementId === measurementId
          ? { ...annotation, name }
          : annotation,
      ),
    }));
  };

  const deleteAllMeasurements = () => {
    setStudyState((current) => ({
      ...current,
      measurements: [],
      annotations: current.annotations.filter(
        (annotation) => annotation.kind !== 'measurement',
      ),
      activeMeasurementId: undefined,
    }));
  };

  const fileStem = (scanLabel || 'cbct').replace(/[^\w.-]+/g, '_');

  const exportMeasurementsCsv = () => {
    downloadText(
      measurementsToCsv(studyState.measurements),
      `${fileStem}-measurements.csv`,
      'text/csv',
    );
  };

  // Tooth chart ----------------------------------------------------------

  const conditionLabels = (finding: ToothFinding) =>
    finding.conditions
      .map((condition) => t(`dental.chart.conditions.${condition}`))
      .join(', ');

  const updateFindings = (
    update: (findings: ToothFinding[]) => ToothFinding[],
  ) => {
    setStudyState((current) => ({
      ...current,
      toothFindings: update(current.toothFindings).map((f) => ({
        ...f,
        instanceId:
          current.toothInstances?.find((t) => t.fdi === f.fdi)?.id ??
          f.instanceId,
      })),
    }));
  };

  const toggleCondition = (fdi: number, condition: ToothCondition) =>
    updateFindings((findings) => toggleToothCondition(findings, fdi, condition));

  const setToothNote = (fdi: number, note: string) =>
    updateFindings((findings) => upsertToothFinding(findings, fdi, { note }));

  const pinToothToCursor = (fdi: number) => {
    const cursor = app.cursor;
    if (!cursor) return;
    updateFindings((findings) =>
      upsertToothFinding(findings, fdi, { point: [cursor.x, cursor.y, cursor.z] }),
    );
  };

  const goToTooth = (fdi: number) => {
    const point = studyState.toothFindings.find((finding) => finding.fdi === fdi)?.point;
    if (!point) return;
    app.setCursor({ x: point[0], y: point[1], z: point[2] });
    if (compactLayout) {
      setMobile3D(false);
      setMobileSheet(null);
    }
  };

  const clearTooth = (fdi: number) =>
    updateFindings((findings) => findings.filter((finding) => finding.fdi !== fdi));

  const exportChartCsv = () => {
    downloadText(
      toothFindingsToCsv(studyState.toothFindings, (finding) => ({
        tooth: toothName(finding.fdi),
        conditions: conditionLabels(finding),
      })),
      `${fileStem}-tooth-chart.csv`,
      'text/csv',
    );
  };

  // Snapshots + report ---------------------------------------------------

  const captureViews = () => {
    const volume = app.volume;
    if (!volume) return [];
    const spacing = volume.meta.spacing;
    const views: Array<{
      axis: VolumeAxis;
      title: string;
      color: string;
      mmPerPixel: { x: number; y: number };
    }> = [
      {
        axis: VolumeAxis.Axial,
        title: t('dental.views.axial'),
        color: PLANE_COLORS.axial,
        mmPerPixel: { x: spacing[0], y: spacing[1] },
      },
      {
        axis: VolumeAxis.Coronal,
        title: t('dental.views.coronal'),
        color: PLANE_COLORS.coronal,
        mmPerPixel: { x: spacing[0], y: spacing[2] },
      },
      {
        axis: VolumeAxis.Sagittal,
        title: t('dental.views.sagittal'),
        color: PLANE_COLORS.sagittal,
        mmPerPixel: { x: spacing[1], y: spacing[2] },
      },
    ];
    return views.flatMap((view) => {
      const image = app.slices[view.axis];
      if (!image) return [];
      const shapes: SnapshotShape[] = (measurementShapes[view.axis] ?? []).map(
        (shape) => ({ kind: shape.kind, points: shape.points, label: shape.label }),
      );
      const sliceIndex =
        view.axis === VolumeAxis.Axial
          ? (app.cursor?.z ?? 0)
          : view.axis === VolumeAxis.Coronal
            ? (app.cursor?.y ?? 0)
            : (app.cursor?.x ?? 0);
      const title = `${view.title} · ${sliceIndex + 1}`;
      return [
        {
          title,
          canvas: renderSliceSnapshot({
            image,
            overlay: maskOverlays[view.axis] ?? null,
            shapes,
            invert: invertSlices,
            title,
            color: view.color,
            mmPerPixel: view.mmPerPixel,
          }),
        },
      ];
    });
  };

  const saveSnapshot = () => {
    const views = captureViews();
    if (views.length === 0) return;
    downloadCanvas(
      composeSnapshots(views.map((view) => view.canvas)),
      `${fileStem}-views.png`,
    );
  };

  const openReport = () => {
    const volume = app.volume;
    if (!volume) return;
    // Open the tab synchronously (inside the click) so popup blockers allow it.
    const reportWindow = window.open('', '_blank');
    const html = buildDentalReportHtml({
      title: `${t('dental.report.title')} — ${scanLabel}`,
      generatedAt: new Date(),
      scan: {
        id: scanLabel,
        format: volume.meta.formatLabel,
        dimensions: `${volume.meta.dimensions.join(' × ')} voxels`,
        voxelSize: `${volume.meta.spacing.map((value) => value.toFixed(3)).join(' × ')} mm`,
      },
      snapshots: captureViews().map((view) => ({
        label: view.title,
        dataUrl: view.canvas.toDataURL('image/png'),
      })),
      measurements: studyState.measurements.map((measurement) => {
        const slice = measurementSliceNumber(measurement);
        return {
          name: measurement.name,
          value: formatMeasurementValue(measurement),
          plane: measurement.plane ? t(`dental.views.${measurement.plane}`) : '—',
          slice: slice != null ? String(slice) : '—',
        };
      }),
      findings: studyState.toothFindings.map((finding) => ({
        fdi: finding.fdi,
        tooth: toothName(finding.fdi),
        conditions: conditionLabels(finding),
        note: finding.note,
        bookmarked: Boolean(finding.point),
      })),
      caseNotes: studyState.caseNotes,
      disclaimer: t('dental.report.disclaimer'),
      shareUrl: app.sourceUrl
        ? buildShareLink(window.location.href, { url: app.sourceUrl })
        : undefined,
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
    downloadText(html, `${fileStem}-report.html`, 'text/html');
    window.alert(t('dental.report.popupBlocked'));
  };

  // Slim scan package (.cbct.zip) ----------------------------------------

  const exportScanPackage = async (options: {
    name: string;
    contents: ScanPackageContents;
    storage: 'classic' | 'streamable';
    caseContents?: 'scan' | 'case';
    includePreview: boolean;
  }) => {
    const volume = app.volume;
    if (!volume) throw new Error('No scan is open.');
    let previewPng: Uint8Array | undefined;
    const axial = app.slices[VolumeAxis.Axial];
    if (options.includePreview && axial) {
      const canvas = renderSliceSnapshot({
        image: axial,
        title: '',
        color: PLANE_COLORS.axial,
        maxSide: 320,
      });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      );
      if (blob) previewPng = new Uint8Array(await blob.arrayBuffer());
    }
    const { blob } = await packScanPackage(volume, {
      name: options.name,
      windowLevel: app.windowLevel,
      contents: options.contents,
      storage: options.storage,
      previewPng,
      analysis:
        options.caseContents === 'case'
          ? {
              state: stateWithView,
              binding: await bindVolume(volume),
              masks: Object.entries(maskBuffers).map(([id, data]) => ({
                id,
                data,
              })),
              labelmaps: Object.entries({
                ...buildLabelmapBuffers(
                  studyState.segmentGroups.filter(
                    (g) => !labelmapBuffers[g.id],
                  ),
                  maskBuffers,
                  volume.voxels.length,
                ),
                ...labelmapBuffers,
              }).map(([id, data]) => ({ id, data })),
              predictions,
              surfaces: await Promise.all(
                Object.entries(surfaceBlobs).map(async ([id, blob]) => ({
                  id,
                  data: new Uint8Array(await blob.arrayBuffer()),
                })),
              ),
            }
          : undefined,
    });
    downloadBlob(blob, scanPackageFileName(options.name));
    return { bytes: blob.size };
  };

  const selectInstance = (id: string, move = true, additive = false) => {
    const tooth = studyState.toothInstances?.find((t) => t.id === id);
    if (!tooth) return;
    setSelectedTooth(tooth.fdi);
    setStudyState((c) => ({
      ...c,
      selectedInstanceId: id,
      outlineComparison: undefined,
      toothSelection: additive
        ? selectionIds(c).includes(id)
          ? selectionIds(c).filter((item) => item !== id)
          : [...selectionIds(c), id]
        : [id],
      activeMaskId: undefined,
      activeSegmentGroupId: tooth.groupId,
      segmentGroups: c.segmentGroups.map((g) =>
        g.id === tooth.groupId ? { ...g, activeSegmentValue: tooth.value } : g,
      ),
    }));
    if (move && !additive)
      app.setCursor({
        x: Math.round(tooth.centroid[0]),
        y: Math.round(tooth.centroid[1]),
        z: Math.round(tooth.centroid[2]),
      });
  };
  const selectChartTooth = (fdi: number | null) => {
    setSelectedTooth(fdi);
    const tooth = studyState.toothInstances?.find(
      (t) => t.fdi === fdi && fdi !== null,
    );
    if (tooth) selectInstance(tooth.id);
    else setStudyState((c) => ({ ...c, selectedInstanceId: undefined }));
  };
  const revise = (
    action: string,
    instanceIds: string[],
    update: (state: StudyState) => StudyState,
  ) => {
    setUndoStack((c) => [...c, snapshotMasks(true)].slice(-24));
    setRedoStack([]);
    setStudyState((c) => ({
      ...update(c),
      analysisRevisions: [
        ...(c.analysisRevisions ?? []),
        { id: createAppId('revision'), at: Date.now(), action, instanceIds },
      ],
    }));
  };
  const changeTooth = (id: string, changes: Partial<ToothInstance>) => {
    setReviewError('');
    if (
      changes.fdi !== undefined &&
      changes.fdi !== null &&
      (!FDI_NUMBERS.includes(changes.fdi) ||
        studyState.toothInstances?.some(
          (t) =>
            t.id !== id &&
            t.fdi === changes.fdi &&
            t.groupId ===
              studyState.toothInstances?.find((x) => x.id === id)?.groupId,
        ))
    ) {
      setReviewError(
        'This FDI number is already assigned or invalid. Correct the other tooth first.',
      );
      return;
    }
    revise(
      changes.fdi !== undefined ? 'assign FDI' : 'review outline',
      [id],
      (c) => {
        const old = c.toothInstances?.find((t) => t.id === id);
        return {
          ...c,
          toothInstances: c.toothInstances?.map((t) =>
            t.id === id ? { ...t, ...changes } : t,
          ),
          toothFindings:
            changes.fdi != null
              ? c.toothFindings.map((f) =>
                  f.instanceId === id || (!f.instanceId && f.fdi === old?.fdi)
                    ? { ...f, instanceId: id, fdi: changes.fdi! }
                    : f,
                )
              : c.toothFindings,
        };
      },
    );
    if (changes.fdi !== undefined) setSelectedTooth(changes.fdi);
  };
  const pickToothGroup = (group: ToothGroupId) => {
    const list = teethInGroup(studyState.toothInstances ?? [], group);
    if (!list.length) return;
    setStudyState((c) => ({
      ...c,
      outlineComparison: undefined,
      toothSelection: list.map((t) => t.id),
      selectedInstanceId: list[0].id,
      toothVisibility: 'selected',
    }));
    const box = selectionBounds(list, app.volume!.meta.dimensions, 0)!;
    app.setCursor({
      x: Math.round(box.start[0] + box.shape[0] / 2),
      y: Math.round(box.start[1] + box.shape[1] / 2),
      z: Math.round(box.start[2] + box.shape[2] / 2),
    });
  };
  const swapToothSides = () =>
    revise(
      'swap left/right numbering',
      (studyState.toothInstances ?? []).map((t) => t.id),
      (c) => ({
        ...c,
        toothInstances: c.toothInstances?.map((t) => ({
          ...t,
          fdi: mirrorFdi(t.fdi),
        })),
        toothFindings: c.toothFindings.map((f) =>
          f.instanceId ? { ...f, fdi: mirrorFdi(f.fdi) ?? f.fdi } : f,
        ),
      }),
    );
  const exportToothModel = async (request: ToothModelRequest) => {
    const volume = app.volume;
    if (!volume) return;
    const chosen = selectionIds({
      toothSelection: studyState.toothSelection,
      selectedInstanceId: studyState.selectedInstanceId,
    });
    const teeth = (studyState.toothInstances ?? []).filter(
      (t) => chosen.includes(t.id) && labelmapBuffers[t.groupId],
    );
    setModelExportBusy(true);
    setModelExportStatus('');
    try {
      const dims = volume.meta.dimensions;
      const { zip, reports } = await buildToothModelZip({
        teeth,
        allTeeth: studyState.toothInstances ?? [],
        dims,
        spacing: volume.meta.spacing,
        scanName: volume.meta.scanId,
        model: {
          ...request,
          superiorSign:
            (volume.meta.patientAxes?.superior?.[2] ?? 1) < 0 ? -1 : 1,
        },
        read: async (groupId, start, shape) => ({
          scan: cropVolume(volume.voxels, dims, start, shape),
          labels: cropVolume(
            readLabels(labelmapBuffers[groupId]),
            dims,
            start,
            shape,
          ),
        }),
        onProgress: (done, total) =>
          setModelExportStatus(
            t('dental.toothExport.meshing', { done, total }),
          ),
        compute: {
          part: (input) => compute('toothPart', input),
          arch: (options) => compute('archModel', options),
        },
      });
      const url = URL.createObjectURL(zip);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${volume.meta.scanId}-${request.crownOnly ? 'crowns' : 'teeth'}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setModelExportStatus(
        t('dental.toothExport.saved', { count: reports.length }),
      );
    } catch (error) {
      setModelExportStatus(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setModelExportBusy(false);
    }
  };
  // One tooth the model cut in two shares a large surface with its other part.
  const [toothSplits, setToothSplits] = useState<
    Array<{ a: ToothInstance; b: ToothInstance; sharedMm2: number }>
  >([]);
  const [focusToothId, setFocusToothId] = useState<string | null>(null);
  useEffect(() => {
    const volume = app.volume;
    const teeth = studyState.toothInstances ?? [];
    if (!volume || teeth.length < 2) return;
    let cancelled = false;
    const dims = volume.meta.dimensions;
    void findSplitTeeth(
      teeth,
      dims,
      volume.meta.spacing,
      async (groupId, start, shape) =>
        labelmapBuffers[groupId]
          ? cropVolume(readLabels(labelmapBuffers[groupId]), dims, start, shape)
          : new Uint16Array(shape[0] * shape[1] * shape[2]),
      15,
      (input) => compute('sharedSurface', input),
    ).then((found) => {
      if (!cancelled) setToothSplits(found);
    });
    return () => {
      cancelled = true;
    };
  }, [app.volume, studyState.toothInstances, labelmapBuffers]);
  const readToothCrop = useCallback<ToothCropReader>(
    async (groupId, start, shape) => {
      const volume = app.volume!;
      const dims = volume.meta.dimensions;
      return {
        scan: cropVolume(volume.voxels, dims, start, shape),
        labels: labelmapBuffers[groupId]
          ? cropVolume(readLabels(labelmapBuffers[groupId]), dims, start, shape)
          : new Uint16Array(shape[0] * shape[1] * shape[2]),
      };
    },
    [app.volume, labelmapBuffers],
  );
  const toothOverlaps = useMemo(
    () => overlappingTeeth(studyState.toothInstances ?? []),
    [studyState.toothInstances],
  );
  const toothNumbersMirrored = useMemo(
    () =>
      numberingLooksMirrored(
        studyState.toothInstances ?? [],
        (app.volume?.meta.patientAxes?.left?.[0] ?? 1) < 0 ? -1 : 1,
      ),
    [studyState.toothInstances, app.volume],
  );
  const selectedInstance = studyState.toothInstances?.find(
    (t) => t.id === studyState.selectedInstanceId,
  );
  const newManualTooth=()=>{
    if(!app.volume||!studyState.study||!studyState.activeImageId)return;
    const group=createStudySegmentGroup(studyState.study.id,studyState.activeImageId,{name:'Manual tooth outline',segments:[createStudySegment({value:1,name:'Unassigned tooth',color:'#38bdf8'})]});
    revise('start manual tooth',[],c=>({...c,selectedInstanceId:undefined,activeMaskId:undefined,activeSegmentGroupId:group.id,activeTool:'mask-brush',segmentGroups:[...c.segmentGroups,group],analysisLayers:[...(c.analysisLayers??[]),{id:group.id,role:'teeth'}]}));
    setLabelmapBuffers(c=>({...c,[group.id]:new Uint8Array(app.volume!.voxels.length*2)}));setSelectedTooth(null);setReviewOpen(false);
  };
  const editInstance = (erase: boolean) => {
    if (!selectedInstance) return;
    selectInstance(selectedInstance.id, false);
    setStudyState((c) => ({
      ...c,
      activeTool: erase ? 'mask-erase' : 'mask-brush',
    }));
    setReviewOpen(false);
  };
  const replaceToothLabels = (
    labels: Uint16Array,
    action: string,
    parentIds: string[],
    newValue?: number,
  ) => {
    if (!selectedInstance || !app.volume) return;
    const groupId = selectedInstance.groupId;
    const instances = summarizeTeeth(
      labels,
      app.volume.meta.dimensions,
      groupId,
      studyState.toothInstances,
    ).map((t) => ({
      ...t,
      review: 'corrected' as const,
      ...(t.value === newValue ? { parentIds, fdi: null } : {}),
      ...(action === 'merge teeth' && t.id === selectedInstance.id
        ? { parentIds }
        : {}),
    }));
    revise(action, parentIds, (c) => ({
      ...c,
      toothInstances: [
        ...(c.toothInstances ?? []).filter((t) => t.groupId !== groupId),
        ...instances,
      ],
      segmentGroups: c.segmentGroups.map((g) =>
        g.id === groupId
          ? {
              ...g,
              segments: instances.map((t, i) =>
                createStudySegment({
                  value: t.value,
                  name: t.fdi ? `FDI ${t.fdi}` : `Tooth ${i + 1}`,
                  color: '#38bdf8',
                  voxelCount: t.voxelCount,
                }),
              ),
            }
          : g,
      ),
    }));
    setLabelmapBuffers((c) => ({
      ...c,
      [groupId]: uint16ArrayToBytes(labels),
    }));
  };
  const splitInstance = (axis: 0 | 1 | 2) => {
    setReviewError('');
    try {
      if (!selectedInstance || !app.volume || !app.cursor) return;
      const result = splitTooth(
        readLabels(labelmapBuffers[selectedInstance.groupId]),
        app.volume.meta.dimensions,
        selectedInstance.value,
        axis,
        [app.cursor.x, app.cursor.y, app.cursor.z][axis],
      );
      replaceToothLabels(
        result.labels,
        'split tooth',
        [selectedInstance.id],
        result.newValue,
      );
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : String(e));
    }
  };
  const mergeInstance = (id: string, keepId?: string) => {
    setReviewError('');
    try {
      const other = studyState.toothInstances?.find((t) => t.id === id);
      const keep = keepId
        ? studyState.toothInstances?.find((t) => t.id === keepId)
        : selectedInstance;
      if (!keep || !other || other.groupId !== keep.groupId) return;
      replaceToothLabels(
        mergeTeeth(
          readLabels(labelmapBuffers[keep.groupId]),
          keep.value,
          other.value,
        ),
        'merge teeth',
        [keep.id, other.id],
      );
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : String(e));
    }
  };
  const separateTeeth = (
    source: string,
    values: number[],
    minMm3: number,
    core: number,
  ) => {
    const volume = app.volume;
    if (
      !volume ||
      !studyState.study ||
      !studyState.activeImageId ||
      separationBusy
    )
      return;
    setReviewError('');
    if (
      !Number.isFinite(minMm3) ||
      minMm3 <= 0 ||
      !Number.isFinite(core) ||
      core < 1 ||
      core > 20 ||
      values.some((v) => !Number.isInteger(v) || v < 1 || v > 65535)
    ) {
      setReviewError('Choose valid label values, minimum size and core size.');
      return;
    }
    const groupBytes = labelmapBuffers[source];
    const binary = maskBuffers[source];
    if (!groupBytes && !binary) {
      setReviewError('The selected source has no voxel data.');
      return;
    }
    const mask = groupBytes
      ? Uint8Array.from(readLabels(groupBytes), (v) =>
          values.includes(v) ? 1 : 0,
        )
      : new Uint8Array(binary);
    const worker = new Worker(
      new URL('../workers/toothSeparation.worker.ts', import.meta.url),
      { type: 'module' },
    );
    separationWorker.current = worker;
    setSeparationBusy(true);
    const snapshot = snapshotMasks();
    const finish = () => {
      worker.terminate();
      separationWorker.current = null;
      setSeparationBusy(false);
    };
    worker.onerror = () => {
      setReviewError('Tooth separation failed. Try a smaller region.');
      finish();
    };
    worker.onmessage = (
      event: MessageEvent<{ labels: Uint16Array; error?: string }>,
    ) => {
      finish();
      if (event.data.error) {
        setReviewError(event.data.error);
        return;
      }
      const group = createStudySegmentGroup(
          studyState.study!.id,
          studyState.activeImageId!,
          { name: 'Individual teeth' },
        ),
        labels = event.data.labels;
      const instances = summarizeTeeth(
        labels,
        volume.meta.dimensions,
        group.id,
      );
      if (!instances.length) {
        setReviewError(
          'No regions exceed the minimum size. Lower it and retry.',
        );
        return;
      }
      group.segments = instances.map((t, i) =>
        createStudySegment({
          value: t.value,
          name: `Tooth ${i + 1}`,
          color: '#38bdf8',
          voxelCount: t.voxelCount,
        }),
      );
      group.activeSegmentValue = instances[0].value;
      const predictionId = createAppId('prediction');
      setPredictions((c) => [
        ...c,
        { id: predictionId, data: uint16ArrayToBytes(new Uint16Array(labels)) },
      ]);
      setUndoStack((c) => [...c, snapshot].slice(-24));
      setRedoStack([]);
      setLabelmapBuffers((c) => ({
        ...c,
        [group.id]: uint16ArrayToBytes(labels),
      }));
      setStudyState((c) => ({
        ...c,
        segmentGroups: [...c.segmentGroups, group],
        activeSegmentGroupId: group.id,
        activeMaskId: undefined,
        selectedInstanceId: instances[0].id,
        toothInstances: [...(c.toothInstances ?? []), ...instances],
        analysisLayers: [
          ...(c.analysisLayers ?? []),
          { id: group.id, role: 'teeth', predictionId },
          { id: predictionId, role: 'prediction' },
        ],
        analysisRevisions: [
          ...(c.analysisRevisions ?? []),
          {
            id: createAppId('revision'),
            at: Date.now(),
            action: `watershed separation; source=${source}; labels=${values.join(',')}; core=${core}; minMm3=${minMm3}`,
            instanceIds: instances.map((t) => t.id),
          },
        ],
      }));
    };
    worker.postMessage(
      {
        mask,
        dimensions: volume.meta.dimensions,
        minVoxels: Math.ceil(
          minMm3 / volume.meta.spacing.reduce((a, b) => a * b, 1),
        ),
        coreThreshold: core,
        maxRoi: compactLayout ? 4000000 : 12000000,
      },
      [mask.buffer],
    );
  };
  const cancelDetector = () => {
    detectorWorker.current?.terminate();
    detectorWorker.current = null;
    setDetectorStatus(null);
  };
  const detector: DetectorControls = {
    status: detectorStatus,
    cancel: cancelDetector,
    disabled:
      separationBusy ||
      anatomyRunning ||
      savingCase ||
      !studyState.study ||
      !studyState.activeImageId,
    add(minimum) {
      if (
        !detectorWorker.current ||
        !detectorStatus?.sizes ||
        detectorStatus.mapping
      )
        return;
      setDetectorStatus({ ...detectorStatus, mapping: true });
      detectorWorker.current.postMessage({ minimum });
    },
    start(model) {
      const volume = app.volume;
      if (
        !volume ||
        !studyState.study ||
        !studyState.activeImageId ||
        detectorWorker.current ||
        detector.disabled
      )
        return;
      const { dimensions, spacing } = volume.meta;
      const [w, h, d] = dimensions;
      const gridCount = dimensions.reduce(
        (n, v, i) => n * Math.max(1, Math.round((v * spacing[i]) / 0.3)),
        1,
      );
      const held =
        [
          ...Object.values(labelmapBuffers),
          ...Object.values(maskBuffers),
          ...predictions.map((p) => p.data),
        ].reduce((n, b) => n + b.byteLength, 0) +
        Object.values(surfaceBlobs).reduce((n, b) => n + b.size, 0);
      const mib = 1024 * 1024;
      // Reserve space for source + render data, worker transfer, two labelmaps,
      // distance transforms, tracked markers and runtime scratch space.
      const estimate =
        held + volume.voxels.length * 11.25 + gridCount * 30 + 96 * mib;
      if (
        !Number.isSafeInteger(gridCount) ||
        estimate > analysisBudgetBytes()
      ) {
        setReviewError(
          t('detector.budget', { size: Math.ceil(estimate / mib) }),
        );
        return;
      }
      const group = createStudySegmentGroup(
        studyState.study.id,
        studyState.activeImageId,
        { name: model?.name ?? BUNDLED_DETECTOR.name },
      );
      const name = model?.name ?? t('detector.current');
      let info: DetectorInfo = BUNDLED_DETECTOR;
      let grey: DetectorWindow | undefined;
      setReviewError('');
      setDetectorStatus({ name, progress: 0 });
      const fail = (message: string) => {
        cancelDetector();
        setReviewError(message);
      };
      try {
        const worker = new Worker(
          new URL('../workers/toothSegYolo.worker.ts', import.meta.url),
          { type: 'module' },
        );
        detectorWorker.current = worker;
        worker.onerror = () => {
          if (detectorWorker.current === worker) fail(t('detector.failure'));
        };
        worker.onmessage = ({ data }: MessageEvent<DetectorEvent>) => {
          if (detectorWorker.current !== worker) return;
          if (
            appRef.current.volume !== volume ||
            studyStateRef.current.study?.id !== group.studyId ||
            studyStateRef.current.activeImageId !== group.imageId
          ) {
            cancelDetector();
            return;
          }
          if (data.type === 'error') {
            fail(data.message);
            return;
          }
          if (data.type === 'progress') {
            setDetectorStatus({
              name,
              progress: Math.floor((100 * data.completed) / data.total),
            });
            return;
          }
          if (data.type === 'candidates') {
            if (!data.sizes.length) {
              fail(t('detector.empty'));
              return;
            }
            info = data.detector;
            grey = data.window;
            group.name = info.name;
            setDetectorStatus({
              name: model ? info.name : name,
              progress: 100,
              sizes: data.sizes,
              detector: info,
              window: grey,
            });
            return;
          }
          const { labels, instances, minimum } = data;
          if (!instances.length || labels.length !== volume.voxels.length) {
            fail(t('detector.empty'));
            return;
          }
          const first = instances.reduce((a, b) =>
            a.voxelCount > b.voxelCount ? a : b,
          );
          const modelId = createAppId('model'),
            predictionId = createAppId('prediction');
          group.activeSegmentValue = first.value;
          group.segments = instances.map((x) =>
            createStudySegment({
              value: x.value,
              name: t('compare.region', { value: x.value }),
              color: '#38bdf8',
              voxelCount: x.voxelCount,
            }),
          );
          const bytes = new Uint8Array(labels.buffer);
          setLabelmapBuffers((c) => ({ ...c, [group.id]: bytes }));
          setPredictions((c) => [
            ...c,
            { id: predictionId, data: bytes.slice() },
          ]);
          setStudyState((c) => ({
            ...c,
            activeMaskId: undefined,
            activeSegmentGroupId: group.id,
            segmentGroups: [...c.segmentGroups, group],
            selectedInstanceId: first.id,
            toothSelection: [first.id],
            toothVisibility: 'selected',
            outlineComparison: undefined,
            toothInstances: [...(c.toothInstances ?? []), ...instances],
            analysisModels: [
              ...(c.analysisModels ?? []),
              {
                id: modelId,
                name: info.name,
                version: info.version,
                weightsSha256: info.hash,
                createdAt: Date.now(),
                preprocessing: {
                  spacingMm: 0.3,
                  confidence: 0.15,
                  maskThreshold: 0.7,
                  minimumVoxels: minimum,
                  maxRegions: 64,
                  window: [grey!.low, grey!.high],
                  windowSource:
                    grey!.kind === 'ct'
                      ? 'training CT window'
                      : 'scan percentiles 0.5-99.5',
                  ...(info.numbers
                    ? { numbering: 'class votes; side from orientation' }
                    : {}),
                  mapping: 'nearest-center',
                  separation: 'tracked watershed',
                },
              },
            ],
            analysisLayers: [
              ...(c.analysisLayers ?? []),
              { id: group.id, role: 'teeth', modelId, predictionId },
              { id: predictionId, role: 'prediction', modelId },
            ],
            analysisRevisions: [
              ...(c.analysisRevisions ?? []),
              {
                id: createAppId('revision'),
                at: Date.now(),
                action: 'Add browser detector proposals',
                instanceIds: instances.map((i) => i.id),
                modelId,
              },
            ],
          }));
          setUnsavedModel(true);
          setUndoStack([]);
          setRedoStack([]);
          setSelectedTooth(null);
          setLocalSize('');
          setCaseStatus(t('detector.added', { total: instances.length }));
          app.setCursor({
            x: Math.round(first.centroid[0]),
            y: Math.round(first.centroid[1]),
            z: Math.round(first.centroid[2]),
          });
          cancelDetector();
        };
        const request: ToothYoloRequest = {
          voxels: volume.voxels.slice().buffer,
          dims: [d, h, w],
          spacing,
          review: {
            model,
            groupId: group.id,
            axes: archAxesFromMeta(volume.meta),
          },
        };
        worker.postMessage(request, [request.voxels]);
      } catch (e) {
        fail(e instanceof Error ? e.message : t('detector.failure'));
      }
    },
  };
  const comparison: CompareControls = {
    pair,
    counts: comparisonCounts,
    saving: savingCase,
    compare(a, b, mode) {
      setStudyState((c) => ({
        ...c,
        activeTool: 'crosshair',
        toothSelection: [a.id, b.id],
        selectedInstanceId: a.id,
        activeMaskId: undefined,
        activeSegmentGroupId: a.groupId,
        toothVisibility: 'selected',
        outlineComparison: mode,
      }));
      if (!pair || pair.a.tooth.id !== a.id) {
        setMobileSheet(null);
        setMobile3D(false);
        if (dentalLayout === '3d') setDentalLayout('quad');
        if (maximizedPane === 'extra') setMaximizedPane(null);
        app.setCursor({
          x: Math.round(a.centroid[0]),
          y: Math.round(a.centroid[1]),
          z: Math.round(a.centroid[2]),
        });
      }
    },
    jump(z) {
      if (!app.cursor) return;
      setMobile3D(false);
      if (dentalLayout === '3d') setDentalLayout('quad');
      setMaximizedPane(null);
      setActiveAxis(VolumeAxis.Axial);
      app.setSelectedAxis(VolumeAxis.Axial);
      app.setCursor({ ...app.cursor, z });
    },
    accept(tooth) {
      if (savingCase || !pair) return;
      const next: StudyState = {
        ...studyState,
        selectedInstanceId: tooth.id,
        toothSelection: [tooth.id],
        activeMaskId: undefined,
        activeSegmentGroupId: tooth.groupId,
        outlineComparison: undefined,
        toothVisibility: 'selected',
        segmentGroups: studyState.segmentGroups.map((g) =>
          g.id === tooth.groupId
            ? { ...g, activeSegmentValue: tooth.value, visible: true }
            : g,
        ),
        toothInstances: studyState.toothInstances?.map((x) =>
          x.id === tooth.id ? { ...x, review: 'accepted' } : x,
        ),
        analysisRevisions: [
          ...(studyState.analysisRevisions ?? []),
          {
            id: createAppId('revision'),
            at: Date.now(),
            action: 'Accept compared outline',
            instanceIds: [tooth.id],
            modelId: studyState.analysisLayers?.find(
              (l) => l.id === tooth.groupId,
            )?.modelId,
          },
        ],
      };
      setSelectedTooth(tooth.fdi);
      const cursor = tooth.centroid.map(Math.round) as Vec3;
      app.setCursor({ x: cursor[0], y: cursor[1], z: cursor[2] });
      setUndoStack((c) => [...c, snapshotMasks(true)].slice(-24));
      setRedoStack([]);
      setStudyState(next);
      void saveLocalProject(next, stateWithView.caseView
        ? { ...stateWithView.caseView, cursor }
        : undefined);
    },
  };
  // Isolation crops the 3D texture to the chosen teeth at full resolution, so
  // the camera frames them; it never walks the whole volume on the main thread.
  const isolated3D = useMemo(() => {
    const mode = studyState.toothVisibility ?? 'all';
    if (!app.prepared3D || !app.volume || mode === 'all') return app.prepared3D;
    const dims = app.volume.meta.dimensions;
    if (mode === 'hide-teeth') {
      const toothLayers = (studyState.analysisLayers ?? [])
        .filter((layer) => layer.role === 'teeth' && labelmapBuffers[layer.id])
        .map((layer) => readLabels(labelmapBuffers[layer.id]));
      return toothLayers.length
        ? hideTeethInPreview(app.prepared3D, toothLayers, dims)
        : app.prepared3D;
    }
    const chosen =
      pair?.mode === 'a'
        ? [pair.a.tooth.id]
        : pair?.mode === 'b'
          ? [pair.b.tooth.id]
          : selectionIds({
              toothSelection: studyState.toothSelection,
              selectedInstanceId: studyState.selectedInstanceId,
            });
    const teeth = (studyState.toothInstances ?? []).filter(
      (t) => chosen.includes(t.id) && labelmapBuffers[t.groupId],
    );
    const box = selectionBounds(
      teeth,
      dims,
      studyState.showSurroundingBone ? 24 : 6,
    );
    if (!box) return app.prepared3D;
    const groupIds = [...new Set(teeth.map((t) => t.groupId))];
    return buildIsolatedVolume({
      scan: cropVolume(app.volume.voxels, dims, box.start, box.shape),
      labels: groupIds.map((groupId) => ({
        groupId,
        words: cropVolume(
          readLabels(labelmapBuffers[groupId]),
          dims,
          box.start,
          box.shape,
        ),
      })),
      start: box.start,
      shape: box.shape,
      spacing: app.volume.meta.spacing,
      teeth,
      scalarRange: app.prepared3D.scalarRange,
      threshold: app.prepared3D.threshold,
      context: studyState.showSurroundingBone,
    });
  }, [
    pair,
    app.prepared3D,
    app.volume,
    labelmapBuffers,
    studyState.toothVisibility,
    studyState.showSurroundingBone,
    studyState.analysisLayers,
    studyState.toothInstances,
    studyState.toothSelection,
    studyState.selectedInstanceId,
  ]);
  const focusInstance = studyState.toothInstances?.find(
    (t) => t.id === focusToothId,
  );
  const focusModal =
    focusInstance && app.volume ? (
      <ErrorBoundary area="tooth focus" inline>
        <ToothFocusView
          key={focusInstance.id}
          tooth={focusInstance}
          name={focusInstance.fdi ? `Tooth ${focusInstance.fdi}` : 'Unnumbered tooth'}
          allTeeth={studyState.toothInstances ?? []}
          dims={app.volume.meta.dimensions}
          spacing={app.volume.meta.spacing}
          superiorSign={(app.volume.meta.patientAxes?.superior?.[2] ?? 1) < 0 ? -1 : 1}
          read={readToothCrop}
          windowLevel={app.windowLevel}
          onClose={() => setFocusToothId(null)}
          onJump={(voxel) => app.setCursor({ x: voxel[0], y: voxel[1], z: voxel[2] })}
        />
      </ErrorBoundary>
    ) : null;
  const reviewLabel = studyState.toothInstances?.length
    ? t('dental.review.title')
    : t('detector.find');
  const reviewPanel = reviewOpen ? (
    <ToothReviewPanel
      detector={detector}
      comparison={comparison}
      localSize={localSize}
      multi={reviewMulti}
      onMultiChange={setReviewMulti}
      touch={compactLayout}
      state={studyState}
      busy={separationBusy || !!detectorStatus}
      error={reviewError}
      onClose={() => setReviewOpen(false)}
      onSelect={(id, additive) => selectInstance(id, true, additive)}
      onPickGroup={pickToothGroup}
      mirrored={toothNumbersMirrored}
      onSwapSides={swapToothSides}
      overlaps={toothOverlaps}
      splits={toothSplits}
      onMergePair={(keepId, mergeId) => {
        selectInstance(keepId, false);
        mergeInstance(mergeId, keepId);
      }}
      onFocus={(id) => setFocusToothId(id)}
      exportBusy={modelExportBusy}
      exportStatus={modelExportStatus}
      onExportModel={(request) => void exportToothModel(request)}
      onSeparate={separateTeeth}
      onChange={changeTooth}
      onCorrect={editInstance}
      onNewTooth={newManualTooth}
      onExportAnalysis={exportProject}
      onImportModel={(file) => void importModelResult(file)}
      onAnatomy={(variant) => void runFullAnatomy(variant)}
      anatomyBusy={anatomyRunning}
      onCancelAnatomy={cancelFullAnatomy}
      onSurface={() => void createSurfaceFromActiveMask()}
      surfaceBusy={Boolean(surfaceStatus)}
      onSplit={splitInstance}
      onMerge={(id) => mergeInstance(id)}
      onVisibility={(toothVisibility, showSurroundingBone) =>
        setStudyState((c) => ({
          ...c,
          toothVisibility,
          showSurroundingBone,
          outlineComparison: undefined,
        }))
      }
      onUndo={undoMaskEdit}
      onRedo={redoMaskEdit}
      canUndo={undoStack.length > 0}
      canRedo={redoStack.length > 0}
    />
  ) : null;
  const dockedReviewPanel = reviewOpen ? (
    <ToothReviewPanel
      detector={detector}
      comparison={comparison}
      localSize={localSize}
      multi={reviewMulti}
      onMultiChange={setReviewMulti}
      docked
      state={studyState}
      busy={separationBusy || !!detectorStatus}
      error={reviewError}
      onClose={() => setReviewOpen(false)}
      onSelect={(id, additive) => selectInstance(id, true, additive)}
      onPickGroup={pickToothGroup}
      mirrored={toothNumbersMirrored}
      onSwapSides={swapToothSides}
      overlaps={toothOverlaps}
      splits={toothSplits}
      onMergePair={(keepId, mergeId) => {
        selectInstance(keepId, false);
        mergeInstance(mergeId, keepId);
      }}
      onFocus={(id) => setFocusToothId(id)}
      exportBusy={modelExportBusy}
      exportStatus={modelExportStatus}
      onExportModel={(request) => void exportToothModel(request)}
      onSeparate={separateTeeth}
      onChange={changeTooth}
      onCorrect={editInstance}
      onNewTooth={newManualTooth}
      onExportAnalysis={exportProject}
      onImportModel={(file) => void importModelResult(file)}
      onAnatomy={(variant) => void runFullAnatomy(variant)}
      anatomyBusy={anatomyRunning}
      onCancelAnatomy={cancelFullAnatomy}
      onSurface={() => void createSurfaceFromActiveMask()}
      surfaceBusy={Boolean(surfaceStatus)}
      onSplit={splitInstance}
      onMerge={(id) => mergeInstance(id)}
      onVisibility={(toothVisibility, showSurroundingBone) =>
        setStudyState((c) => ({
          ...c,
          toothVisibility,
          showSurroundingBone,
          outlineComparison: undefined,
        }))
      }
      onUndo={undoMaskEdit}
      onRedo={redoMaskEdit}
      canUndo={undoStack.length > 0}
      canRedo={redoStack.length > 0}
    />
  ) : null;

  // Keyboard shortcuts (desktop and tablets with keyboards) ---------------

  const handleViewerKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (
      event.defaultPrevented ||
      event.altKey ||
      target?.closest(
        'input, textarea, select, [contenteditable="true"], [role="listbox"]',
      )
    ) {
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    const key = event.key;
    const toolForKey = DENTAL_TOOLS.find(
      (item) => item.shortcut.toLowerCase() === key.toLowerCase(),
    );
    if (key === 'Escape') {
      setTool('crosshair');
      setMobileSheet(null);
    } else if (toolForKey) {
      setTool(toolForKey.tool);
    } else if (key === 'i' || key === 'I') {
      setInvertSlices((current) => !current);
    } else if (/^[1-6]$/.test(key)) {
      const preset = windowPresets[Number(key) - 1];
      if (preset) applyPreset(preset.id);
    } else if (key === 'ArrowUp' || key === 'PageUp') {
      app.stepSlice(
        keyboardAxis,
        event.shiftKey || key === 'PageUp' ? -10 : -1,
      );
    } else if (key === 'ArrowDown' || key === 'PageDown') {
      app.stepSlice(
        keyboardAxis,
        event.shiftKey || key === 'PageDown' ? 10 : 1,
      );
    } else if (key === '+' || key === '=') {
      setZoom(app.mprZoom * 1.25);
    } else if (key === '-' || key === '_') {
      setZoom(app.mprZoom / 1.25);
    } else if (key === '0') {
      setZoom(1);
    } else if ((key === 'f' || key === 'F') && !compactLayout) {
      toggleMaximize(keyboardAxis);
    } else if (key === 's' || key === 'S') {
      saveSnapshot();
    } else if (key === '?') {
      setShortcutsOpen(true);
    } else {
      return;
    }
    event.preventDefault();
  };
  // The listener is installed once and always calls the latest handler.
  const viewerKeyRef = useRef(handleViewerKey);
  useEffect(() => {
    viewerKeyRef.current = handleViewerKey;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => viewerKeyRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (!app.volume) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
        <div className="rounded border border-slate-800 bg-slate-950/90 px-4 py-3 text-sm text-slate-400">
          {t('viewerPage.loading')}
        </div>
      </main>
    );
  }

  const viewLabels = {
    maximize: t('dental.views.maximize'),
    restore: t('dental.views.restore'),
    previous: t('dental.views.previousSlice'),
    next: t('dental.views.nextSlice'),
    slice: t('dental.views.slice'),
  };

  const renderChartPanel = (touch: boolean) => (
    <ToothChartPanel
      touch={touch}
      findings={studyState.toothFindings}
      selectedFdi={selectedTooth}
      dentition={dentition}
      caseNotes={studyState.caseNotes}
      onDentitionChange={setDentition}
      onSelectTooth={selectChartTooth}
      onToggleCondition={toggleCondition}
      onNoteChange={setToothNote}
      onPinToCursor={pinToothToCursor}
      onGoToTooth={goToTooth}
      onClearTooth={clearTooth}
      onCaseNotesChange={(caseNotes) =>
        setStudyState((current) => ({ ...current, caseNotes }))
      }
      onExportCsv={exportChartCsv}
    />
  );

  const renderMeasuresPanel = (touch: boolean) => (
    <MeasurementsPanel
      touch={touch}
      measurements={studyState.measurements}
      activeMeasurementId={studyState.activeMeasurementId}
      onGoTo={goToMeasurement}
      onToggleVisible={toggleMeasurementVisible}
      onRename={renameMeasurement}
      onDelete={deleteMeasurement}
      onDeleteAll={deleteAllMeasurements}
      onExportCsv={exportMeasurementsCsv}
    />
  );

  const sidebar = (
    <ViewerSidebar
      volumeMeta={app.volume?.meta ?? null}
      studyState={studyState}
      sourceLabel={app.sourceLabel}
      dimensions={app.dimensions}
      spacing={app.spacing}
      maskStatus={maskStatus}
      surfaceStatus={surfaceStatus}
      tissueOverlayMode={tissueOverlayMode}
      visibleTissuePresets={visibleTissuePresets}
      windowBounds={app.windowBounds}
      levelBounds={app.levelBounds}
      windowLevelDraft={app.windowLevelDraft}
      progress={app.progress}
      issue={app.issue}
      cursor={app.cursor}
      downsampled3D={app.downsampled3D}
      selectedSeriesId={app.selectedSeriesId}
      seriesChoices={app.seriesChoices}
      onWindowChange={app.handleWindowChange}
      onWindowCommit={app.handleWindowCommit}
      onCancelMaskOperation={cancelMaskOperation}
      onCancelSurfaceGeneration={cancelSurfaceGeneration}
      onCreateThresholdMask={createThresholdMask}
      onCreateTissueMask={createTissueMask}
      onCreateSurfaceFromActiveMask={createSurfaceFromActiveMask}
      onDeleteMeasurement={deleteMeasurement}
      onDownloadSurface={downloadSurface}
      onDownloadSurfacePly={downloadSurfacePly}
      onExportActiveAnatomy={() => void exportActiveAnatomy()}
      onExportProject={() => void exportProject()}
      onFillMaskHoles={fillActiveMaskHoles}
      onImportProject={(file) => void importProject(file)}
      onSaveLocalProject={() => void saveLocalProject()}
      onRestoreLocalProject={() => void restoreLocalProject()}
      onKeepLargestMaskComponent={keepLargestActiveMaskComponent}
      onSelectMask={selectMask}
      onSplitMaskComponents={splitActiveMaskComponents}
      onUpdateMaskAppearance={updateMaskAppearance}
      onUpdateMaskWorkflow={updateMaskWorkflow}
      onUpdateStudyViewState={updateStudyViewState}
      onUpdateSegment={updateSegment}
      onAddSegment={addSegment}
      onDeleteSegment={deleteSegment}
      onSelectSegment={selectSegment}
      onKeepLargestSegmentIsland={keepLargestSegmentIsland}
      onRemoveSmallSegmentIslands={removeSmallSegmentIslands}
      onAddWatershedSeedAtCursor={addWatershedSeedAtCursor}
      onApplyWatershedSeeds={applyWatershedSeeds}
      onClearWatershedSeeds={clearWatershedSeeds}
      onLevelChange={app.handleLevelChange}
      onLevelCommit={app.handleLevelCommit}
      onRedoMaskEdit={redoMaskEdit}
      onRegionGrowFromCursor={regionGrowFromCursor}
      onToggleSurfaceVisibility={toggleSurfaceVisibility}
      onToggleTissuePreset={toggleTissuePreset}
      onTissueOverlayModeChange={setTissueOverlayMode}
      onToggleMaskVisibility={toggleMaskVisibility}
      onUndoMaskEdit={undoMaskEdit}
      onSeriesChange={(seriesId) => void app.selectSeries(seriesId)}
      onOpenDirectory={() => void app.openDirectory()}
      onOpenTeeth={openTeeth}
      onRunAnatomy={() => void runFullAnatomy()}
      onCancelAnatomy={cancelFullAnatomy}
      anatomyRunning={anatomyRunning}
      anatomyProgress={anatomyProgress}
      anatomyHistoryCount={currentAnatomyHistory.length}
      onRestoreLatestAnatomy={() => {
        const entry = currentAnatomyHistory[0];
        if (entry) restoreAnatomyHistoryEntry(entry);
      }}
      onRunFaceSurface={runFaceSurface}
      faceRunning={faceRunning}
      faceProgress={faceProgress}
      onOpenPanoramic={openPanoramic}
      onBackToImport={app.resetViewer}
      studyExtra={
        <PackageLevelSwitch
          meta={app.volume.meta}
          busy={app.busy}
          onChange={(level) => void app.openPackageLevel(level)}
        />
      }
      chartPanel={compactLayout ? undefined : renderChartPanel(false)}
      measuresPanel={compactLayout ? undefined : renderMeasuresPanel(false)}
    />
  );

  const frame3D = (
    <ViewportFrame
      title={
        <span className="inline-flex items-center gap-1.5">
          <Box className="h-4 w-4 text-slate-400" aria-hidden="true" />
          3D
        </span>
      }
      subtitle={t('viewerPage.mainNavigationVolume')}
      status={
        app.prepared3D
          ? app.prepared3D.downsampled
            ? t('viewerPage.downsampledStatus')
            : t('viewerPage.nativeStatus')
          : t('viewerPage.preparingStatus')
      }
      actions={
        !compactLayout && dentalLayout !== '3d' ? (
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-white/10 bg-slate-950/70 text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label={maximizedPane === 'extra' ? viewLabels.restore : viewLabels.maximize}
            title={maximizedPane === 'extra' ? viewLabels.restore : viewLabels.maximize}
            onClick={() => toggleMaximize('extra')}
          >
            {maximizedPane === 'extra' ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        ) : undefined
      }
    >
      <VolumeViewport3D
        ref={viewport3DRef}
        volume={isolated3D}
        onDownsampledChange={app.setDownsampled3D}
        labels={volume3DLabels}
        surfaces={surfacePreviews.map((surface) => {
          const owner = studyState.surfaces.find(
            (s) => s.id === surface.id,
          )?.toothInstanceId;
          return {
            ...surface,
            color:
              owner === studyState.selectedInstanceId
                ? '#facc15'
                : surface.color,
            visible:
              surface.visible &&
              (studyState.toothVisibility === 'selected'
                ? owner === studyState.selectedInstanceId
                : studyState.toothVisibility === 'hide-teeth'
                  ? !owner
                  : true),
          };
        })}
        cropBounds={studyState.cropBounds}
      />
    </ViewportFrame>
  );

  const renderAxisGrid = (compact: boolean) => (
    <AxisViewportGrid
      className="h-full"
      compact={compact}
      showAxisSelector={false}
      layout={dentalLayout === 'focus' ? 'focus' : 'quad'}
      extraPane={dentalLayout === 'quad' ? frame3D : undefined}
      maximizedPane={compact ? null : maximizedPane}
      onToggleMaximize={toggleMaximize}
      hasVolume={Boolean(app.volume)}
      cursor={app.cursor}
      dimensions={app.dimensions}
      spacing={app.spacing}
      slices={app.slices}
      mprZoom={app.mprZoom}
      overlays={maskOverlays}
      cropRects={cropRects}
      annotations={annotationOverlays}
      brushPreviews={brushPreviews}
      selectedAxis={compact ? app.selectedAxis : VolumeAxis.Axial}
      theme={appViewerTheme}
      labels={axisLabels}
      invert={invertSlices}
      measureMode={measureMode}
      measurementShapes={measurementShapes}
      onSliceStep={stepSliceOnAxis}
      onSliceIndexChange={setSliceOnAxis}
      maximizeLabels={viewLabels}
      onEditAxis={maskSliceEditEnabled ? editMaskOnSlice : undefined}
      onProbeAxis={updateProbeFromAxis}
      onCropAxis={updateCropFromAxis}
      onAnnotationSelect={selectAnnotation}
      onAnnotationMove={moveAnnotation}
      onMeasurementComplete={addSliceMeasurement}
      onZoomChange={app.setMprZoom}
      onSelectedAxisChange={app.setSelectedAxis}
      onWindowLevelDrag={
        studyState.activeTool === 'window-level'
          ? app.handleWindowLevelDrag
          : undefined
      }
      onSelectAxis={selectAxisFromPane}
    />
  );

  const caseSummary = selectedInstance
    ? `${selectedInstance.fdi ? t('dental.review.fdi', { fdi: selectedInstance.fdi }) : t('dental.viewer.unassignedTooth')} · ${t(`dental.reviewState.${selectedInstance.review}`)}`
    : t('dental.viewer.instances', {
        count: studyState.toothInstances?.length ?? 0,
      });

  const manualToothBanner = manualToothTarget ? (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-800 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
      <span className="font-medium">
        {t('dental.viewer.manualTarget', { fdi: manualToothTarget.fdi })}
      </span>
      <span className="text-amber-200/80">{manualToothTarget.fdiName}</span>
      <button
        type="button"
        onClick={exportManualToothTarget}
        className="ml-auto rounded border border-sky-300/50 bg-sky-500/10 px-2 py-1 text-sky-100 hover:bg-sky-500/20"
      >
        {t('dental.viewer.exportTooth')}
      </button>
      <button
        type="button"
        onClick={openTeeth}
        className="rounded border border-amber-300/40 px-2 py-1 text-amber-100 hover:bg-amber-300/10"
      >
        {t('dental.viewer.teeth')}
      </button>
      <button
        type="button"
        onClick={clearManualToothTarget}
        className="rounded border border-slate-600 px-2 py-1 text-slate-200 hover:bg-slate-800"
      >
        {t('dental.viewer.clear')}
      </button>
    </div>
  ) : null;

  const activeToolDefinition = DENTAL_TOOLS.find(
    (item) => item.tool === studyState.activeTool,
  );
  const toolHint =
    measureMode !== 'off'
      ? t('dental.toolbar.measureHint')
      : studyState.activeTool === 'window-level'
        ? t('dental.toolbar.contrastHint')
        : t('dental.toolbar.navigateHint');

  if (!compactLayout) {
    return (
      <main className="relative flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-slate-100">
        <DentalToolbar
          scanLabel={scanLabel}
          formatLabel={
            app.volume.meta.packageLevel === 'half'
              ? `${app.volume.meta.formatLabel} · ${t('dental.package.levelBadgeHalf')}`
              : app.volume.meta.formatLabel
          }
          activeTool={studyState.activeTool}
          presets={windowPresets}
          activePresetId={activePresetId}
          invert={invertSlices}
          zoom={app.mprZoom}
          layout={dentalLayout}
          sidebarVisible={app.sidebarVisible}
          onToolChange={setTool}
          onPresetChange={applyPreset}
          onInvertChange={setInvertSlices}
          onZoomChange={setZoom}
          onLayoutChange={setDentalLayout}
          onSnapshot={saveSnapshot}
          onReport={openReport}
          onExportPackage={() => setPackageDialogOpen(true)}
          onOpenPanoramic={openPanoramic}
          onOpenTeeth={openTeeth}
          onShowShortcuts={() => setShortcutsOpen(true)}
          onSidebarVisibleChange={app.setSidebarVisible}
        />
        <div
          className={cn(
            'grid min-h-0 flex-1 gap-px bg-slate-800',
            app.sidebarVisible || reviewOpen
              ? 'grid-cols-[minmax(0,1fr)_minmax(300px,22vw)]'
              : 'grid-cols-1',
          )}
        >
          <section className="flex min-h-0 min-w-0 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-slate-800 px-2">
              <Button
                variant="quiet"
                size="sm"
                className="my-1 text-sky-200"
                pressed={reviewOpen}
                onClick={() => setReviewOpen((v) => !v)}
              >
                {reviewLabel}
              </Button>
              <Button
                variant="quiet"
                size="sm"
                className="my-1 shrink-0 text-sky-200"
                disabled={savingCase}
                onClick={() => void saveLocalProject()}
              >
                {saveCaseLabel}
              </Button>
              {caseStatus && (
                <span
                  role="status"
                  className="min-w-0 break-words text-xs text-slate-300"
                >
                  {caseStatus}
                </span>
              )}
              <span className="truncate text-xs text-slate-400">
                {caseSummary}
              </span>
            </div>
            {manualToothBanner}
            <div className="relative min-h-0 flex-1">
              {dentalLayout === '3d' ? frame3D : renderAxisGrid(false)}
            </div>
          </section>
          {app.sidebarVisible || reviewOpen ? (
            // Side panel: study tools, or tooth review docked as a tab.
            <div className="flex min-h-0 flex-col bg-slate-950">
              <div
                className="flex shrink-0 gap-1 border-b border-slate-800 px-2 py-1"
                aria-label={t('dental.viewer.sidePanel')}
                role="group"
              >
                <Button
                  variant="quiet"
                  size="xs"
                  pressed={!reviewOpen}
                  onClick={() => {
                    setReviewOpen(false);
                    app.setSidebarVisible(true);
                  }}
                >
                  {t('dental.viewer.studyTools')}
                </Button>
                <Button
                  variant="quiet"
                  size="xs"
                  pressed={reviewOpen}
                  onClick={() => setReviewOpen(true)}
                >
                  {t('dental.review.region')}
                </Button>
              </div>
              {/* A one-cell grid so the sidebar fills the height, as before. */}
              <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
                {reviewOpen ? dockedReviewPanel : sidebar}
              </div>
            </div>
          ) : null}
        </div>
        <ViewerStatusBar
          cursor={app.cursor}
          dimensions={app.dimensions}
          spacing={app.spacing}
          windowLevel={app.windowLevelDraft}
          zoom={app.mprZoom}
          probe={sliceProbe}
          toolHint={toolHint}
        />
        {focusModal}
        {shortcutsOpen ? (
          <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />
        ) : null}
        {packageDialogOpen ? (
          <ExportPackageDialog
            scanId={scanLabel}
            dimensions={app.volume.meta.dimensions}
            onExport={exportScanPackage}
            onClose={() => setPackageDialogOpen(false)}
          />
        ) : null}
      </main>
    );
  }

  const closeSheetAndUse = (tool: StudyTool) => {
    setTool(tool);
    setMobileSheet(null);
    if (mobile3D) setMobile3D(false);
  };

  return (
    <main className="relative flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-slate-100">
      <MobileTopBar
        scanLabel={
          app.volume.meta.packageLevel === 'half'
            ? `${scanLabel} · ${t('dental.package.levelBadgeHalf')}`
            : scanLabel
        }
        view={mobileView}
        onViewChange={(view) => {
          if (view === '3d') {
            setMobile3D(true);
            return;
          }
          setMobile3D(false);
          app.setSelectedAxis(view);
        }}
      />
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-800 px-2">
        <Button
          variant="quiet"
          size="sm"
          className="my-1 text-sky-200"
          pressed={reviewOpen}
          onClick={() => setReviewOpen((v) => !v)}
        >
          {reviewLabel}
        </Button>
        <Button
          variant="quiet"
          size="sm"
          className="my-1 shrink-0 text-sky-200"
          disabled={savingCase}
          onClick={() => void saveLocalProject()}
        >
          {saveCaseLabel}
        </Button>
        {caseStatus && (
          <span
            role="status"
            className="min-w-0 break-words text-xs text-slate-300"
          >
            {caseStatus}
          </span>
        )}
        <span className="truncate text-xs text-slate-400">
          {caseSummary}
        </span>
      </div>
      {manualToothBanner}
      <div className="relative min-h-0 flex-1 bg-black">
        {mobile3D ? frame3D : renderAxisGrid(true)}

        {!mobile3D && activeToolDefinition && studyState.activeTool !== 'crosshair' ? (
          <div className="pointer-events-none absolute inset-x-0 top-12 z-30 flex justify-center px-3">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-sky-500/60 bg-slate-950/90 py-1 pl-3 pr-1 text-xs text-sky-100 shadow-lg">
              <activeToolDefinition.icon className="h-4 w-4" aria-hidden="true" />
              <span>
                {t(`dental.toolbar.${activeToolDefinition.labelKey}`)} ·{' '}
                {toolHint}
              </span>
              <button
                type="button"
                onClick={() => setTool('crosshair')}
                className="h-8 rounded-full bg-sky-500 px-3 font-semibold text-slate-950"
              >
                OK
              </button>
            </div>
          </div>
        ) : null}
      </div>
      {!pair && (
        <MobileDock
          activeSheet={mobileSheet}
          navigateActive={studyState.activeTool === 'crosshair'}
          measureActive={measureMode !== 'off'}
          contrastActive={studyState.activeTool === 'window-level'}
          chartCount={studyState.toothFindings.length}
          onNavigate={() => {
            setTool('crosshair');
            setMobileSheet(null);
          }}
          onSheetChange={setMobileSheet}
        />
      )}

      {mobileSheet ? (
        // Tap-away scrim over the image; the sheet itself covers the dock.
        <button
          type="button"
          aria-label={t('dental.shortcuts.close')}
          className={cn(
            'absolute inset-0 z-40',
            // Keep the image undimmed while judging contrast.
            mobileSheet === 'contrast' ? 'bg-transparent' : 'bg-slate-950/30',
          )}
          onClick={() => setMobileSheet(null)}
        />
      ) : null}
      {mobileSheet === 'measure' ? (
        <BottomSheet
          title={t('dental.measures.title')}
          onClose={() => setMobileSheet(null)}
          tall
        >
          <div className="mb-3 grid grid-cols-2 gap-2">
            {MEASURE_TOOLS.map((item) => (
              <MobileActionButton
                key={item.tool}
                icon={<item.icon className="h-5 w-5" aria-hidden="true" />}
                label={t(`dental.toolbar.${item.labelKey}`)}
                active={studyState.activeTool === item.tool}
                onClick={() => closeSheetAndUse(item.tool)}
              />
            ))}
          </div>
          {renderMeasuresPanel(true)}
        </BottomSheet>
      ) : null}

      {mobileSheet === 'contrast' ? (
        <BottomSheet
          title={t('dental.presets.title')}
          onClose={() => setMobileSheet(null)}
        >
          <div className="grid grid-cols-3 gap-2">
            {windowPresets.map((preset) => (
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
              active={invertSlices}
              onClick={() => setInvertSlices((current) => !current)}
            />
            <MobileActionButton
              icon={<SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.contrast')}
              active={studyState.activeTool === 'window-level'}
              onClick={() => closeSheetAndUse('window-level')}
            />
          </div>
          <div className="mt-3 space-y-2">
            <RangeField
              label={t('viewerSidebar.window')}
              min={app.windowBounds.min}
              max={app.windowBounds.max}
              value={app.windowLevelDraft.window}
              onChange={app.handleWindowChange}
              onCommit={app.handleWindowCommit}
            />
            <RangeField
              label={t('viewerSidebar.level')}
              min={app.levelBounds.min}
              max={app.levelBounds.max}
              value={app.windowLevelDraft.level}
              onChange={app.handleLevelChange}
              onCommit={app.handleLevelCommit}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            {t('dental.presets.adaptiveHint')}
          </p>
        </BottomSheet>
      ) : null}

      {mobileSheet === 'chart' ? (
        <BottomSheet
          title={t('dental.chart.title')}
          onClose={() => setMobileSheet(null)}
          tall
        >
          {renderChartPanel(true)}
        </BottomSheet>
      ) : null}

      {mobileSheet === 'more' ? (
        <BottomSheet
          title={t('dental.toolbar.more')}
          onClose={() => setMobileSheet(null)}
          tall
        >
          <div className="grid grid-cols-1 gap-2">
            <MobileActionButton
              icon={<FileText className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.report')}
              onClick={openReport}
            />
            <MobileActionButton
              icon={<Camera className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.snapshot')}
              onClick={saveSnapshot}
            />
            {(app.volume.meta.packageLevels?.length ?? 0) > 1 ? (
              <MobileActionButton
                icon={<Layers className="h-5 w-5" aria-hidden="true" />}
                label={
                  app.volume.meta.packageLevel === 'half'
                    ? t('dental.package.openFull')
                    : t('dental.package.openHalf')
                }
                onClick={() => {
                  setMobileSheet(null);
                  void app.openPackageLevel(
                    app.volume?.meta.packageLevel === 'half' ? 'full' : 'half',
                  );
                }}
              />
            ) : null}
            <MobileActionButton
              icon={<FileArchive className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.exportPackage')}
              onClick={() => {
                setMobileSheet(null);
                setPackageDialogOpen(true);
              }}
            />
            <MobileActionButton
              icon={<ScanLine className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.panoramic')}
              onClick={openPanoramic}
            />
            <MobileActionButton
              icon={<Layers3 className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.teeth')}
              onClick={openTeeth}
            />
            <MobileActionButton
              icon={<SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.studyPanel')}
              onClick={() => {
                setMobileSheet(null);
                setMobileStudyPanel(true);
              }}
            />
            <MobileActionButton
              icon={<FolderInput className="h-5 w-5" aria-hidden="true" />}
              label={t('viewerSidebar.openFolder')}
              onClick={() => void app.openDirectory()}
            />
            <MobileActionButton
              icon={<ArrowLeft className="h-5 w-5" aria-hidden="true" />}
              label={t('dental.toolbar.backToImport')}
              onClick={app.resetViewer}
            />
          </div>
          <p className="mt-3 text-[11px] text-slate-500">{t('common.referenceOnly')}</p>
        </BottomSheet>
      ) : null}

      {mobileStudyPanel ? (
        <div className="absolute inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label={t('viewerPage.closeStudyPanel')}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileStudyPanel(false)}
          />
          <div className="relative flex h-full w-[min(24rem,92vw)] flex-col border-l border-slate-800 bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/95 px-3 py-2">
              <div className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
                {t('viewerPage.studyPanel')}
              </div>
              <Button
                variant="overlay"
                size="sm"
                onClick={() => setMobileStudyPanel(false)}
              >
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.hide')}
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-800 p-px">
              {sidebar}
            </div>
          </div>
        </div>
      ) : null}
      {reviewPanel}
        {focusModal}
      {packageDialogOpen ? (
        <ExportPackageDialog
          touch
          scanId={scanLabel}
          dimensions={app.volume.meta.dimensions}
          onExport={exportScanPackage}
          onClose={() => setPackageDialogOpen(false)}
        />
      ) : null}
    </main>
  );
}
