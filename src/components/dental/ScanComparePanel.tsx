import { Layers, X } from 'lucide-react';
import { Hint, PanelNotice } from './PanelSection';
import { useTranslation } from '../../i18n';
import type { DensityChange } from '../../lib/dental/densityChange';
import type { Vec3 } from '../../types';
import type {
  ScanComparison,
  ToothMotion,
} from '../../lib/dental/compareScans';
import { Button } from '../Button';
import { FOCUS_RING } from '../Button.constants';
import { cn } from '../../utils/cn';

export type ToothDensity = Pick<DensityChange, 'compared' | 'less' | 'more'> & {
  id: string;
};

/**
 * Before/after comparison with another scan of the same mouth: one line per
 * tooth that changed, one line for all the others. Presentational only; the
 * page loads the other scan and runs the comparison.
 */
export function ScanComparePanel({
  comparison,
  densities,
  scanName,
  busy,
  status,
  doubtful = false,
  nameOf,
  mirrored,
  numbers = 0,
  onFix,
  onOpen,
  others = [],
  onClose,
  onShowBoth,
  onGoToTooth,
  onShowPlace,
}: {
  comparison: ScanComparison | null;
  /** Every tooth's density against the other scan. */
  densities: ToothDensity[] | null;
  /** The other scan's name, once it is lined up. */
  scanName: string | null;
  busy: boolean;
  status: string;
  /** The scans could only be lined up roughly. */
  doubtful?: boolean;
  /** What a tooth of this scan is called, by id. */
  nameOf: (id: string) => string;
  /** Which scan is stored as a mirror image, if either is. */
  mirrored: 'this' | 'other' | 'unknown' | null;
  /** Teeth here without a number that have one in the other scan. */
  numbers?: number;
  /** Take over the numbers and put left and right the right way round. */
  onFix: () => void;
  onOpen: () => void;
  /** The other scans of the same file, compared with one tap. */
  others?: Array<{ id: string; name: string; onCompare: () => void }>;
  onClose: () => void;
  onShowBoth: () => void;
  onGoToTooth: (id: string) => void;
  onShowPlace: (id: string, voxel: Vec3) => void;
}) {
  const { t } = useTranslation();
  if (!scanName)
    return (
      <div className="space-y-2 text-xs text-slate-300">
        {others.map((other) => (
          <Button
            key={other.id}
            variant="primary"
            className="min-h-9 touch-target w-full px-2.5 text-xs"
            disabled={busy}
            onClick={other.onCompare}
          >
            <span className="truncate">
              {t('scanSet.compareWith', { name: other.name })}
            </span>
          </Button>
        ))}
        <Button
          variant="secondary"
          className="min-h-9 touch-target w-full px-2.5 text-xs"
          disabled={busy}
          onClick={onOpen}
        >
          {t('dental.compare.open')}
        </Button>
        {status ? (
          <p role="status" aria-live="polite">
            {status}
          </p>
        ) : null}
      </div>
    );
  const fixable = numbers > 0 || mirrored === 'this';
  return (
    <div className="space-y-2 text-xs text-slate-300">
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate" title={scanName}>
          {scanName}
        </span>
        {busy ? null : (
          <Button
            variant="quiet"
            size="icon"
            className="touch-target"
            aria-label={t('dental.compare.close')}
            title={t('dental.compare.close')}
            onClick={onClose}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
      <Button
        variant="primary"
        className="min-h-9 touch-target w-full px-2.5 text-xs"
        onClick={onShowBoth}
      >
        <Layers className="h-4 w-4" aria-hidden="true" />
        {t('dental.linked.open')}
      </Button>
      {doubtful ? (
        <Hint
          className="text-xs text-amber-100"
          more={t('dental.linked.doubtful')}
        >
          {t('dental.linked.doubtfulShort')}
        </Hint>
      ) : null}
      {status ? (
        <p role="status" aria-live="polite">
          {status}
        </p>
      ) : null}
      {fixable || mirrored ? (
        <PanelNotice
          alert={Boolean(mirrored)}
          more={mirrored ? t(`dental.linked.flipped.${mirrored}`) : undefined}
          action={
            fixable ? (
              <Button variant="secondary" size="xs" onClick={onFix}>
                {t('dental.linked.fix')}
              </Button>
            ) : null
          }
        >
          {mirrored === 'this' && numbers
            ? t('dental.linked.fixBoth', { count: numbers })
            : mirrored === 'this'
              ? t('dental.linked.fixSides')
              : numbers
                ? t('dental.linked.fixNumbers', { count: numbers })
                : t(
                    `dental.linked.flippedShort.${mirrored as 'other' | 'unknown'}`,
                  )}
        </PanelNotice>
      ) : null}
      {comparison || densities ? (
        <Changes
          comparison={comparison}
          densities={densities ?? []}
          nameOf={nameOf}
          onGoToTooth={onGoToTooth}
          onShowPlace={onShowPlace}
        />
      ) : null}
    </div>
  );
}

function Changes({
  comparison,
  densities,
  nameOf,
  onGoToTooth,
  onShowPlace,
}: {
  comparison: ScanComparison | null;
  densities: ToothDensity[];
  nameOf: (id: string) => string;
  onGoToTooth: (id: string) => void;
  onShowPlace: (id: string, voxel: Vec3) => void;
}) {
  const { t } = useTranslation();
  const motion = new Map(comparison?.teeth.map((m) => [m.beforeId, m]) ?? []);
  const density = new Map(densities.map((d) => [d.id, d]));
  const ids = [...new Set([...density.keys(), ...motion.keys()])];

  const moved = (m: ToothMotion): string[] => {
    const { noiseFloorMm, angleFloorDeg } = comparison!;
    const out: string[] = [];
    if (m.measurable && m.translationMm > noiseFloorMm)
      out.push(
        [
          t('dental.compare.movedBy', { mm: m.translationMm.toFixed(1) }),
          m.towards
            .map((where) => t(`dental.compare.towards.${where}`))
            .join(t('dental.compare.and')),
        ]
          .filter(Boolean)
          .join(' '),
      );
    if (m.rotationDeg > angleFloorDeg)
      out.push(
        t(`dental.compare.${m.rotationKind}By`, {
          deg: Math.round(m.rotationDeg),
        }),
      );
    if (m.shapeChanged)
      out.push(
        t('dental.compare.shapeBy', { mm: m.shapeChangeMm.toFixed(1) }),
      );
    return out;
  };
  // In lists the number alone will do; on its own it needs the word "tooth".
  const titleOf = (id: string) => {
    const name = nameOf(id);
    return /^\d+$/.test(name)
      ? t('dental.toothNames.unknown', { fdi: name })
      : name;
  };
  const rows = ids
    .map((id) => {
      const d = density.get(id);
      const m = motion.get(id);
      return {
        id,
        words: m ? moved(m) : [],
        areas: (['less', 'more'] as const).flatMap((side) =>
          d?.[side] ? [{ side, ...d[side] }] : [],
        ),
        compared: Boolean(d?.compared || m),
      };
    })
    // Density first: it is the change someone may need to act on.
    .sort((a, b) => b.areas.length - a.areas.length);
  const changed = rows.filter((r) => r.areas.length || r.words.length);
  const same = rows.filter((r) => !changed.includes(r) && r.compared);
  const unknown = rows.filter((r) => !changed.includes(r) && !r.compared);
  const single = (list: Array<{ fdi: number | null }>) =>
    list.flatMap((tooth) => (tooth.fdi ? [tooth.fdi] : [])).join(', ');
  const onlyHere = single(comparison?.onlyBefore ?? []);
  const onlyThere = single(comparison?.onlyAfter ?? []);
  return (
    <section
      className="space-y-1.5"
      aria-label={t('dental.compare.changes')}
      data-testid="scan-changes"
    >
      {changed.length ? (
        <ul className="space-y-1">
          {changed.map(({ id, words, areas }) => (
            <li
              key={id}
              className="rounded border border-amber-400/40 bg-amber-950/30 px-2 py-1.5 text-amber-100"
            >
              <button
                type="button"
                className={cn(
                  'touch-target rounded font-semibold underline-offset-2 hover:underline',
                  FOCUS_RING,
                )}
                title={t('dental.compare.goTo', { name: titleOf(id) })}
                onClick={() => onGoToTooth(id)}
              >
                {titleOf(id)}
              </button>
              {areas.map(({ side, volumeMm3, voxel }) => (
                <div key={side} className="flex items-center gap-2">
                  <span className="flex-1">
                    {t(`dental.density.${side}`, {
                      volume: Math.round(volumeMm3),
                    })}
                  </span>
                  <Button
                    variant="secondary"
                    size="xs"
                    className="touch-target"
                    aria-label={t('dental.density.showLabel', {
                      name: titleOf(id),
                    })}
                    onClick={() => onShowPlace(id, voxel)}
                  >
                    {t('dental.density.show')}
                  </Button>
                </div>
              ))}
              {words.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </li>
          ))}
        </ul>
      ) : null}
      {onlyHere ? (
        <p>{t('dental.compare.onlyHere', { names: onlyHere })}</p>
      ) : null}
      {onlyThere ? (
        <p>{t('dental.compare.onlyThere', { names: onlyThere })}</p>
      ) : null}
      {same.length || unknown.length ? (
        <Hint
          className="text-xs text-slate-300"
          more={
            <>
              {same.length ? (
                <p>
                  {t('dental.compare.sameNames', {
                    names: same.map((r) => nameOf(r.id)).join(', '),
                  })}
                </p>
              ) : null}
              {unknown.length ? (
                <p className="mt-1">
                  {t('dental.compare.unknownNames', {
                    names: unknown.map((r) => nameOf(r.id)).join(', '),
                  })}
                </p>
              ) : null}
              {comparison ? (
                <p className="mt-1">
                  {t('dental.compare.floor', {
                    mm: comparison.noiseFloorMm.toFixed(1),
                    deg: Math.round(comparison.angleFloorDeg),
                  })}
                </p>
              ) : null}
            </>
          }
        >
          {[
            same.length
              ? t('dental.compare.same', { count: same.length })
              : '',
            unknown.length
              ? t('dental.compare.unknown', { count: unknown.length })
              : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </Hint>
      ) : null}
      {changed.length ? (
        <p className="text-[11px] text-slate-400">
          {t('dental.compare.confirm')}
        </p>
      ) : null}
    </section>
  );
}
