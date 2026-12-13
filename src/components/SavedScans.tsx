import { liveQuery } from 'dexie';
import { HardDrive, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n';
import {
  deleteLibraryScan,
  type SavedVersion,
} from '../lib/project/scanLibrary';
import { db } from '../local-dexie/db';

interface Controls {
  busy: boolean;
  onOpen: (id: string) => Promise<void>;
}

function size(bytes: number) {
  return bytes >= 1048576
    ? (bytes / 1048576).toLocaleString(undefined, {
        maximumFractionDigits: 1,
      }) + ' MiB'
    : Math.ceil(bytes / 1024).toLocaleString() + ' KiB';
}

function ScanRow({
  versions,
  onOpen,
  busy,
}: Controls & { versions: SavedVersion[] }) {
  const { t } = useTranslation();
  const [id, setId] = useState('');
  const [error, setError] = useState(false);
  const current = versions.find((v) => v.id === id) ?? versions[0];
  const download = async () => {
    const scan = await db.savedScans.get(current.scanKey);
    if (!scan) throw new Error('Missing scan');
    const url = URL.createObjectURL(scan.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'scan.cbct.zip';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  const remove = () => {
    if (window.confirm(t('library.confirm', { name: current.name })))
      void deleteLibraryScan(current.scanKey).catch(() => setError(true));
  };
  return (
    <div
      className="min-w-0 space-y-2 border-t border-slate-800 py-3"
      data-testid="saved-scan"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="max-w-full break-words text-sm font-medium text-slate-100">
          {current.name}
        </h3>
        <span className="text-xs text-slate-400">
          {t('library.sizes', {
            size: size(current.scanBytes),
            results: size(versions.reduce((n, v) => n + v.addedBytes, 0)),
            n: versions.length,
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          className="min-h-11 min-w-0 max-w-full flex-[1_1_18rem] truncate rounded border border-slate-700 bg-slate-900 px-2 text-sm text-slate-200"
          aria-label={t('library.version')}
          value={current.id}
          onChange={(e) => setId(e.target.value)}
        >
          {versions.map((v, i) => (
            <option key={v.id} value={v.id}>
              {t('library.option', {
                n: versions.length - i,
                date: new Date(v.createdAt).toLocaleString(),
                models: v.modelNames.join(', ') || t('library.manual'),
              })}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onOpen(current.id)}
          className="min-h-11 flex-auto rounded bg-sky-400 px-3 text-sm font-medium text-slate-950 hover:bg-sky-300 disabled:opacity-50"
        >
          {t('library.open')}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-400">
        <span className="max-w-full break-words">
          {t('library.details', {
            reviewed: current.reviewed,
            total: current.toothCount,
            added: size(current.addedBytes),
          })}
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            className="min-h-11 text-sky-300 hover:underline"
            onClick={() => void download().catch(() => setError(true))}
          >
            {t('library.download')}
          </button>
          <button
            type="button"
            disabled={busy}
            className="inline-flex min-h-11 items-center gap-1 text-rose-300 hover:underline"
            onClick={remove}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            {t('library.delete')}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {t('library.error')}
        </p>
      )}
    </div>
  );
}

export function SavedScans(props: Controls) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<SavedVersion[]>([]);
  useEffect(() => {
    const subscription = liveQuery(() =>
      db.caseVersions.orderBy('createdAt').reverse().toArray(),
    ).subscribe({ next: setRows, error: () => setRows([]) });
    return () => subscription.unsubscribe();
  }, []);
  if (!rows.length) return null;
  const scans = new Map<string, SavedVersion[]>();
  for (const row of rows) {
    if (!scans.has(row.scanKey)) scans.set(row.scanKey, []);
    scans.get(row.scanKey)!.push(row);
  }
  return (
    <section
      aria-labelledby="saved-title"
      className="min-w-0 rounded border border-slate-800 bg-slate-950/70 px-4 pt-4"
    >
      <h2
        id="saved-title"
        className="flex items-center gap-2 text-sm font-medium text-slate-100"
      >
        <HardDrive className="h-4 w-4 text-sky-300" aria-hidden />
        {t('library.title')}
      </h2>
      <p className="mb-3 mt-1 text-xs leading-5 text-slate-400">
        {t('library.hint')}
      </p>
      {[...scans].map(([key, versions]) => (
        <ScanRow key={key} versions={versions} {...props} />
      ))}
    </section>
  );
}
