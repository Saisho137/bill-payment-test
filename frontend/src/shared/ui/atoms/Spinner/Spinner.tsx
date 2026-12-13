import { VisuallyHidden } from '../VisuallyHidden';

import styles from './Spinner.module.css';

export interface SpinnerProps {
  /** Announced to screen readers */
  readonly label?: string;
  readonly size?: 'sm' | 'md';
}

export function Spinner({ label = 'Cargando', size = 'md' }: SpinnerProps) {
  return (
    <span role='status' className={styles.spinner} data-size={size}>
      <VisuallyHidden>{label}</VisuallyHidden>
    </span>
  );
}
