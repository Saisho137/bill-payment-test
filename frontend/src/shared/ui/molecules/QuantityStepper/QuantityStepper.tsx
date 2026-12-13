import { useId } from 'react';

import { Icon } from '../../atoms/Icon';

import styles from './QuantityStepper.module.css';

export interface QuantityStepperProps {
  readonly value: number;
  readonly min?: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
  /** Visible label */
  readonly label?: string;
  /** What is being counted, for the buttons' accessible names (e.g. the product name) */
  readonly itemName: string;
  readonly disabled?: boolean;
}

/** − value + with native buttons: large tap targets and no free-text input to validate */
export function QuantityStepper({
  value,
  min = 1,
  max,
  onChange,
  label = 'Cantidad',
  itemName,
  disabled = false
}: QuantityStepperProps) {
  const labelId = useId();
  return (
    <div className={styles.stepper} role='group' aria-labelledby={labelId}>
      <span id={labelId} className={styles.label}>
        {label}
      </span>
      <div className={styles.controls}>
        <button
          type='button'
          className={styles.step}
          aria-label={`Quitar una unidad de ${itemName}`}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
        >
          <Icon name='minus' size={18} />
        </button>
        <output className={styles.value} aria-live='polite' aria-atomic='true'>
          {value}
        </output>
        <button
          type='button'
          className={styles.step}
          aria-label={`Agregar una unidad de ${itemName}`}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + 1)}
        >
          <Icon name='plus' size={18} />
        </button>
      </div>
    </div>
  );
}
