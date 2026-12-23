import { ChevronRight, Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from '../../i18n';
import { cn } from '../../utils/cn';
import { FOCUS_RING } from '../Button.constants';

function readOpen(key: string | undefined, fallback: boolean) {
  if (!key) return fallback;
  try {
    const value = window.localStorage.getItem(`cbcter.section.${key}`);
    return value === null ? fallback : value === '1';
  } catch {
    return fallback;
  }
}

/**
 * A side-panel section. Secondary tools pass `collapsible` so the panel
 * opens short: the header shows the title and a one-line `summary` of the
 * tool's state, and the open/closed choice is remembered per `id`. What the
 * tool is for goes in `info`, behind the button at the end of the header, so
 * the panel itself holds only controls and results.
 */
export function PanelSection({
  id,
  title,
  summary,
  info,
  collapsible = false,
  defaultOpen = true,
  children,
}: {
  id?: string;
  title: string;
  summary?: ReactNode;
  info?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() =>
    collapsible ? readOpen(id, defaultOpen) : true,
  );
  const heading = (
    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
      {title}
    </span>
  );
  const [infoOpen, setInfoOpen] = useState(false);
  const infoButton = info ? (
    <InfoButton
      open={infoOpen}
      about={title}
      onToggle={() => setInfoOpen((value) => !value)}
    />
  ) : null;
  const infoText =
    info && infoOpen ? (
      <div className="pb-1 text-[11px] leading-snug text-slate-300">{info}</div>
    ) : null;
  if (!collapsible)
    return (
      <section className="space-y-1.5 border-b border-slate-800 px-3 py-1.5 [@media(pointer:coarse)]:space-y-4">
        <div className="flex items-center justify-between">
          <h2>{heading}</h2>
          {infoButton}
        </div>
        {infoText}
        {children}
      </section>
    );
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      if (id)
        window.localStorage.setItem(`cbcter.section.${id}`, next ? '1' : '0');
    } catch {
      // Remembering is a convenience; private windows may refuse it.
    }
  };
  return (
    <section className="border-b border-slate-800 px-3 [@media(pointer:coarse)]:py-1">
      <div className="flex items-center gap-1">
      <h2 className="min-w-0 flex-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className={cn(
            'touch-target flex min-h-8 w-full items-center gap-1.5 rounded text-left',
            FOCUS_RING,
          )}
        >
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform',
              open && 'rotate-90',
            )}
            aria-hidden="true"
          />
          {heading}
          {summary && !open ? (
            <span className="ml-auto truncate pl-2 text-[11px] normal-case text-slate-500">
              {summary}
            </span>
          ) : null}
        </button>
      </h2>
      {infoButton}
      </div>
      {infoText}
      {open ? (
        <div className="space-y-1.5 pb-2 [@media(pointer:coarse)]:space-y-4 [@media(pointer:coarse)]:pt-2">
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function InfoButton({
  open,
  about,
  onToggle,
  className,
}: {
  open: boolean;
  /** What the information is about, for screen readers. */
  about?: string;
  onToggle: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const label = open ? t('dental.hint.less') : t('dental.hint.more');
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={about ? `${label}: ${about}` : label}
      title={label}
      onClick={onToggle}
      className={cn(
        'touch-target inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-slate-200 aria-expanded:text-sky-300',
        FOCUS_RING,
        className,
      )}
    >
      <Info className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

/**
 * One short line of help, with the longer explanation one tap away instead
 * of always on screen.
 */
export function Hint({
  children,
  more,
  className,
  floating = false,
}: {
  children?: ReactNode;
  /** The longer explanation, shown on request. */
  more?: ReactNode;
  className?: string;
  /** Lay the explanation over what is below instead of pushing it down. */
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={cn(
        'text-[11px] leading-snug text-slate-400',
        floating && 'relative',
        // Room for a finger above the info button when it follows a control.
        children && '[@media(pointer:coarse)]:pt-2',
        className,
      )}
    >
      <p>
        {children}
        {more ? (
          <InfoButton
            open={open}
            onToggle={() => setOpen((value) => !value)}
            className="ml-1 align-middle"
          />
        ) : null}
      </p>
      {open ? (
        <div
          className={
            floating
              ? 'absolute left-0 top-full z-40 mt-2 w-72 rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-slate-300 shadow-xl shadow-black/40'
              : 'mt-1 text-slate-300'
          }
        >
          {more}
        </div>
      ) : null}
    </div>
  );
}

/**
 * One line that needs attention, with the button that settles it. Text, info
 * button and action share one centre line; the explanation opens below them.
 */
export function PanelNotice({
  children,
  more,
  action,
  alert = false,
}: {
  children: ReactNode;
  more?: ReactNode;
  action?: ReactNode;
  /** Announce it at once, for warnings that change how to read the scan. */
  alert?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      role={alert ? 'alert' : undefined}
      className="rounded border border-amber-400/40 bg-amber-950/40 px-2 py-0.5 text-xs leading-snug text-amber-100"
    >
      <div className="flex min-h-6 items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span>{children}</span>
          {more ? (
            <InfoButton
              open={open}
              onToggle={() => setOpen((value) => !value)}
              className="shrink-0"
            />
          ) : null}
        </span>
        {action}
      </div>
      {more && open ? (
        <div className="mt-1 text-[11px] text-slate-300">{more}</div>
      ) : null}
    </div>
  );
}
