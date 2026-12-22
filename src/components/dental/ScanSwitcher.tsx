import { useTranslation } from '../../i18n';
import type { NativeVoxelMetadata } from '../../lib/volume/native';
import type { LoadedVolume } from '../../types';

/** Which scan of a file with several is open. Nothing for a single scan. */
export function ScanSwitcher({
  group,
  busy = false,
  onOpen,
}: {
  group: LoadedVolume['scanGroup'];
  busy?: boolean;
  onOpen: (index: number) => void;
}) {
  const { t } = useTranslation();
  if (!group || group.scans.length < 2) return null;
  return (
    <label className="flex items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-xs text-slate-300">
      <span className="shrink-0">
        {t('scanSet.scanOf', {
          n: group.index + 1,
          total: group.scans.length,
        })}
      </span>
      <select
        className="touch-target min-h-8 min-w-0 flex-1 truncate rounded border border-slate-600 bg-slate-800 px-2 text-xs text-slate-100 disabled:opacity-50 [@media(pointer:coarse)]:min-h-11"
        aria-label={t('scanSet.open')}
        disabled={busy}
        value={group.index}
        onChange={(event) => onOpen(Number(event.target.value))}
      >
        {group.scans.map((scan, index) => (
          <option key={scan.relativePath} value={index}>
            {scan.name.replace(/\.cbct\.zip$/i, '')}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One line for scans whose values were rounded to make the file smaller. */
export function RoundedNote({ meta }: { meta?: NativeVoxelMetadata }) {
  const { t } = useTranslation();
  if (!meta?.rounding) return null;
  const { slope, divisor } = meta.calibration;
  return (
    <p className="text-xs text-slate-300">
      {t('scanSet.roundedNote', {
        value: Number(
          ((meta.rounding.step / 2) * Math.abs(slope / divisor)).toPrecision(2),
        ),
      })}
    </p>
  );
}
