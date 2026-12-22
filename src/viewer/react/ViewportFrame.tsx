import type { CSSProperties, ReactNode } from 'react';
import { Badge } from '../../components/Badge';
import { cn } from '../../utils/cn';

interface ViewportFrameProps {
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  statusClassName?: string;
  statusStyle?: CSSProperties;
  actions?: ReactNode;
  /** Extra classes merged onto the root element. */
  className?: string;
  children: ReactNode;
}

export function ViewportFrame({
  title,
  subtitle,
  status,
  statusClassName,
  statusStyle,
  actions,
  className,
  children,
}: ViewportFrameProps) {
  return (
    <section
      className={cn(
        'relative h-full min-h-0 overflow-hidden bg-slate-950/80 rounded-none border-0 p-0',
        className,
      )}
    >
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-slate-950/92 via-slate-950/68 to-transparent py-1.5 pl-2.5 pr-1.5">
        <div className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
          <h2 className="text-sm font-semibold leading-5 text-slate-100">
            {title}
          </h2>
          {subtitle ? (
            <p className="truncate text-[11px] text-slate-400">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status ? (
            <Badge className={statusClassName} style={statusStyle}>
              {status}
            </Badge>
          ) : null}
          {actions ? (
            <div className="pointer-events-auto flex items-center gap-2">
              {actions}
            </div>
          ) : null}
        </div>
      </header>
      <div className="h-full min-h-0">{children}</div>
    </section>
  );
}
