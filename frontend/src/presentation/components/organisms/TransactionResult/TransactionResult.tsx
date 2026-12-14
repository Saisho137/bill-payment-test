import { type ReactNode, useId } from 'react';

import type { Transaction } from '@/domain/checkout/transaction';
import { formatMoney } from '@/domain/money/money';
import { Icon } from '@/shared/ui/atoms/Icon';
import { Spinner } from '@/shared/ui/atoms/Spinner';

import { STATUS_COPY } from '../../../checkout/messages';
import { CardBrandLogo } from '../../molecules/CardBrandLogo';

import styles from './TransactionResult.module.css';

export interface TransactionResultProps {
  readonly transaction: Transaction;
  readonly productName: string | undefined;
  /** Shown while the payment stays PENDING for longer than usual */
  readonly slow?: boolean;
  readonly actions?: ReactNode;
}

/** Step 4: the outcome, with the transaction number and what happens next */
export function TransactionResult({
  transaction,
  productName,
  slow = false,
  actions
}: TransactionResultProps) {
  // Unique per instance: a fixed id would collide if two results were ever on the page
  const titleId = useId();
  const copy = STATUS_COPY[transaction.status];
  const money = (cents: number) => formatMoney(cents, transaction.currency);
  return (
    <article className={styles.result} data-tone={copy.tone} aria-labelledby={titleId}>
      <div className={styles.badge}>
        {copy.tone === 'pending' ? (
          <Spinner label='Procesando el pago' />
        ) : (
          <Icon name={copy.tone === 'success' ? 'check' : 'alert'} size={32} />
        )}
      </div>
      <h1 id={titleId} className={styles.title}>
        {copy.title}
      </h1>
      <p className={styles.description} role='status'>
        {slow && transaction.status === 'PENDING'
          ? 'Está tardando más de lo normal. Puedes esperar aquí: te mostraremos el resultado apenas llegue.'
          : copy.description}
      </p>
      {transaction.statusReason && copy.tone === 'error' ? (
        <p className={styles.reason}>Motivo: {transaction.statusReason}</p>
      ) : null}

      <dl className={styles.facts}>
        <div>
          <dt>Transacción</dt>
          <dd>#{String(transaction.number).padStart(6, '0')}</dd>
        </div>
        <div>
          <dt>Producto</dt>
          <dd>
            {productName ?? 'Producto'} × {transaction.quantity}
          </dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd>{money(transaction.amounts.totalInCents)}</dd>
        </div>
        <div>
          <dt>Tarjeta</dt>
          <dd className={styles.card}>
            <CardBrandLogo brand={transaction.card.brand} /> ···· {transaction.card.lastFour}
          </dd>
        </div>
        {transaction.status === 'APPROVED' ? (
          <div>
            <dt>Entrega</dt>
            <dd>
              {transaction.delivery.recipient} · {transaction.delivery.city},{' '}
              {transaction.delivery.region}
            </dd>
          </div>
        ) : null}
      </dl>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </article>
  );
}
