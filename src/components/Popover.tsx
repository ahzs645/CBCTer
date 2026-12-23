import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../utils/cn';
import { Button, type ButtonVariant } from './Button';

/**
 * An icon button that opens a small panel floating under it. The panel lies
 * over what is below, so opening it never moves the toolbar or anything else.
 */
export function Popover({
  label,
  icon,
  children,
  align = 'left',
  variant = 'quiet',
  className,
  panelClassName,
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  variant?: ButtonVariant;
  className?: string;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      // Menus opened from the panel are drawn at the end of the page.
      if (!root.current?.contains(target) && !target.closest?.('[role="listbox"]'))
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);
  return (
    <div
      ref={root}
      className={cn('relative', className)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <Button
        ref={button}
        variant={variant}
        size="icon"
        aria-label={label}
        title={label}
        aria-expanded={open}
        className={open ? 'bg-slate-800 text-slate-50' : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
      </Button>
      {open ? (
        <div
          role="group"
          aria-label={label}
          className={cn(
            'absolute top-full z-40 mt-1.5 rounded-lg border border-slate-700 bg-slate-900/95 p-2.5 text-slate-200 shadow-xl shadow-black/40',
            align === 'right' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
