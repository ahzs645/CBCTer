import { Link2, PenTool, SquareSplitVertical, Undo2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { EditEntry } from '../../lib/case/caseEdits';
import { PERMANENT_CHART_ROWS } from '../../lib/dental/toothChart';
import { cn } from '../../utils/cn';
import { Button } from '../Button';
import { overlayScroll } from '../overlayScroll';
import { Select } from '../Select';
import { Toggle } from '../Toggle';
import { localToothName } from './toothNames';

/** What can be put right about a tooth or an empty position. */
export interface ToothEditing {
  /** Positions marked as missing, as shown (after any side swap). */
  missing: number[];
  /** Is this tooth shown joined from several outlines? */
  isJoined: (id: string) => boolean;
  /** Another outline that is probably part of the same tooth. */
  otherHalf: (id: string) => string | null;
  onNumber: (id: string, fdi: number) => void;
  /** Give several unnumbered teeth their numbers at once. */
  onNumberMany: (numbers: Record<string, number>) => void;
  onJoin: (id: string) => void;
  onSeparate: (id: string) => void;
  onMissing: (fdi: number, missing: boolean) => void;
  /** Start outlining a tooth the model missed. */
  onOutline: (fdi: number) => void;
  /** Set when left and right numbers look swapped: puts them right. */
  onSwapSides?: () => void;
  log: EditEntry[];
  canUndo: boolean;
  onUndo: () => void;
}

const ALL_NUMBERS = [...PERMANENT_CHART_ROWS.upper, ...PERMANENT_CHART_ROWS.lower];

/** Number of a tooth, and joining or separating its parts. */
export function ToothNumberControls({
  tooth,
  used,
  editing,
}: {
  tooth: { id: string; shownFdi: number | null };
  /** Numbers other teeth have; choosing one exchanges the two. */
  used: ReadonlySet<number | null>;
  editing: ToothEditing;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Select
        size="sm"
        aria-label={t('dental.edit.number')}
        className="w-16 shrink-0"
        block
        value={String(tooth.shownFdi ?? '')}
        onChange={(value) => {
          if (Number(value) !== tooth.shownFdi)
            editing.onNumber(tooth.id, Number(value));
        }}
        options={[
          ...(tooth.shownFdi ? [] : [{ value: '', label: '?' }]),
          ...ALL_NUMBERS.map((fdi) => ({
            value: String(fdi),
            label: (
              <>
                <span className="font-mono">{fdi}</span>
                <span className="ml-2 text-slate-400">
                  {used.has(fdi) && fdi !== tooth.shownFdi
                    ? t('dental.edit.exchange')
                    : localToothName(t, fdi)}
                </span>
              </>
            ),
            short: fdi,
          })),
        ]}
      />
      {editing.isJoined(tooth.id) ? (
        <Button
          size="icon"
          aria-label={t('dental.edit.separate')}
          title={t('dental.edit.separate')}
          onClick={() => editing.onSeparate(tooth.id)}
        >
          <SquareSplitVertical className="h-4 w-4" aria-hidden="true" />
        </Button>
      ) : editing.otherHalf(tooth.id) ? (
        <Button
          size="icon"
          aria-label={t('dental.edit.join')}
          title={t('dental.edit.join')}
          onClick={() => editing.onJoin(tooth.id)}
        >
          <Link2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      ) : null}
    </>
  );
}

/** A position without an outline: missing, or still to be outlined. */
export function EmptyPositionControls({
  fdi,
  editing,
}: {
  fdi: number;
  editing: ToothEditing;
}) {
  const { t } = useTranslation();
  const missing = editing.missing.includes(fdi);
  return (
    <>
      <span
        className="min-w-0 flex-1 truncate text-sm text-slate-100"
        title={localToothName(t, fdi)}
      >
        <span className="font-mono">{fdi}</span> · {localToothName(t, fdi)}
      </span>
      <Toggle
        label={t('dental.edit.missing')}
        title={t('dental.edit.missingHint')}
        checked={missing}
        onChange={(on) => editing.onMissing(fdi, on)}
      />
      <Button
        size="icon"
        aria-label={t('dental.edit.outline')}
        title={t('dental.edit.outline')}
        onClick={() => editing.onOutline(fdi)}
      >
        <PenTool className="h-4 w-4" aria-hidden="true" />
      </Button>
    </>
  );
}

/** Everything corrected so far, newest first. Saved with the scan. */
export function EditLog({
  editing,
  className,
}: {
  editing: ToothEditing;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const number = (fdi: number | null | undefined) => fdi ?? '?';
  const words = (entry: EditEntry) => {
    const teeth = entry.teeth ?? [];
    const key =
      entry.action === 'join' && teeth.length > 2 ? 'joinMany' : entry.action;
    return t(`dental.log.${key}`, {
      a: number(teeth[0]),
      b: number(teeth[1]),
      to: number(entry.to),
      teeth: teeth.map(number).join(', '),
      what: entry.of ? t(`dental.log.of.${entry.of}`) : '',
    });
  };
  const time = (at: string) =>
    new Date(at).toLocaleString(i18n.language, {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  return (
    <div className={cn('flex min-h-0 flex-col gap-1 text-xs', className)}>
      {editing.log.length ? (
        <ol
          ref={overlayScroll}
          data-testid="edit-log"
          tabIndex={0}
          aria-label={t('dental.log.title')}
          className="max-h-48 min-h-0 shrink overflow-y-auto overscroll-contain"
        >
          {editing.log
            .map((entry, k) => ({ entry, k }))
            .reverse()
            .map(({ entry, k }) => (
              <li
                key={k}
                className="flex items-baseline gap-2 border-b border-slate-800/70 py-1 pr-2.5 last:border-0"
              >
                <span className="min-w-0 flex-1 text-slate-200">{words(entry)}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-slate-500">
                  {entry.auto ? `${t('dental.log.auto')} · ` : null}
                  <time dateTime={entry.at}>{time(entry.at)}</time>
                </span>
              </li>
            ))}
        </ol>
      ) : (
        <p className="text-slate-400">{t('dental.log.empty')}</p>
      )}
      <Button
        size="sm"
        className="mt-auto shrink-0 self-start"
        disabled={!editing.canUndo}
        onClick={editing.onUndo}
      >
        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
        {t('dental.edit.undo')}
      </Button>
    </div>
  );
}
