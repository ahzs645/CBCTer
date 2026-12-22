import { Maximize2, Minimize2 } from 'lucide-react';

/** Fills the grid with one pane, or goes back to all panes. */
export function PaneSizeButton({
  maximized,
  labels,
  onToggle,
}: {
  maximized: boolean;
  labels: { maximize: string; restore: string };
  onToggle: () => void;
}) {
  const label = maximized ? labels.restore : labels.maximize;
  const Icon = maximized ? Minimize2 : Maximize2;
  return (
    <button
      type="button"
      className="touch-target pointer-events-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-950/70 text-slate-300 ring-1 ring-white/10 transition hover:bg-slate-800 hover:text-slate-100"
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}
