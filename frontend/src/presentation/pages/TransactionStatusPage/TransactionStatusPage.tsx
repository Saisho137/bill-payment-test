import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { cardDiscarded, checkoutReset } from '@/application/checkout/checkout.slice';
import { useAppDispatch } from '@/application/hooks';
import { isFinal } from '@/domain/checkout/transaction';
import { baseApi } from '@/infrastructure/api/base-api';
import { useGetProductsQuery } from '@/infrastructure/api/catalog.api';
import { checkoutApi, useGetTransactionQuery } from '@/infrastructure/api/checkout.api';
import { Button } from '@/shared/ui/atoms/Button';
import { Spinner } from '@/shared/ui/atoms/Spinner';
import { VisuallyHidden } from '@/shared/ui/atoms/VisuallyHidden';
import { StatusMessage } from '@/shared/ui/molecules/StatusMessage';

import { TransactionResult } from '../../components/organisms/TransactionResult';

import styles from './TransactionStatusPage.module.css';

const SLOW_AFTER_MS = 45_000;
export const REDIRECT_SECONDS = 10;

/** Stepped backoff: frequent checks first (results usually take seconds), then every 5 s */
const pollInterval = (elapsedMs: number): number => {
  if (elapsedMs < 6_000) {
    return 1_500;
  }
  return elapsedMs < 20_000 ? 3_000 : 5_000;
};

/** Step 4 → 5: polls until the payment is final, then goes back to the updated catalog */
export function TransactionStatusPage() {
  const { transactionId = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [startedAt] = useState(() => Date.now());
  const [stayHere, setStayHere] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);
  const { data: products } = useGetProductsQuery();
  const [elapsed, setElapsed] = useState(0);
  // Reads the cached result (no extra request) to stop polling as soon as it is final
  const cached = checkoutApi.endpoints.getTransaction.useQueryState(transactionId);
  const final = cached.data ? isFinal(cached.data.status) : false;
  // Nothing to show and the lookup failed (e.g. 404): polling again would not change that
  const notFound = cached.isError && !cached.data;
  const stopped = final || notFound;
  const { data: transaction, isError } = useGetTransactionQuery(transactionId, {
    pollingInterval: stopped ? 0 : pollInterval(elapsed),
    skipPollingIfUnfocused: false
  });
  const approved = transaction?.status === 'APPROVED';
  const redirecting = approved && !stayHere;

  // Tracks how long we have been waiting (drives the backoff and the "slow" notice)
  useEffect(() => {
    if (stopped) {
      return;
    }
    const timer = setInterval(() => setElapsed(Date.now() - startedAt), 1_000);
    return () => clearInterval(timer);
  }, [stopped, startedAt]);

  const backToStore = useCallback(() => {
    dispatch(checkoutReset());
    // The purchase changed the stock: the catalog must be fetched again
    dispatch(baseApi.util.invalidateTags([{ type: 'Product', id: 'LIST' }]));
    void navigate('/');
  }, [dispatch, navigate]);

  // Approved: back to the store automatically, unless the user chooses to stay
  useEffect(() => {
    if (!redirecting) {
      return;
    }
    const timer = setInterval(() => setSecondsLeft((seconds) => seconds - 1), 1_000);
    return () => clearInterval(timer);
  }, [redirecting]);

  useEffect(() => {
    if (redirecting && secondsLeft <= 0) {
      backToStore();
    }
  }, [backToStore, redirecting, secondsLeft]);

  const retryWithAnotherCard = () => {
    if (!transaction) {
      return;
    }
    dispatch(cardDiscarded());
    dispatch(baseApi.util.invalidateTags([{ type: 'Product', id: 'LIST' }]));
    void navigate(`/checkout/${transaction.productId}/details`);
  };

  // A failed poll after the first result keeps showing that result (the next poll may succeed)
  if (isError && !transaction) {
    return (
      <StatusMessage
        tone='error'
        icon='alert'
        title='No encontramos esta transacción'
        action={<Button onClick={backToStore}>Volver a la tienda</Button>}
      >
        Si acabas de pagar, revisa tu conexión y vuelve a abrir la página.
      </StatusMessage>
    );
  }
  if (!transaction) {
    return (
      <div className={styles.loading}>
        <Spinner label='Consultando el pago' />
      </div>
    );
  }

  const productName = products?.find((product) => product.id === transaction.productId)?.name;
  return (
    <section className={styles.page}>
      <TransactionResult
        transaction={transaction}
        productName={productName}
        slow={elapsed > SLOW_AFTER_MS}
        actions={
          final ? (
            <>
              {transaction.status === 'APPROVED' ? null : (
                <Button size='lg' fullWidth onClick={retryWithAnotherCard}>
                  Intentar con otra tarjeta
                </Button>
              )}
              <Button
                size='lg'
                fullWidth
                variant={transaction.status === 'APPROVED' ? 'primary' : 'secondary'}
                onClick={backToStore}
              >
                Volver a la tienda
              </Button>
              {redirecting ? (
                // No live region: a number changing every second would be read out every second.
                // Screen readers get one stable sentence; the ticking number is visual only.
                <p className={styles.countdown}>
                  <span aria-hidden='true'>
                    Te llevaremos a la tienda en {Math.max(0, secondsLeft)} s.
                  </span>
                  <VisuallyHidden>
                    Te llevaremos a la tienda en {REDIRECT_SECONDS} segundos.
                  </VisuallyHidden>{' '}
                  <button type='button' className={styles.stay} onClick={() => setStayHere(true)}>
                    Quedarme aquí
                  </button>
                </p>
              ) : null}
            </>
          ) : null
        }
      />
    </section>
  );
}
