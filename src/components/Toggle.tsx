import type { ReactNode } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from './Button';

/**
 * An on/off choice as a button that stays pressed, used everywhere instead of
 * a checkbox. Pass `icon` with `iconOnly` for toolbars: the label then shows
 * as a tooltip.
 */
export function Toggle({
  label,
  checked,
  onChange,
  icon,
  iconOnly = false,
  children,
  title,
  size = 'sm',
  variant = 'ghost',
  className,
  disabled,
}: {
  /** Accessible name, and the text of the button unless `children` is set. */
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: ReactNode;
  iconOnly?: boolean;
  children?: ReactNode;
  title?: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title ?? (iconOnly ? label : undefined)}
      size={iconOnly ? 'icon' : size}
      variant={variant}
      className={className}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      {icon}
      {iconOnly ? null : (children ?? label)}
    </Button>
  );
}
