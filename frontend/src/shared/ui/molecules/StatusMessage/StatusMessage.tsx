import type { ReactNode } from 'react';

import { Icon, type IconName } from '../../atoms/Icon';

import styles from './StatusMessage.module.css';

export interface StatusMessageProps {
  readonly tone?: 'neutral' | 'error';
  readonly icon: IconName;
  readonly title: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}

/** Empty and error states: what happened, why, and what the user can do next */
export function StatusMessage({
  tone = 'neutral',
  icon,
  title,
  children,
  action
}: StatusMessageProps) {
  return (
    <section
      className={styles.status}
      data-tone={tone}
      role={tone === 'error' ? 'alert' : undefined}
    >
      <span className={styles.icon}>
        <Icon name={icon} size={28} />
      </span>
      <h2 className={styles.title}>{title}</h2>
      {children ? <p className={styles.text}>{children}</p> : null}
      {action}
    </section>
  );
}
