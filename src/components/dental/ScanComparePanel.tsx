import { Layers, X } from 'lucide-react';
import { Hint } from './PanelSection';
import { useTranslation } from '../../i18n';
import type { ScanComparison } from '../../lib/dental/compareScans';
import { cn } from '../../utils/cn';
import { Button } from '../Button';
import { FOCUS_RING } from '../Button.constants';

/**
 * Before/after comparison ("have my teeth moved?"): how far each tooth of a
 * later scan moved against the rest of the jaw. Presentational only; the
 * page loads the later scan and runs the comparison.
 */
export function ScanComparePanel({
  comparison,
  busy,
  status,
  onOpenAfterScan,
  onGoToTooth,
  onClose,
  onShowBoth,
  mirrored,
  onFixSides,
  numbers = 0,
  onTakeNumbers,
}: {
  comparison: ScanComparison | null;
  busy: boolean;
  status: string;
  onOpenAfterScan: () => void;
  onGoToTooth?: (id: string) => void;
  onClose?: () => void;
  /** Open both scans in one picture; set once they are lined up. */
  onShowBoth?: () => void;
  /** Which scan is stored as a mirror image, if either is. */
  mirrored?: 'this' | 'other' | 'unknown' | null;
  onFixSides?: () => void;
  /** Teeth here without a number that have one in the other scan. */
  numbers?: number;
  onTakeNumbers?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 text-xs text-slate-300">
      <div className="flex items-center gap-1.5">
        <Button
          variant="secondary"
          className="min-h-8 flex-1 px-2.5 text-xs"
          disabled={busy}
          onClick={onOpenAfterScan}
        >
          {onShowBoth
            ? t('dental.compare.openAnother')
            : t('dental.compare.open')}
        </Button>
        {onClose ? (
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('dental.compare.close')}
            title={t('dental.compare.close')}
            onClick={onClose}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {status ? (
        <p role="status" aria-live="polite">
          {status}
        </p>
      ) : null}
      {onShowBoth ? (
        <Button
          variant="primary"
          className="min-h-8 w-full px-2.5 text-xs"
          onClick={onShowBoth}
        >
          <Layers className="h-4 w-4" aria-hidden="true" />
          {t('dental.linked.open')}
        </Button>
      ) : null}
      {mirrored ? (
        <div role="alert" className="space-y-1.5 rounded border border-amber-400/40 bg-amber-950/40 px-2 py-1.5 text-amber-100">
          <p>{t(`dental.linked.flipped.${mirrored}`)}</p>
          {mirrored === 'this' ? (
            <Button variant="secondary" size="xs" onClick={onFixSides}>
              {t('dental.linked.fixSides')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {numbers ? (
        <div className="space-y-1.5 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-1.5">
          <p>{t('dental.linked.numbersFound', { count: numbers })}</p>
          <Button variant="secondary" size="xs" onClick={onTakeNumbers}>
            {t('dental.linked.takeNumbers')}
          </Button>
        </div>
      ) : null}
      {comparison ? (
        <Results comparison={comparison} onGoToTooth={onGoToTooth} />
      ) : null}
      <Hint more={t('dental.compare.disclaimer')}>
        {t('dental.compare.disclaimerShort')}
      </Hint>
    </div>
  );
}

function Results({
  comparison,
  onGoToTooth,
}: {
  comparison: ScanComparison;
  onGoToTooth?: (id: string) => void;
}) {
  const { t: tr } = useTranslation();
  const { teeth, noiseFloorMm, angleFloorDeg } = comparison;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px]">
          <caption className="pb-0.5 text-left text-slate-400">
            {tr('dental.compare.caption')}
          </caption>
          <thead className="text-slate-400">
            <tr>
              <th scope="col" className="py-0.5 pr-1 text-left font-normal">
                {tr('dental.compare.tooth')}
              </th>
              <th scope="col" className="py-0.5 pr-1 text-right font-normal">
                {tr('dental.compare.moved')}
              </th>
              <th scope="col" className="py-0.5 pr-1 text-left font-normal">
                {tr('dental.compare.direction')}
              </th>
              <th
                scope="col"
                className="py-0.5 pr-1 text-right font-normal"
                title={tr('dental.compare.angleTitle')}
              >
                {tr('dental.compare.angle')}
              </th>
              <th
                scope="col"
                className="py-0.5 text-right font-normal"
                title={tr('dental.compare.shapeTitle')}
              >
                {tr('dental.compare.shape')}
              </th>
            </tr>
          </thead>
          <tbody>
            {teeth.map((t) => {
              const angle = t.rotationDeg > angleFloorDeg;
              const moved = t.translationMm > noiseFloorMm;
              return (
                <tr
                  key={t.beforeId}
                  className={cn(
                    'border-t border-slate-800',
                    !t.measurable && !t.shapeChanged && 'text-slate-500',
                  )}
                >
                  <td className="py-0.5 pr-1">
                    {onGoToTooth ? (
                      <button
                        type="button"
                        className={cn(
                          'rounded underline-offset-2 hover:underline',
                          FOCUS_RING,
                        )}
                        title={tr('dental.compare.goTo', { fdi: t.name })}
                        onClick={() => onGoToTooth(t.beforeId)}
                      >
                        {t.name}
                      </button>
                    ) : (
                      t.name
                    )}
                    {t.reference ? (
                      <span
                        className="ml-0.5 text-slate-500"
                        title={tr('dental.compare.reference')}
                      >
                        ·
                      </span>
                    ) : null}
                  </td>
                  <td
                    className={cn(
                      'py-0.5 pr-1 text-right font-mono',
                      moved && 'text-amber-200',
                    )}
                  >
                    {t.translationMm.toFixed(1)}
                  </td>
                  <td className="py-0.5 pr-1">{t.direction}</td>
                  <td
                    className={cn(
                      'py-0.5 pr-1 text-right font-mono',
                      angle && 'text-amber-200',
                    )}
                  >
                    {angle ? `${Math.round(t.rotationDeg)}°` : '–'}
                  </td>
                  <td
                    className={cn(
                      'py-0.5 text-right font-mono',
                      t.shapeChanged && 'text-amber-200',
                    )}
                  >
                    {t.shapeChanged ? t.shapeChangeMm.toFixed(1) : '–'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-slate-400">
        {tr('dental.compare.floor', {
          mm: noiseFloorMm.toFixed(1),
          deg: Math.round(angleFloorDeg),
        })}
      </p>
      <ul className="list-disc space-y-0.5 pl-4">
        {comparison.summary.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
}
