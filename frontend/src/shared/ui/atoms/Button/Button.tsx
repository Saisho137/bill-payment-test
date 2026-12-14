import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { Spinner } from '../Spinner';

import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: 'primary' | 'secondary' | 'ghost';
  readonly size?: 'md' | 'lg';
  readonly fullWidth?: boolean;
  /** Keeps the width, shows a spinner and blocks repeated clicks */
  readonly loading?: boolean;
  readonly icon?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  icon,
  type = 'button',
  disabled,
  children,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={[styles.button, className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-size={size}
      data-full-width={fullWidth || undefined}
      // `||`, not `??`: callers pass `disabled={false}` explicitly and loading must still block
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner size='sm' label='Procesando' /> : icon}
      <span>{children}</span>
    </button>
  );
}
