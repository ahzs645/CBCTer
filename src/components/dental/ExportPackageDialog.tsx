import { Check, FileArchive, LoaderCircle, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  fileCandidates,
  setFileName,
  type ExportCandidate,
} from '../../app/exportCandidates';
import { useTranslation } from '../../i18n';
import {
  anonymousScanName,
  type ScanPackageContents,
  scanPackageFileName,
} from '../../lib/import/scanPackage';
import type { Vec3 } from '../../types';
import { cn } from '../../utils/cn';
import { Button } from '../Button';
import { Hint } from './PanelSection';
import { useFocusTrap } from './useFocusTrap';
import { Toggle } from '../Toggle';
import { overlayScroll } from '../overlayScroll';

export interface ScanExportOptions {
  /** Name of the file; also of the scan, unless several share the file. */
  name: string;
  scanName: string;
  contents: ScanPackageContents;
  storage: 'classic' | 'streamable';
  caseContents: 'scan' | 'case';
  includePreview: boolean;
  /** Round the values for a smaller copy. */
  round: boolean;
  others: ExportCandidate[];
}
export interface ScanExportResult {
  bytes: number;
  scans?: Array<{ name: string; roundedStep?: number }>;
}

interface ExportPackageDialogProps {
  scanId: string;
  dimensions: Vec3;
  /**
   * Phone layout: a bottom sheet instead of a centred dialog. Target sizes
   * follow the pointer (`[@media(pointer:coarse)]`), not this prop.
   */
  touch?: boolean;
  /** Other scans of the open file; they start out ticked. */
  others: ExportCandidate[];
  /** Further scans on offer, such as the saved ones. */
  loadMore?: () => Promise<ExportCandidate[]>;
  /** The scan has tooth outlines or notes worth sending along. */
  hasAnalysis?: boolean;
  /** Offer the format older copies of CBCTer read. */
  classic?: boolean;
  /** The open scan is a smaller copy already. */
  rounded?: boolean;
  onExport: (
    options: ScanExportOptions,
    onProgress: (done: number) => void,
  ) => Promise<ScanExportResult>;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

/**
 * "Export slim package": writes a `.cbct.zip` with only the volume and its
 * geometry, so a vendor disc export can be shared and reopened without the
 * vendor viewer, installers, raw projections or patient metadata.
 */
export function ExportPackageDialog({
  scanId,
  dimensions,
  touch = false,
  others,
  loadMore,
  hasAnalysis = false,
  classic = true,
  rounded = false,
  onExport,
  onClose,
}: ExportPackageDialogProps) {
  const { t } = useTranslation();
  const dialogRef = useFocusTrap<HTMLElement>();
  useEffect(() => overlayScroll(dialogRef.current), [dialogRef]);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [scans, setScans] = useState(others);
  const [chosen, setChosen] = useState(() => new Set(others.map((o) => o.id)));
  const [more, setMore] = useState<ExportCandidate[]>([]);
  const [round, setRound] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [contents, setContents] = useState<ScanPackageContents>('full+half');
  const [storage, setStorage] = useState<'classic' | 'streamable'>(
    'streamable',
  );
  const [caseContents, setCaseContents] = useState<'scan' | 'case'>(
    hasAnalysis ? 'case' : 'scan',
  );
  const [includePreview, setIncludePreview] = useState(true);
  const [status, setStatus] = useState<
    | { state: 'idle' }
    | { state: 'packing'; percent: number }
    | { state: 'done'; result: ScanExportResult }
    | { state: 'error'; message: string }
  >({ state: 'idle' });

  useEffect(() => {
    let live = true;
    void loadMore?.().then(
      (found) => live && setMore(found),
      () => undefined, // The library is a convenience here.
    );
    return () => {
      live = false;
    };
    // Read once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const addScans = (added: ExportCandidate[]) => {
    setScans((list) => [
      ...list,
      ...added.filter((a) => !list.some((b) => b.id === a.id)),
    ]);
    setChosen((ids) => new Set([...ids, ...added.map((a) => a.id)]));
  };
  const extra = scans.filter((scan) => chosen.has(scan.id));
  const single = extra.length === 0;
  const name =
    typedName ?? (single ? anonymousScanName(scanId) : setFileName());
  // Only one exact scan, on its own, has a form older copies can read.
  const plain = single && !round && caseContents === 'scan';
  const format = plain ? storage : 'streamable';

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && status.state !== 'packing') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose, status.state]);

  const voxels = dimensions[0] * dimensions[1] * dimensions[2];
  const rawBytes = (half: boolean) => (half ? voxels / 8 : voxels) * 2;
  const halfDims = dimensions.map((size) => Math.max(1, Math.floor(size / 2)));

  const run = async () => {
    setStatus({ state: 'packing', percent: 0 });
    try {
      const result = await onExport(
        {
          name: name.trim() || anonymousScanName(scanId),
          scanName: single
            ? name.trim() || anonymousScanName(scanId)
            : anonymousScanName(scanId),
          contents: format === 'streamable' ? 'full+half' : contents,
          storage: format,
          caseContents,
          includePreview,
          round,
          others: extra,
        },
        (done) =>
          setStatus({ state: 'packing', percent: Math.floor(done * 100) }),
      );
      setStatus({ state: 'done', result });
    } catch (error) {
      setStatus({
        state: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const option = (
    value: ScanPackageContents,
    title: string,
    detail: string,
  ) => (
    <label
      className={cn(
        'relative flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus [@media(pointer:coarse)]:min-h-12',
        contents === value
          ? 'border-sky-500/70 bg-sky-500/10'
          : 'border-slate-700 hover:bg-slate-800/60',
      )}
    >
      <input
        type="radio"
        name="package-resolution"
        className="absolute inset-0 cursor-pointer opacity-0"
        checked={contents === value}
        onChange={() => setContents(value)}
      />
      <span>
        <span className="block text-sm text-slate-100">{title}</span>
        <span className="block text-[11px] text-slate-400">{detail}</span>
      </span>
    </label>
  );

  const legend =
    'mb-1 block text-[10px] uppercase tracking-[0.14em] text-slate-500';
  const choice = (
    group: string,
    label: string,
    checked: boolean,
    onPick: () => void,
  ) => (
    <label
      className={cn(
        'relative flex min-h-9 cursor-pointer items-center justify-center rounded border px-2.5 text-center text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus [@media(pointer:coarse)]:min-h-11',
        checked
          ? 'border-sky-500/70 bg-sky-500/10 text-slate-100'
          : 'border-slate-700 text-slate-300 hover:bg-slate-800/60',
      )}
    >
      <input
        type="radio"
        name={group}
        className="absolute inset-0 cursor-pointer opacity-0"
        checked={checked}
        onChange={onPick}
      />
      {label}
    </label>
  );

  return (
    <div
      className={cn(
        'absolute inset-0 z-50 flex',
        touch ? 'items-end' : 'items-center justify-center p-4',
      )}
    >
      <button
        type="button"
        aria-label={t('dental.shortcuts.close')}
        className="absolute inset-0 bg-slate-950/70"
        onClick={() => status.state !== 'packing' && onClose()}
      />
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={
          caseContents === 'case'
            ? t('dental.package.caseTitle')
            : t('dental.package.title')
        }
        className={cn(
          'relative w-full border-slate-700 bg-slate-900 shadow-2xl outline-none',
          touch
            ? 'max-h-[90dvh] overflow-y-auto rounded-t-2xl border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'
            : 'max-h-[90dvh] max-w-md overflow-y-auto rounded-lg border p-4',
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <FileArchive
                className="h-4 w-4 text-sky-300"
                aria-hidden="true"
              />
              {caseContents === 'case'
                ? t('dental.package.caseTitle')
                : t('dental.package.title')}
            </h2>
          </div>
          <Button
            variant="quiet"
            size="icon"
            onClick={onClose}
            disabled={status.state === 'packing'}
            aria-label={t('dental.shortcuts.close')}
            className="shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <label className="block">
          <span className={legend}>{t('dental.package.name')}</span>
          <input
            value={name}
            onChange={(event) => setTypedName(event.currentTarget.value)}
            title={scanPackageFileName(name || 'cbct')}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-base text-slate-100 focus:border-sky-500 focus:outline-none sm:text-sm"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            {t('dental.package.nameHint')}
          </span>
        </label>

        <fieldset className="mt-3" disabled={status.state === 'packing'}>
          <legend className={legend}>{t('scanSet.scans')}</legend>
          <div className="rounded border border-slate-700">
            <p className="flex min-h-9 items-center gap-2 px-2.5 text-sm text-slate-100">
              <Check
                className="h-4 w-4 shrink-0 text-sky-300"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate">
                {anonymousScanName(scanId)}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {t('scanSet.thisScan')}
              </span>
            </p>
            {scans.map((scan) => (
              <button
                key={scan.id}
                type="button"
                role="switch"
                aria-checked={chosen.has(scan.id)}
                aria-label={scan.name}
                title={scan.name}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2 border-t border-slate-800 px-2.5 text-left text-sm hover:bg-slate-800/60 [@media(pointer:coarse)]:min-h-11',
                  chosen.has(scan.id) ? 'text-slate-100' : 'text-slate-400',
                )}
                onClick={() => {
                    const on = !chosen.has(scan.id);
                    setChosen((ids) => {
                      const next = new Set(ids);
                      if (on) next.add(scan.id);
                      else next.delete(scan.id);
                      return next;
                    });
                }}
              >
                {chosen.has(scan.id) ? (
                  <Check className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate">{scan.name}</span>
                <span className="shrink-0 text-[11px] text-slate-400">
                  {chosen.has(scan.id) ? t('scanSet.included') : t('scanSet.leftOut')}
                </span>
              </button>
            ))}
            <select
              aria-label={t('scanSet.add')}
              value=""
              onChange={(event) => {
                if (event.target.value === 'file')
                  return fileInput.current?.click();
                const scan = more.find((m) => m.id === event.target.value);
                if (scan) addScans([scan]);
              }}
              className="min-h-9 w-full rounded-b border-t border-slate-800 bg-slate-950 px-2 text-xs text-sky-300 [@media(pointer:coarse)]:min-h-11"
            >
              <option value="" disabled>
                {t('scanSet.add')}
              </option>
              {more
                .filter((m) => !scans.some((s) => s.id === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              <option value="file">{t('scanSet.fromFile')}</option>
            </select>
            <input
              ref={fileInput}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              aria-label={t('scanSet.fileInput')}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void fileCandidates(file).then(addScans);
              }}
            />
          </div>
        </fieldset>

        <fieldset className="mt-3" disabled={status.state === 'packing'}>
          <legend className={legend}>{t('dental.package.contents')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {choice(
              'case-contents',
              t('dental.package.scanOnly'),
              caseContents === 'scan',
              () => setCaseContents('scan'),
            )}
            {choice(
              'case-contents',
              t('dental.package.scanAndAnalysis'),
              caseContents === 'case',
              () => setCaseContents('case'),
            )}
          </div>
          {caseContents === 'case' && (
            <p className="mt-1 text-[11px] text-slate-400">
              {t('dental.package.caseIncludes')}
            </p>
          )}
        </fieldset>

        <fieldset className="mt-3" disabled={status.state === 'packing'}>
          <legend className={legend}>{t('scanSet.values')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {choice('values', t('scanSet.exact'), !round, () =>
              setRound(false),
            )}
            {choice('values', t('scanSet.smaller'), round, () =>
              setRound(true),
            )}
          </div>
          <Hint className="mt-1" more={t('scanSet.smallerMore')}>
            {round
              ? t('scanSet.smallerHint')
              : rounded
                ? t('scanSet.alreadyRounded')
                : t('scanSet.exactHint')}
          </Hint>
        </fieldset>

        {classic && plain ? (
          <label className="mt-3 block">
            <span className={legend}>{t('streaming.exportFormat')}</span>
            <select
              aria-label={t('streaming.exportFormat')}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-slate-200"
              disabled={status.state === 'packing'}
              value={storage}
              onChange={(e) =>
                setStorage(e.target.value as 'classic' | 'streamable')
              }
            >
              <option value="streamable">{t('streaming.streamable')}</option>
              <option value="classic">{t('streaming.classic')}</option>
            </select>
          </label>
        ) : null}
        {format === 'streamable' ? null : (
          <div className="mt-3 space-y-1.5">
            {option(
              'full+half',
              t('dental.package.both'),
              t('dental.package.bothDetail', {
                full: formatMb(rawBytes(false)),
                half: formatMb(rawBytes(true)),
              }),
            )}
            {option(
              'full',
              t('dental.package.full'),
              t('dental.package.sizeDetail', {
                dims: dimensions.join(' × '),
                size: formatMb(rawBytes(false)),
              }),
            )}
            {option(
              'half',
              t('dental.package.half'),
              t('dental.package.sizeDetail', {
                dims: halfDims.join(' × '),
                size: formatMb(rawBytes(true)),
              }),
            )}
          </div>
        )}

        {classic ? (
          <Toggle
            className="mt-3"
            label={t('dental.package.preview')}
            checked={includePreview}
            onChange={setIncludePreview}
          />
        ) : null}

        <Hint
          className="mt-3"
          more={
            caseContents === 'scan'
              ? t('dental.package.excluded')
              : t('dental.package.caseExcluded')
          }
        >
          {t('dental.package.included')}
        </Hint>

        {status.state === 'done' ? (
          <p className="mt-3 text-xs text-emerald-300" role="status">
            {t('dental.package.done', { size: formatMb(status.result.bytes) })}
            {round
              ? (status.result.scans ?? []).map((scan) => (
                  <span key={scan.name} className="block text-slate-300">
                    {scan.name}:{' '}
                    {scan.roundedStep
                      ? t('scanSet.roundedTo', { value: scan.roundedStep / 2 })
                      : t('scanSet.keptExact')}
                  </span>
                ))
              : null}
          </p>
        ) : null}
        {status.state === 'error' ? (
          <p className="mt-3 text-xs text-rose-300" role="alert">
            {status.message}
          </p>
        ) : null}

        <Button
          variant="primary"
          block
          className="mt-3 [@media(pointer:coarse)]:min-h-12"
          disabled={status.state === 'packing'}
          onClick={() => void run()}
        >
          {status.state === 'packing' ? (
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileArchive className="h-4 w-4" aria-hidden="true" />
          )}
          {status.state === 'packing'
            ? t('dental.package.packing', { percent: status.percent })
            : t('dental.package.export')}
        </Button>
      </section>
    </div>
  );
}
