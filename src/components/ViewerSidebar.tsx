import {
  Brain,
  FolderInput,
  Layers3,
  ScanFace,
  Square,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { formatSpacing } from '../app/helpers';
import type { StudyState, StudyTool } from '../domain/types';
import { useTranslation } from '../i18n';
import type { SurfaceGenerationQuality } from '../lib/surface';
import type { TissuePresetId } from '../lib/segmentation/tissuePresets';
import {
  ImportStage,
  type ImportIssue,
  type ImportProgress,
  type ParsedVolumeMeta,
  type RangeBounds,
  type SliceWindowLevel,
  type Vec3,
  type VolumeSeriesChoice,
} from '../types';
import { Button } from './Button';
import { ImportStatus } from './ImportStatus';
import { ImportStatusStage } from './ImportStatus.constants';
import { LanguageSelect } from './LanguageSelect';
import { PanelSection } from './dental/PanelSection';
import { RangeField } from './RangeField';
import { Select } from './Select';
import { StudyWorkflowPanel } from './StudyWorkflowPanel';
import { overlayScroll } from './overlayScroll';

interface ThresholdMaskPreset {
  id: string;
  label: string;
  range: [number, number];
  color: string;
}

interface ViewerSidebarProps {
  dimensions: Vec3;
  downsampled3D: boolean;
  issue: ImportIssue | null;
  levelBounds: RangeBounds;
  progress: ImportProgress;
  selectedSeriesId: string;
  seriesChoices: VolumeSeriesChoice[];
  sourceLabel: string;
  spacing: Vec3;
  maskStatus?: string;
  surfaceStatus?: string;
  tissueOverlayMode: 'off' | 'interpretation';
  visibleTissuePresets: Record<TissuePresetId, boolean>;
  volumeMeta: ParsedVolumeMeta | null;
  windowBounds: RangeBounds;
  windowLevelDraft: SliceWindowLevel;
  studyState: StudyState;
  onCancelMaskOperation: () => void;
  onCancelSurfaceGeneration: () => void;
  onCreateThresholdMask: (preset: ThresholdMaskPreset) => void;
  onCreateTissueMask: (presetId: TissuePresetId) => void;
  onCreateSurfaceFromActiveMask: (quality: SurfaceGenerationQuality) => void;
  onDeleteMeasurement: (measurementId: string) => void;
  onExportActiveAnatomy: () => void;
  onDownloadSurface: (surfaceId: string) => void;
  onDownloadSurfacePly: (surfaceId: string) => void;
  onExportProject: () => void;
  onFillMaskHoles: () => void;
  onImportProject: (file: File) => void;
  onRestoreLocalProject: () => void;
  onKeepLargestMaskComponent: () => void;
  onSelectMask: (maskId: string) => void;
  onSplitMaskComponents: () => void;
  onUpdateMaskAppearance: (
    maskId: string,
    patch: Partial<Pick<StudyState['masks'][number], 'color' | 'opacity'>>,
  ) => void;
  onUpdateMaskWorkflow: (
    patch: Partial<StudyState['maskWorkflow']> & { activeTool?: StudyTool },
  ) => void;
  onUpdateStudyViewState: (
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
  ) => void;
  onUpdateSegment: (
    groupId: string,
    segmentId: string,
    patch: Partial<
      Pick<
        StudyState['segmentGroups'][number]['segments'][number],
        'color' | 'opacity' | 'visible' | 'locked'
      >
    >,
  ) => void;
  onAddSegment: (groupId: string) => void;
  onDeleteSegment: (groupId: string, segmentId: string) => void;
  onSelectSegment: (groupId: string, segmentId: string) => void;
  onKeepLargestSegmentIsland: () => void;
  onRemoveSmallSegmentIslands: () => void;
  onAddWatershedSeedAtCursor: () => void;
  onApplyWatershedSeeds: () => void;
  onClearWatershedSeeds: () => void;
  onLevelChange: (value: number) => void;
  onLevelCommit: (value: number) => void;
  onOpenDirectory: () => void;
  onOpenTeeth: () => void;
  onRunAnatomy: () => void;
  onCancelAnatomy: () => void;
  anatomyRunning: boolean;
  anatomyProgress: { completed: number; total: number } | null;
  anatomyHistoryCount: number;
  onRestoreLatestAnatomy: () => void;
  onRunFaceSurface: () => void;
  faceRunning: boolean;
  faceProgress: { completed: number; total: number } | null;
  onSeriesChange: (seriesId: string) => void;
  onRedoMaskEdit: () => void;
  onRegionGrowFromCursor: (preset: ThresholdMaskPreset) => void;
  onToggleSurfaceVisibility: (surfaceId: string) => void;
  onToggleTissuePreset: (presetId: TissuePresetId) => void;
  onTissueOverlayModeChange: (mode: 'off' | 'interpretation') => void;
  onWindowChange: (value: number) => void;
  onWindowCommit: (value: number) => void;
  onToggleMaskVisibility: (maskId: string) => void;
  onUndoMaskEdit: () => void;
  chartPanel?: ReactNode;
  measuresPanel?: ReactNode;
  /** Extra controls in the study card (e.g. the package resolution switch). */
  studyExtra?: ReactNode;
  /** Above everything else, e.g. which scan of the file is open. */
  top?: ReactNode;
}

export function ViewerSidebar({
  dimensions,
  downsampled3D,
  issue,
  levelBounds,
  progress,
  selectedSeriesId,
  seriesChoices,
  sourceLabel,
  spacing,
  maskStatus,
  surfaceStatus,
  tissueOverlayMode,
  visibleTissuePresets,
  volumeMeta,
  windowBounds,
  windowLevelDraft,
  studyState,
  onCancelMaskOperation,
  onCancelSurfaceGeneration,
  onCreateThresholdMask,
  onCreateTissueMask,
  onCreateSurfaceFromActiveMask,
  onDeleteMeasurement,
  onExportActiveAnatomy,
  onDownloadSurface,
  onDownloadSurfacePly,
  onExportProject,
  onFillMaskHoles,
  onImportProject,
  onRestoreLocalProject,
  onKeepLargestMaskComponent,
  onSelectMask,
  onSplitMaskComponents,
  onUpdateMaskAppearance,
  onUpdateMaskWorkflow,
  onUpdateStudyViewState,
  onUpdateSegment,
  onAddSegment,
  onDeleteSegment,
  onSelectSegment,
  onKeepLargestSegmentIsland,
  onRemoveSmallSegmentIslands,
  onAddWatershedSeedAtCursor,
  onApplyWatershedSeeds,
  onClearWatershedSeeds,
  onLevelChange,
  onLevelCommit,
  onOpenDirectory,
  onOpenTeeth,
  onRunAnatomy,
  onCancelAnatomy,
  anatomyRunning,
  anatomyProgress,
  anatomyHistoryCount,
  onRestoreLatestAnatomy,
  onRunFaceSurface,
  faceRunning,
  faceProgress,
  onSeriesChange,
  onRedoMaskEdit,
  onRegionGrowFromCursor,
  onToggleSurfaceVisibility,
  onToggleTissuePreset,
  onTissueOverlayModeChange,
  onWindowChange,
  onWindowCommit,
  onToggleMaskVisibility,
  onUndoMaskEdit,
  chartPanel,
  measuresPanel,
  studyExtra,
  top,
}: ViewerSidebarProps) {
  const { t } = useTranslation();
  const running = [
    ...(anatomyRunning
      ? [
          {
            label: t('viewerSidebar.fullAnatomyRunning'),
            progress: anatomyProgress,
            onCancel: onCancelAnatomy,
          },
        ]
      : []),
    ...(faceRunning
      ? [
          {
            label: t('viewerSidebar.faceSurfaceRunning'),
            progress: faceProgress,
            onCancel: undefined,
          },
        ]
      : []),
  ];
  const selectedSeries = seriesChoices.find(
    (choice) => choice.id === selectedSeriesId,
  );
  const sparseCrossPlane =
    spacing[2] > Math.max(spacing[0], spacing[1], 0.001) * 3;

  return (
    <aside ref={overlayScroll} className="min-h-0 min-w-0 overflow-y-auto bg-slate-950">
      {top}
      {running.map((job) => (
        <div
          key={job.label}
          className="space-y-1.5 border-b border-slate-800 px-3 py-1.5 text-xs text-slate-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span role="status">{job.label}</span>
            {job.onCancel ? (
              <Button variant="ghost" size="xs" onClick={job.onCancel}>
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                {t('viewerSidebar.cancelFullAnatomy')}
              </Button>
            ) : null}
          </div>
          {job.progress ? (
            <div className="h-1 overflow-hidden rounded-full bg-slate-800">
              <span
                className="block h-full rounded-full bg-sky-400 transition-[width]"
                style={{
                  width: `${Math.round(
                    (job.progress.completed / Math.max(1, job.progress.total)) *
                      100,
                  )}%`,
                }}
              />
            </div>
          ) : null}
        </div>
      ))}
      {issue || progress.stage !== ImportStage.Ready ? (
        <ImportStatus
          progress={progress}
          issue={issue}
          stage={ImportStatusStage.Viewer}
        />
      ) : null}
      {seriesChoices.length > 1 ? (
        <label className="block border-b border-slate-800 px-3 py-1.5 text-xs text-slate-300">
          {t('viewerSidebar.series')}
          <Select
            block
            size="sm"
            className="mt-1"
            value={selectedSeriesId}
            onChange={onSeriesChange}
            options={seriesChoices.map((choice) => ({
              value: choice.id,
              label: choice.label,
            }))}
          />
          {selectedSeries ? (
            <span className="mt-1 block text-slate-500">
              {selectedSeries.detail}
            </span>
          ) : null}
          {sparseCrossPlane ? (
            <span className="mt-1 block text-amber-300/80">
              {t('viewerSidebar.thickSliceHint')}
            </span>
          ) : null}
        </label>
      ) : null}

      <StudyWorkflowPanel
        dimensions={dimensions}
        spacing={spacing}
        maskStatus={maskStatus}
        surfaceStatus={surfaceStatus}
        tissueOverlayMode={tissueOverlayMode}
        visibleTissuePresets={visibleTissuePresets}
        state={studyState}
        onCancelMaskOperation={onCancelMaskOperation}
        onCancelSurfaceGeneration={onCancelSurfaceGeneration}
        onCreateThresholdMask={onCreateThresholdMask}
        onCreateTissueMask={onCreateTissueMask}
        onCreateSurfaceFromActiveMask={onCreateSurfaceFromActiveMask}
        onDeleteMeasurement={onDeleteMeasurement}
        onExportActiveAnatomy={onExportActiveAnatomy}
        onDownloadSurface={onDownloadSurface}
        onDownloadSurfacePly={onDownloadSurfacePly}
        onExportProject={onExportProject}
        onFillMaskHoles={onFillMaskHoles}
        onImportProject={onImportProject}
        onRestoreLocalProject={onRestoreLocalProject}
        onKeepLargestMaskComponent={onKeepLargestMaskComponent}
        onSelectMask={onSelectMask}
        onSplitMaskComponents={onSplitMaskComponents}
        onUpdateMaskAppearance={onUpdateMaskAppearance}
        onUpdateMaskWorkflow={onUpdateMaskWorkflow}
        onUpdateStudyViewState={onUpdateStudyViewState}
        onUpdateSegment={onUpdateSegment}
        onAddSegment={onAddSegment}
        onDeleteSegment={onDeleteSegment}
        onSelectSegment={onSelectSegment}
        onKeepLargestSegmentIsland={onKeepLargestSegmentIsland}
        onRemoveSmallSegmentIslands={onRemoveSmallSegmentIslands}
        onAddWatershedSeedAtCursor={onAddWatershedSeedAtCursor}
        onApplyWatershedSeeds={onApplyWatershedSeeds}
        onClearWatershedSeeds={onClearWatershedSeeds}
        onRedoMaskEdit={onRedoMaskEdit}
        onRegionGrowFromCursor={onRegionGrowFromCursor}
        onToggleSurfaceVisibility={onToggleSurfaceVisibility}
        onToggleMaskVisibility={onToggleMaskVisibility}
        onToggleTissuePreset={onToggleTissuePreset}
        onTissueOverlayModeChange={onTissueOverlayModeChange}
        onUndoMaskEdit={onUndoMaskEdit}
        chartPanel={chartPanel}
        measuresPanel={measuresPanel}
      />

      <PanelSection
        id="editor-auto"
        collapsible
        defaultOpen={false}
        title={t('viewerSidebar.automatic')}
        info={t('viewerSidebar.automaticInfo')}
      >
        <div className="grid gap-1.5">
          <Button variant="ghost" size="sm" block onClick={onOpenTeeth}>
            <Layers3 className="h-4 w-4" aria-hidden="true" />
            {t('viewerSidebar.toothExtraction')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            block
            onClick={onRunAnatomy}
            disabled={anatomyRunning}
          >
            <Brain className="h-4 w-4" aria-hidden="true" />
            {t('viewerSidebar.fullAnatomy')}
          </Button>
          {anatomyHistoryCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              block
              onClick={onRestoreLatestAnatomy}
              disabled={anatomyRunning}
            >
              <Brain className="h-4 w-4" aria-hidden="true" />
              {t('viewerSidebar.restoreFullAnatomy', {
                count: anatomyHistoryCount,
              })}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            block
            onClick={onRunFaceSurface}
            disabled={faceRunning}
          >
            <ScanFace className="h-4 w-4" aria-hidden="true" />
            {t('viewerSidebar.faceSurface')}
          </Button>
        </div>
      </PanelSection>

      <PanelSection
        id="contrast"
        collapsible
        defaultOpen={false}
        title={t('dental.toolbar.contrast')}
        info={
          <>
            <p>{t('viewerSidebar.windowHint')}</p>
            <p className="mt-1">{t('viewerSidebar.levelHint')}</p>
          </>
        }
      >
        <RangeField
          label={t('viewerSidebar.window')}
          min={windowBounds.min}
          max={windowBounds.max}
          value={windowLevelDraft.window}
          onChange={onWindowChange}
          onCommit={onWindowCommit}
        />
        <RangeField
          label={t('viewerSidebar.level')}
          min={levelBounds.min}
          max={levelBounds.max}
          value={windowLevelDraft.level}
          onChange={onLevelChange}
          onCommit={onLevelCommit}
        />
      </PanelSection>

      <PanelSection
        id="editor-scan"
        collapsible
        defaultOpen={false}
        title={t('dental.teethPanel.scan')}
        summary={t('viewerSidebar.voxelsLabel', {
          dimensions: dimensions.join(' x '),
        })}
      >
        <div className="space-y-1 text-xs text-slate-300">
          <p>{volumeMeta?.formatLabel}</p>
          <p>
            {t('viewerSidebar.voxelsLabel', {
              dimensions: dimensions.join(' x '),
            })}{' '}
            · {t('viewerSidebar.spacingLabel', { spacing: formatSpacing(spacing) })}
          </p>
          <p className="truncate" title={sourceLabel}>
            {sourceLabel}
          </p>
          {downsampled3D ? <p>{t('viewerSidebar.volumeDownsampled')}</p> : null}
          {studyExtra}
        </div>
        <Button variant="ghost" size="sm" block onClick={onOpenDirectory}>
          <FolderInput className="h-4 w-4" aria-hidden="true" />
          {t('viewerSidebar.openFolder')}
        </Button>
        <LanguageSelect floating={false} />
      </PanelSection>
      <p className="px-3 py-1.5 text-[11px] leading-snug text-slate-400">
        {t('common.referenceOnly')}
      </p>
    </aside>
  );
}
