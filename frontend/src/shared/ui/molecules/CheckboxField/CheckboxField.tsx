import { type InputHTMLAttributes, type ReactNode, useId } from 'react';

import styles from '../field.module.css';

export interface CheckboxFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type'
> {
  readonly children: ReactNode;
}

/** Native checkbox with a large tap area (the whole label) */
export function CheckboxField({ children, className, ...input }: CheckboxFieldProps) {
  const id = useId();
  return (
    <div className={[styles.checkbox, className].filter(Boolean).join(' ')}>
      <input id={id} type='checkbox' className={styles.checkboxInput} {...input} />
      <label htmlFor={id} className={styles.checkboxLabel}>
        {children}
      </label>
    </div>
  );
}
