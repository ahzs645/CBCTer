import { useTranslation } from '../../i18n';
import type { StudyState } from '../../domain/types';
import type { ToothInstance } from '../../lib/case/types';
import type {
  ComparisonMode,
  compareCounts,
  OutlinePair,
} from '../../lib/case/compareOutlines';

export interface CompareControls {
  pair: OutlinePair | null;
  counts: ReturnType<typeof compareCounts> | null;
  compare: (a: ToothInstance, b: ToothInstance, mode: ComparisonMode) => void;
  jump: (z: number) => void;
  accept: (t: ToothInstance) => void;
  saving: boolean;
}

const control =
  'min-h-10 w-full min-w-0 rounded-md border border-slate-600 bg-slate-950 px-2 text-xs text-slate-100 focus-visible:ring-2 focus-visible:ring-cyan-400 [@media(pointer:coarse)]:min-h-11';
export function OutlineComparison({
  state,
  controls,
  onSelect,
}: {
  state: StudyState;
  controls: CompareControls;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { pair, counts, compare } = controls;
  const teeth =
    state.toothInstances?.filter(
      (x) =>
        x.review !== 'rejected' &&
        state.segmentGroups.some((g) => g.id === x.groupId),
    ) ?? [];
  const groups = state.segmentGroups.filter((g) =>
    teeth.some((x) => x.groupId === g.id),
  );
  if (groups.length < 2) return null;
  const a =
    pair?.a.tooth ??
    teeth.find((x) => x.id === state.selectedInstanceId) ??
    teeth[0];
  const others = teeth.filter((x) => x.groupId !== a.groupId);
  const spacing = state.images.find(
    (image) => image.id === state.activeImageId,
  )?.spacing;
  const distance = (x: ToothInstance) =>
    x.centroid.reduce(
      (s, v, i) => s + ((v - a.centroid[i]) * (spacing?.[i] ?? 1)) ** 2,
      0,
    );
  const ordered = others.sort(
    (x, y) =>
      Number(a.fdi != null && y.fdi === a.fdi) -
        Number(a.fdi != null && x.fdi === a.fdi) || distance(x) - distance(y),
  );
  const b = pair?.b.tooth ?? ordered[0];
  const describe = (x: ToothInstance) => {
    const idx = groups.findIndex((g) => g.id === x.groupId);
    const layer = state.analysisLayers?.find((l) => l.id === x.groupId);
    const model = state.analysisModels?.find((m) => m.id === layer?.modelId);
    const run = model?.name || groups[idx].name;
    const label = x.fdi
      ? 'FDI ' + x.fdi
      : t('compare.region', { value: x.value });
    return t('compare.option', {
      index: idx + 1,
      run,
      label,
      status: t('dental.reviewState.' + x.review),
    });
  };
  const select = (
    side: 'A' | 'B',
    value: ToothInstance,
    options: ToothInstance[],
  ) => (
    <label className="block min-w-0">
      <span className="float-right text-slate-300">
        {t('dental.reviewState.' + value.review)}
      </span>
      <span
        className={
          side === 'A'
            ? 'font-semibold text-cyan-300'
            : 'font-semibold text-orange-300'
        }
      >
        {t('compare.side', { side })}
      </span>
      <select
        className={control}
        aria-label={t('compare.side', { side })}
        title={describe(value)}
        value={value.id}
        onChange={(e) => {
          const next = options.find((x) => x.id === e.target.value);
          if (!next) return;
          if (side === 'B') compare(a, next, 'both');
          else if (pair && next.groupId !== b.groupId) compare(next, b, 'both');
          else onSelect(next.id);
        }}
      >
        {options.map((x) => (
          <option key={x.id} value={x.id}>
            {describe(x)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section
      className="space-y-2 rounded-lg border border-sky-800 bg-sky-950/30 p-2.5 text-xs"
      aria-label={t('compare.title')}
    >
      <div className="flex items-center justify-between gap-1">
        <h3 className="text-sm font-semibold">{t('compare.title')}</h3>
        {pair && (
          <button
            className="min-h-8 px-1 text-sky-200 underline [@media(pointer:coarse)]:min-h-11"
            onClick={() => onSelect(a.id)}
          >
            {t('compare.exit')}
          </button>
        )}
      </div>
      {select('A', a, teeth)}
      {select('B', b, ordered)}
      {!pair ? (
        <>
          <p className="text-slate-300">{t('compare.check')}</p>
          <button
            className={control + ' border-sky-600 bg-sky-900'}
            onClick={() => compare(a, b, 'both')}
          >
            {t('compare.start')}
          </button>
        </>
      ) : (
        <>
          <div
            className="grid grid-cols-2 gap-1"
            role="group"
            aria-label={t('compare.layers')}
          >
            {(['a', 'b', 'both', 'difference'] as const).map((mode) => (
              <button
                key={mode}
                className={
                  control +
                  ' aria-pressed:border-sky-400 aria-pressed:bg-sky-900'
                }
                aria-pressed={pair.mode === mode}
                onClick={() => compare(a, b, mode)}
              >
                {t('compare.' + mode)}
              </button>
            ))}
          </div>
          <p className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
            <span className="text-cyan-300">
              {t('compare.a')} {counts?.onlyA.toLocaleString()}
            </span>
            <span className="text-orange-300">
              {t('compare.b')} {counts?.onlyB.toLocaleString()}
            </span>
            <span className="text-purple-300">
              {t('compare.shared')} {counts?.both.toLocaleString()}
            </span>
          </p>
          {counts?.iou != null && (
            <p>{t('compare.iou', { value: (100 * counts.iou).toFixed(1) })}</p>
          )}
          {counts && counts.slice >= 0 && (
            <button
              className={control}
              onClick={() => controls.jump(counts.slice)}
            >
              {t('compare.jump')}
            </button>
          )}
          <p className="text-slate-300">{t('compare.saveHint')}</p>
          <div className="grid grid-cols-2 gap-1">
            {[a, b].map((x, i) => (
              <button
                key={x.id}
                disabled={controls.saving}
                className={
                  control +
                  ' border-emerald-700 bg-emerald-950 text-emerald-100 disabled:opacity-50'
                }
                onClick={() => controls.accept(x)}
              >
                {t('compare.keep', { side: i ? 'B' : 'A' })}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
