import { createEmptyStudyState } from '../../domain/studyState';
import type { ProjectExportInput } from './exportProject';

// A model-only download carries the run's editable groups and immutable
// predictions, without other runs, general notes, or the scan itself.
export function selectModelResult(
  input: ProjectExportInput,
  modelId: string,
): ProjectExportInput {
  const { state } = input;
  const model = state.analysisModels?.find((m) => m.id === modelId);
  const groups = new Set(
    state.analysisLayers
      ?.filter(
        (l) =>
          l.modelId === modelId && l.role !== 'prediction' && l.role !== 'mask',
      )
      .map((l) => l.id),
  );
  const segmentGroups = state.segmentGroups.filter((g) => groups.has(g.id));
  const labelmaps = input.labelmaps?.filter((l) => groups.has(l.id)) ?? [];
  if (
    !model ||
    !groups.size ||
    labelmaps.length !== groups.size ||
    segmentGroups.length !== groups.size
  )
    throw new Error('The selected model has no complete result to export.');
  const predictions = new Set<string>();
  for (const layer of state.analysisLayers ?? []) {
    if (layer.modelId !== modelId) continue;
    if (layer.role === 'prediction') predictions.add(layer.id);
    if (layer.predictionId) predictions.add(layer.predictionId);
  }
  const original =
    input.predictions?.filter((p) => predictions.has(p.id)) ?? [];
  if (original.length !== predictions.size)
    throw new Error('Missing original model prediction.');
  const teeth =
    state.toothInstances?.filter((t) => groups.has(t.groupId)) ?? [];
  const ids = new Set(teeth.map((t) => t.id));
  return {
    binding: input.binding,
    labelmaps,
    predictions: original,
    masks: [],
    surfaces: [],
    state: {
      ...createEmptyStudyState(state.study),
      images: state.images,
      activeImageId: state.activeImageId,
      segmentGroups,
      activeSegmentGroupId: segmentGroups[0].id,
      toothInstances: teeth,
      selectedInstanceId:
        teeth.find((t) => t.id === state.selectedInstanceId)?.id ??
        teeth[0]?.id,
      toothSelection: state.toothSelection?.filter((id) => ids.has(id)),
      analysisModels: [model],
      analysisLayers: state.analysisLayers?.filter(
        (l) => groups.has(l.id) || predictions.has(l.id),
      ),
      analysisRevisions: state.analysisRevisions
        ?.filter(
          (r) =>
            r.modelId === modelId ||
            (!r.modelId && r.instanceIds.some((id) => ids.has(id))),
        )
        .map((r) => ({
          ...r,
          instanceIds: r.instanceIds.filter((id) => ids.has(id)),
        })),
    },
  };
}
