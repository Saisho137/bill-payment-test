import type { ReactNode } from 'react';

import { Icon, type IconName } from '../../atoms/Icon';

import styles from './Alert.module.css';

export interface AlertProps {
  readonly tone?: 'info' | 'error' | 'success';
  readonly children: ReactNode;
}

const ICONS: Record<NonNullable<AlertProps['tone']>, IconName> = {
  info: 'clock',
  error: 'alert',
  success: 'check'
};

/** Inline message; errors are announced immediately */
export function Alert({ tone = 'info', children }: AlertProps) {
  return (
    <div className={styles.alert} data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={ICONS[tone]} size={18} />
      <div>{children}</div>
    </div>
  );
}
