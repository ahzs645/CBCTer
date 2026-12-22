import type { CaseWorkspace } from '../lib/case/types';
import type { Dispatch, SetStateAction } from 'react';
import { prepareVolumeFor3D } from '../lib/volume';
import { savedSource } from '../lib/project/scanLibrary';
import { isLightDevice } from '../lib/import/scanPackage';
import { ChunkedSession } from '../lib/import/chunked/session';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IDLE_PROGRESS } from '../constants';
import { loadVolumeFromFolder } from '../lib/import/load-volume';
import { loadRemoteImport } from '../lib/import/remote';
import { recordRecentCase } from '../lib/project/recentCases';
import type { ScanFolderPicker } from '../lib/import/source-picker';
import type { ImportParseOptions } from '../lib/import/types';
import type { DicomImportEngine } from '../domain/types';
import { loadSample as loadSampleVolume } from './sources/sampleBridge';
import { loadNifti } from './sources/niftiLoader';
import {
  CLOSE_MESSAGE,
  ERROR_MESSAGE,
  getEmbeddedHost,
  OPENED_MESSAGE,
  tellHost,
} from './sources/embeddedHost';
import {
  isEmbedded,
  listenForHandoff,
} from './sources/embeddedHandoff';
import { ImportStage, ScanFolderSourceKind } from '../types';
import type {
  ImportIssue,
  ImportProgress,
  LoadedVolume,
  PreparedVolumeFor3D,
  RangeBounds,
  ScanFolderSource,
  SliceWindowLevel,
  Vec3,
  ViewerSlices,
  VolumeAxis,
  VolumeCursor,
  VolumeSeriesChoice,
} from '../types';
import { useVolumeViewerState } from '../viewer';
import { isAbortError, isBusy, makeImportIssue } from './helpers';
import { readShareLink } from './shareLink';
import { shouldShowSidebarByDefault } from './viewer-layout';

export interface ViewerApp {
  caseWorkspace: CaseWorkspace | null;
  setCaseWorkspace: Dispatch<SetStateAction<CaseWorkspace | null>>;
  axisViewsVisible: boolean;
  busy: boolean;
  cursor: VolumeCursor | null;
  directorySupported: boolean;
  dimensions: Vec3;
  downsampled3D: boolean;
  issue: ImportIssue | null;
  levelBounds: RangeBounds;
  mprZoom: number;
  prepared3D: PreparedVolumeFor3D | null;
  progress: ImportProgress;
  selectedAxis: VolumeAxis;
  sidebarVisible: boolean;
  slices: ViewerSlices;
  sourceLabel: string;
  spacing: Vec3;
  selectedSeriesId: string;
  seriesChoices: VolumeSeriesChoice[];
  volume: LoadedVolume | null;
  windowBounds: RangeBounds;
  windowLevelDraft: SliceWindowLevel;
  dicomImportEngine: DicomImportEngine;
  handleLevelChange: (value: number) => void;
  handleLevelCommit: (value: number) => void;
  handleWindowChange: (value: number) => void;
  handleWindowCommit: (value: number) => void;
  handleWindowLevelDrag: (
    delta: { x: number; y: number },
    phase: 'start' | 'move' | 'end',
  ) => void;
  openDirectory: () => Promise<void>;
  openRemote: (url: string) => Promise<void>;
  /** Remote package URL the current scan streams from, for share links. */
  sourceUrl: string | null;
  /** FDI tooth a share link asked to select once the scan opens. */
  sharedTooth: number | null;
  /** Case corrections a share link carried (`swap`, `merge`). */
  sharedEdits: Record<string, string> | null;
  openSample: () => Promise<void>;
  openNifti: (file: File) => Promise<void>;
  /** Stream a saved scan with the selected version of its results and edits. */
  openSavedVersion: (id: string) => Promise<void>;
  /** Open a single ZIP: a vendor export zipped up, or a `.cbct.zip` package. */
  openArchive: (file: File) => Promise<void>;
  /** Open another scan of a file that holds several. */
  openGroupScan: (index: number) => Promise<void>;
  /** Reopen the current scan package at another resolution level. */
  openPackageLevel: (level: 'full' | 'half') => Promise<void>;
  resetViewer: () => void;
  setAxisViewsVisible: (visible: boolean) => void;
  setDownsampled3D: (downsampled: boolean) => void;
  setMprZoom: (zoom: number) => void;
  setSelectedAxis: (axis: VolumeAxis) => void;
  setSidebarVisible: (visible: boolean) => void;
  setDicomImportEngine: (engine: DicomImportEngine) => void;
  selectSeries: (seriesId: string) => Promise<void>;
  updateCursor: (
    axis: VolumeAxis,
  ) => (point: { xRatio: number; yRatio: number }) => void;
  setCursor: (cursor: VolumeCursor | null) => void;
  stepSlice: (axis: VolumeAxis, delta: number) => void;
  setSliceIndex: (axis: VolumeAxis, index: number) => void;
  applyWindowLevel: (next: SliceWindowLevel) => void;
  /** Committed window/level the slices are rendered with. */
  windowLevel: SliceWindowLevel;
}

export interface ViewerAppDependencies {
  sourcePicker: ScanFolderPicker;
}

export function useViewerApp({
  sourcePicker,
}: ViewerAppDependencies): ViewerApp {
  const [caseWorkspace, setCaseWorkspace] = useState<CaseWorkspace | null>(
    null,
  );
  const activeSession = useRef<ChunkedSession | null>(null);
  const generation = useRef(0);
  const defaultSidebarVisible = () => shouldShowSidebarByDefault();
  const [progress, setProgress] = useState<ImportProgress>(IDLE_PROGRESS);
  const [issue, setIssue] = useState<ImportIssue | null>(null);
  const [currentSource, setCurrentSource] = useState<ScanFolderSource | null>(
    null,
  );
  const [sourceLabel, setSourceLabel] = useState('');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sharedTooth] = useState<number | null>(() =>
    typeof window === 'undefined'
      ? null
      : (readShareLink(window.location)?.tooth ?? null),
  );
  const [sharedEdits] = useState<Record<string, string> | null>(() =>
    typeof window === 'undefined'
      ? null
      : (readShareLink(window.location)?.edits ?? null),
  );
  const [volume, setVolume] = useState<LoadedVolume | null>(null);
  const [downsampled3D, setDownsampled3D] = useState(false);
  const [prepared3D, setPrepared3D] = useState<PreparedVolumeFor3D | null>(
    null,
  );
  const [axisViewsVisible, setAxisViewsVisible] = useState(true);
  const [sidebarVisible, setSidebarVisible] = useState(defaultSidebarVisible);
  const [dicomImportEngine, setDicomImportEngine] =
    useState<DicomImportEngine>('custom');

  // All volume-derived viewer state (cursor, window/level, zoom, slices, ...)
  // lives in the reusable headless hook and re-initializes when `volume`
  // changes, so the loading flow below only has to set the volume.
  const viewer = useVolumeViewerState(volume);

  const directorySupported = sourcePicker.supported;
  const busy = isBusy(progress);

  const resetViewer = useCallback(() => {
    generation.current++;
    activeSession.current?.dispose();
    activeSession.current = null;
    setIssue(null);
    setCurrentSource(null);
    setSourceLabel('');
    setSourceUrl(null);
    setVolume(null);
    setCaseWorkspace(null);
    setPrepared3D(null);
    setDownsampled3D(false);
    setAxisViewsVisible(true);
    setSidebarVisible(defaultSidebarVisible());
    setProgress(IDLE_PROGRESS);
  }, []);

  const loadSource = useCallback(
    async (
      source: ScanFolderSource,
      options?: ImportParseOptions,
      shareUrl?: string,
    ): Promise<boolean> => {
      resetViewer();
      setCurrentSource(source);
      setSourceLabel(source.label);
      const importGeneration = generation.current;

      try {
        const loaded = await loadVolumeFromFolder(source, setProgress, {
          ...options,
          dicomEngine: options?.dicomEngine ?? dicomImportEngine,
        });

        if (importGeneration !== generation.current) {
          loaded.volume.chunked?.dispose();
          return false;
        }
        activeSession.current = loaded.volume.chunked ?? null;
        setIssue(null);
        setVolume(loaded.volume);
        tellHost(OPENED_MESSAGE);
        setSourceUrl(shareUrl ?? null);
        setPrepared3D(loaded.prepared3D);
        setProgress({
          stage: ImportStage.Ready,
          detailKey: 'importStatus.progress.loadedScan',
          detailValues: {
            scanId: loaded.meta.scanId,
          },
          completed: loaded.meta.sliceCount,
          total: loaded.meta.sliceCount,
        });
        return true;
      } catch (error) {
        if (importGeneration !== generation.current || isAbortError(error))
          return false;

        const failure = makeImportIssue(error);
        setIssue(failure);
        tellHost(ERROR_MESSAGE, { message: failure.message });
        setProgress({
          stage: ImportStage.Error,
          detailKey: 'importStatus.progress.importFailed',
          completed: 0,
          total: 1,
        });
        return false;
      }
    },
    [dicomImportEngine, resetViewer],
  );

  // Embedded by a health-record app with `?handoff=postmessage`: take the
  // scan folder it sends and load it like a picked folder. A ref keeps one
  // listener (and one "ready" signal) for the life of the page.
  const loadSourceRef = useRef(loadSource);
  useEffect(() => {
    loadSourceRef.current = loadSource;
  }, [loadSource]);
  useEffect(() => {
    if (!isEmbedded()) return;
    return listenForHandoff((source) => {
      void loadSourceRef.current(source);
    });
  }, []);

  const dimensions = viewer.dimensions;
  const spacing = viewer.spacing;
  const seriesChoices = volume?.meta.seriesChoices ?? [];
  const selectedSeriesId =
    seriesChoices.find((choice) => choice.selected)?.id ?? '';

  const openDirectory = async () => {
    try {
      const source = await sourcePicker.pickSource();
      if (!source) return;
      if (await loadSource(source))
        recordRecentCase({ kind: 'file', name: source.label });
      return;
    } catch (error) {
      setIssue(makeImportIssue(error));
    }
  };

  const openSample = async () => {
    resetViewer();
    setSourceLabel('Bundled sample CBCT');
    setProgress({
      stage: ImportStage.Assembling,
      detailKey: 'importStatus.progress.scanningSelectedFolder',
      completed: 0,
      total: 1,
    });

    try {
      const samplePath =
        typeof window === 'undefined'
          ? undefined
          : new URLSearchParams(window.location.search).get('sample') ||
            undefined;
      const loaded = await loadSampleVolume(samplePath);
      recordRecentCase({ kind: 'sample', name: loaded.label, url: samplePath });

      setIssue(null);
      setVolume(loaded.volume);
      setSourceLabel(loaded.label);
      setPrepared3D(loaded.prepared3D);
      setProgress({
        stage: ImportStage.Ready,
        detailKey: 'importStatus.progress.loadedScan',
        detailValues: { scanId: loaded.volume.meta.scanId },
        completed: loaded.volume.meta.sliceCount,
        total: loaded.volume.meta.sliceCount,
      });
    } catch (error) {
      if (isAbortError(error)) return;

      setIssue(makeImportIssue(error));
      setProgress({
        stage: ImportStage.Error,
        detailKey: 'importStatus.progress.importFailed',
        completed: 0,
        total: 1,
      });
    }
  };

  const openSavedVersion = async (id: string) => {
    resetViewer();
    const request = generation.current;
    setProgress({
      stage: ImportStage.Assembling,
      detailKey: 'importStatus.progress.scanningSelectedFolder',
      completed: 0,
      total: 1,
    });
    try {
      const session = new ChunkedSession(await savedSource(id));
      const opened = await session.initialize((isLightDevice() ? 32 : 64) * 1024 * 1024);
      if (request !== generation.current) {
        session.dispose();
        return;
      }
      activeSession.current = session;
      setSourceLabel(opened.meta.scanId);
      setVolume(opened);
      setPrepared3D(prepareVolumeFor3D(opened));
      setProgress({
        stage: ImportStage.Ready,
        detailKey: 'importStatus.progress.loadedScan',
        detailValues: { scanId: opened.meta.scanId },
        completed: 1,
        total: 1,
      });
    } catch (error) {
      if (request !== generation.current) return;
      setIssue(makeImportIssue(error));
      setProgress({
        stage: ImportStage.Error,
        detailKey: 'importStatus.progress.importFailed',
        completed: 0,
        total: 1,
      });
    }
  };

  const openArchive = async (file: File) => {
    const opened = await loadSource({
      kind: ScanFolderSourceKind.FileList,
      label: file.name,
      entries: [{ name: file.name, relativePath: file.name, file }],
    });
    if (opened) recordRecentCase({ kind: 'file', name: file.name });
  };

  const openNifti = async (file: File) => {
    if (await loadNiftiFile(file))
      recordRecentCase({ kind: 'file', name: file.name });
  };

  const loadNiftiFile = async (file: File): Promise<boolean> => {
    resetViewer();
    setSourceLabel(file.name);
    setProgress({
      stage: ImportStage.Assembling,
      detailKey: 'importStatus.progress.scanningSelectedFolder',
      completed: 0,
      total: 1,
    });

    try {
      const loaded = await loadNifti(file);

      setIssue(null);
      setVolume(loaded.volume);
      setSourceLabel(loaded.label);
      setPrepared3D(loaded.prepared3D);
      setProgress({
        stage: ImportStage.Ready,
        detailKey: 'importStatus.progress.loadedScan',
        detailValues: { scanId: loaded.volume.meta.scanId },
        completed: loaded.volume.meta.sliceCount,
        total: loaded.volume.meta.sliceCount,
      });
      return true;
    } catch (error) {
      if (isAbortError(error)) return false;

      setIssue(makeImportIssue(error));
      setProgress({
        stage: ImportStage.Error,
        detailKey: 'importStatus.progress.importFailed',
        completed: 0,
        total: 1,
      });
      return false;
    }
  };

  const openRemote = async (url: string) => {
    resetViewer();
    const remoteGeneration = generation.current;
    setSourceLabel(url);
    setProgress({
      stage: ImportStage.Scanning,
      detailKey: 'importStatus.progress.scanningSelectedFolder',
      completed: 0,
      total: 1,
    });

    try {
      const remote = await loadRemoteImport(url);
      if (remoteGeneration !== generation.current) return;
      setSourceLabel(remote.label);
      const opened =
        remote.type === 'nifti'
          ? await loadNiftiFile(remote.file)
          : await loadSource(remote.source, undefined, url.trim());
      if (opened)
        recordRecentCase({ kind: 'url', name: remote.label, url: url.trim() });
    } catch (error) {
      if (remoteGeneration !== generation.current) return;
      setIssue(makeImportIssue(error));
      setProgress({
        stage: ImportStage.Error,
        detailKey: 'importStatus.progress.importFailed',
        completed: 0,
        total: 1,
      });
    }
  };

  const openPackageLevel = async (level: 'full' | 'half') => {
    if (busy) return;
    const session = activeSession.current;
    if (level === 'full' && session) {
      const full = await session.fullVolume();
      if (activeSession.current !== session) return;
      activeSession.current = null;
      session.dispose();
      setVolume({ ...full, scanGroup: volume?.scanGroup });
      setCaseWorkspace(full.caseWorkspace ?? null);
      setPrepared3D(prepareVolumeFor3D(full));
      return;
    }
    if (currentSource) await loadSource(currentSource, { packageLevel: level });
  };

  const openGroupScan = async (index: number) => {
    const group = volume?.scanGroup;
    const scan = group?.scans[index];
    if (!scan || busy || index === group.index) return;
    await loadSource(
      {
        kind: ScanFolderSourceKind.FileList,
        label: sourceLabel,
        entries: [scan],
      },
      undefined,
      sourceUrl ?? undefined,
    );
  };

  const selectSeries = async (seriesId: string) => {
    if (!currentSource || busy) return;

    await loadSource(currentSource, {
      preferredSeriesId: seriesId,
    });
  };

  // A share link (#url=… or ?url=…) opens its scan as soon as the app starts.
  const openRemoteRef = useRef(openRemote);
  useEffect(() => {
    openRemoteRef.current = openRemote;
  });
  const shareLinkOpened = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || shareLinkOpened.current) return;
    shareLinkOpened.current = true;
    const link = readShareLink(window.location);
    if (link) void openRemoteRef.current(link.url);
  }, []);

  return {
    caseWorkspace,
    setCaseWorkspace,
    axisViewsVisible,
    busy,
    cursor: viewer.cursor,
    directorySupported,
    dimensions,
    downsampled3D,
    dicomImportEngine,
    issue,
    levelBounds: viewer.levelBounds,
    mprZoom: viewer.mprZoom,
    prepared3D,
    progress,
    // Closing the scan inside another app means leaving the viewer.
    resetViewer: () => {
      if (getEmbeddedHost()?.canClose) tellHost(CLOSE_MESSAGE);
      else resetViewer();
    },
    selectedAxis: viewer.selectedAxis,
    selectedSeriesId,
    selectSeries,
    seriesChoices,
    setAxisViewsVisible,
    setDownsampled3D,
    setDicomImportEngine,
    setMprZoom: viewer.setMprZoom,
    setSelectedAxis: viewer.setSelectedAxis,
    setSidebarVisible,
    sidebarVisible,
    slices: viewer.slices,
    sourceLabel,
    spacing,
    volume,
    windowBounds: viewer.windowBounds,
    windowLevelDraft: viewer.windowLevelDraft,
    handleLevelChange: viewer.handleLevelChange,
    handleLevelCommit: viewer.handleLevelCommit,
    handleWindowChange: viewer.handleWindowChange,
    handleWindowCommit: viewer.handleWindowCommit,
    handleWindowLevelDrag: viewer.handleWindowLevelDrag,
    openDirectory,
    openRemote,
    sourceUrl,
    sharedTooth,
    sharedEdits,
    openSample,
    openNifti,
    openSavedVersion,
    openArchive,
    openGroupScan,
    openPackageLevel,
    updateCursor: viewer.updateCursor,
    setCursor: viewer.setCursor,
    stepSlice: viewer.stepSlice,
    setSliceIndex: viewer.setSliceIndex,
    applyWindowLevel: viewer.applyWindowLevel,
    windowLevel: viewer.windowLevel,
  };
}
