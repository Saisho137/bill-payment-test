import { useState } from 'react';

import type { SavedCard } from '@/application/checkout/checkout.slice';
import type { DeliveryDetails } from '@/domain/checkout/checkout-details';
import type { AcceptanceTokens, Quote } from '@/domain/checkout/transaction';
import { formatMoney } from '@/domain/money/money';
import { Button } from '@/shared/ui/atoms/Button';
import { Icon } from '@/shared/ui/atoms/Icon';
import { Alert } from '@/shared/ui/molecules/Alert';
import { CheckboxField } from '@/shared/ui/molecules/CheckboxField';

import { CardBrandLogo } from '../../molecules/CardBrandLogo';

import styles from './PaymentSummary.module.css';

export interface PaymentSummaryProps {
  readonly productName: string;
  readonly quote: Quote;
  readonly delivery: DeliveryDetails;
  readonly card: SavedCard;
  readonly acceptance: AcceptanceTokens | undefined;
  readonly paying: boolean;
  readonly error: string | null;
  readonly onPay: (consent: { acceptanceToken: string; personalAuthToken: string }) => void;
  readonly onEdit: () => void;
}

/** Step 3: amounts from the server, delivery, card and the two mandatory consents */
export function PaymentSummary({
  productName,
  quote,
  delivery,
  card,
  acceptance,
  paying,
  error,
  onPay,
  onEdit
}: PaymentSummaryProps) {
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedData, setAcceptedData] = useState(false);
  const money = (cents: number) => formatMoney(cents, quote.currency);
  const canPay = acceptance !== undefined && acceptedTerms && acceptedData;

  return (
    <div className={styles.summary}>
      <dl className={styles.lines}>
        <div className={styles.line}>
          <dt>
            {productName}
            <span className={styles.quantity}>
              {quote.quantity} × {money(quote.unitPriceInCents)}
            </span>
          </dt>
          <dd>{money(quote.productAmountInCents)}</dd>
        </div>
        <div className={styles.line}>
          <dt>Tarifa base</dt>
          <dd>{money(quote.baseFeeInCents)}</dd>
        </div>
        <div className={styles.line}>
          <dt>Envío</dt>
          <dd>{money(quote.deliveryFeeInCents)}</dd>
        </div>
        <div className={`${styles.line} ${styles.total}`}>
          <dt>Total a pagar</dt>
          <dd>{money(quote.totalInCents)}</dd>
        </div>
      </dl>

      <section className={styles.details} aria-label='Entrega y medio de pago'>
        <p className={styles.detail}>
          <Icon name='truck' />
          <span>
            {delivery.addressLine}, {delivery.city}, {delivery.region}
          </span>
        </p>
        <p className={styles.detail}>
          <CardBrandLogo brand={card.brand} />
          <span>
            Terminada en {card.lastFour} ·{' '}
            {card.installments === 1 ? '1 cuota' : `${card.installments} cuotas`}
          </span>
        </p>
        {/* Leaving mid-payment would drop the attempt the request is still using */}
        <Button variant='ghost' disabled={paying} onClick={onEdit} icon={<Icon name='arrowLeft' />}>
          Editar datos o tarjeta
        </Button>
      </section>

      <div className={styles.consents}>
        <CheckboxField
          checked={acceptedTerms}
          onChange={(event) => setAcceptedTerms(event.target.checked)}
        >
          Acepto los{' '}
          <a href={acceptance?.acceptancePermalink} target='_blank' rel='noreferrer noopener'>
            términos y condiciones
          </a>{' '}
          de la pasarela de pagos.
        </CheckboxField>
        <CheckboxField
          checked={acceptedData}
          onChange={(event) => setAcceptedData(event.target.checked)}
        >
          Autorizo el{' '}
          <a href={acceptance?.personalAuthPermalink} target='_blank' rel='noreferrer noopener'>
            tratamiento de mis datos personales
          </a>
          .
        </CheckboxField>
      </div>

      {error ? <Alert tone='error'>{error}</Alert> : null}

      <Button
        size='lg'
        fullWidth
        loading={paying}
        disabled={!canPay}
        icon={<Icon name='lock' />}
        onClick={() =>
          acceptance &&
          onPay({
            acceptanceToken: acceptance.acceptanceToken,
            personalAuthToken: acceptance.personalAuthToken
          })
        }
      >
        Pagar {money(quote.totalInCents)}
      </Button>
    </div>
  );
}
