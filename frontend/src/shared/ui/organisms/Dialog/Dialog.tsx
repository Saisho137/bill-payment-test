import { type ReactNode, useEffect, useId, useRef } from 'react';

import { Icon } from '../../atoms/Icon';

import styles from './Dialog.module.css';

export interface DialogProps {
  readonly title: string;
  readonly description?: string;
  /** Escape key or the close button */
  readonly onClose: () => void;
  readonly children: ReactNode;
  /** `sheet`: Material-style backdrop whose front layer rises from the bottom */
  readonly variant?: 'modal' | 'sheet';
  readonly closeLabel?: string;
}

/**
 * Native <dialog> opened with showModal(): focus trap, Escape, top layer and an inert page for
 * free. Mobile: full screen (modal) or bottom sheet (sheet); larger screens: centered panel.
 */
export function Dialog({
  title,
  description,
  onClose,
  children,
  variant = 'modal',
  closeLabel = 'Cerrar'
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // Start reading at the content, not on the close button
      panelRef.current?.focus();
    }
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      data-variant={variant}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        // Escape: let the route decide where to go instead of just hiding the dialog
        event.preventDefault();
        onClose();
      }}
    >
      <div ref={panelRef} className={styles.panel} tabIndex={-1}>
        <header className={styles.header}>
          <div>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className={styles.description}>
                {description}
              </p>
            ) : null}
          </div>
          <button type='button' className={styles.close} onClick={onClose} aria-label={closeLabel}>
            <Icon name='close' />
          </button>
        </header>
        <div className={styles.body}>{children}</div>
      </div>
    </dialog>
  );
}
