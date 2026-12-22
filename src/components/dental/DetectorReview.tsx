import { useState } from 'react';
import { useTranslation } from '../../i18n';
import {
  sizeOptions,
  type DetectorStatus,
} from '../../lib/segmentation/reviewDetector';

export interface DetectorControls {
  status: DetectorStatus | null;
  start: (model?: File) => void;
  cancel: () => void;
  add: (minimum: number) => void;
  disabled: boolean;
}
const button =
  'min-h-10 rounded-md border border-slate-600 bg-slate-900 px-2 text-xs font-medium disabled:opacity-50 [@media(pointer:coarse)]:min-h-11';
export function DetectorReview({
  detector,
  first = false,
}: {
  detector: DetectorControls;
  /** Nothing is outlined yet, so detecting is the first thing to do. */
  first?: boolean;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<'current' | 'file'>('current');
  const [file, setFile] = useState<File>();
  const [minimum, setMinimum] = useState<number>(8000);
  const { status } = detector;
  const sizes = status?.sizes;
  const count = sizes?.filter((v) => v >= minimum).length ?? 0;
  return (
    <details
      className="rounded-lg border border-slate-700 bg-slate-950/50 p-2 text-xs"
      open={status || first ? true : undefined}
    >
      <summary className="min-h-9 cursor-pointer py-2 font-medium text-sky-200">
        {t('detector.title')}
      </summary>
      <div className="space-y-2">
        {!status ? (
          <>
            <label className="block">
              {t('detector.model')}
              <select
                aria-label={t('detector.model')}
                className={button + ' mt-1 w-full'}
                value={choice}
                onChange={(e) => {
                  setChoice(e.target.value as 'current' | 'file');
                  setFile(undefined);
                }}
              >
                <option value="current">{t('detector.current')}</option>
                <option value="file">{t('detector.fromFile')}</option>
              </select>
            </label>
            {choice === 'file' && (
              <label className="block text-amber-100">
                {t('detector.fileHint')}
                <input
                  type="file"
                  aria-label={t('detector.file')}
                  className="mt-2 block w-full text-xs"
                  accept=".onnx"
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </label>
            )}
            <p className="text-slate-300">{t('detector.hint')}</p>
            <button
              className={button + ' w-full border-sky-600 bg-sky-900'}
              disabled={detector.disabled || (choice === 'file' && !file)}
              onClick={() => {
                setMinimum(8000);
                detector.start(choice === 'file' ? file : undefined);
              }}
            >
              {t('detector.run')}
            </button>
          </>
        ) : (
          <>
            <p className="break-words font-medium text-sky-200">
              {status.name}
            </p>
            {status.detector && !status.detector.known && (
              <p className="text-amber-100">{t('detector.unknown')}</p>
            )}
            {status.detector?.numbers && (
              <p className="text-slate-300">{t('detector.numbers')}</p>
            )}
            {status.window?.kind === 'scan' &&
              status.detector?.window === 'auto' && (
                <p className="text-slate-300">
                  {t('detector.scanWindow', {
                    low: status.window.low,
                    high: status.window.high,
                  })}
                </p>
              )}
            {!sizes ? (
              <>
                <progress
                  value={status.progress}
                  max={100}
                  className="w-full accent-sky-400"
                />
                <p role="status">
                  {status.progress >= 100
                    ? t('detector.split')
                    : t('detector.progress', { percent: status.progress })}
                </p>
              </>
            ) : (
              <>
                <p>{t('detector.filter')}</p>
                <div className="grid grid-cols-3 gap-1">
                  {sizeOptions.map((value) => (
                    <button
                      key={value}
                      className={
                        button +
                        ' px-1 aria-pressed:border-sky-400 aria-pressed:bg-sky-900'
                      }
                      disabled={status.mapping}
                      aria-pressed={minimum === value}
                      onClick={() => setMinimum(value)}
                    >
                      {value.toLocaleString()}
                      <span className="block text-slate-300">
                        {sizes.filter((n) => n >= value).length}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="text-amber-100">{t('detector.warning')}</p>
                <button
                  className={button + ' w-full border-sky-600 bg-sky-900'}
                  disabled={!count || status.mapping}
                  onClick={() => detector.add(minimum)}
                >
                  {status.mapping
                    ? t('detector.mapping')
                    : t('detector.add', { total: Math.min(count, 64) })}
                </button>
              </>
            )}
            <button className={button + ' w-full'} onClick={detector.cancel}>
              {t('detector.cancel')}
            </button>
          </>
        )}
      </div>
    </details>
  );
}
