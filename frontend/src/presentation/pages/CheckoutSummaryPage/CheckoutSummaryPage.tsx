import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';

import { selectCheckout, selectIsReadyForSummary } from '@/application/checkout/checkout.slice';
import { payCheckout, recoverPayment } from '@/application/checkout/checkout.thunks';
import { useAppDispatch, useAppSelector } from '@/application/hooks';
import { useGetProductsQuery } from '@/infrastructure/api/catalog.api';
import { useGetAcceptanceTokensQuery, useGetQuoteQuery } from '@/infrastructure/api/checkout.api';
import { Spinner } from '@/shared/ui/atoms/Spinner';
import { Alert } from '@/shared/ui/molecules/Alert';
import { Dialog } from '@/shared/ui/organisms/Dialog';

import { paymentProblemMessage } from '../../checkout/messages';
import { PaymentSummary } from '../../components/organisms/PaymentSummary';
import { CatalogPage } from '../CatalogPage';

const RECOVERY_FAILED =
  'No pudimos confirmar si tu pago se registró. Puedes intentarlo de nuevo: no se te cobrará dos veces.';

/** Step 3: summary in a backdrop (bottom sheet) over the product page, then pay */
export function CheckoutSummaryPage() {
  const { productId = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const checkout = useAppSelector(selectCheckout);
  const ready = useAppSelector(selectIsReadyForSummary) && checkout.productId === productId;
  const { data: products } = useGetProductsQuery();
  const quote = useGetQuoteQuery({ productId, quantity: checkout.quantity }, { skip: !ready });
  // Consent tokens are single-use: always fresh for this screen
  const acceptance = useGetAcceptanceTokensQuery(undefined, {
    skip: !ready,
    refetchOnMountOrArgChange: true
  });
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Persisted before the request left: the tab was refreshed or closed in the middle of paying
  const interrupted = checkout.submission === 'submitting' && checkout.idempotencyKey !== null;

  // Find out whether that payment was registered, even when the card and personal data are gone
  // (they live in sessionStorage, so reopening the tab loses them): a registered payment must
  // lead to its status, never to a form that would start a second one.
  useEffect(() => {
    if (!interrupted) {
      return;
    }
    void dispatch(recoverPayment()).then((result) => {
      if (recoverPayment.rejected.match(result)) {
        setError(RECOVERY_FAILED);
      }
    });
    // Only on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (checkout.transactionId) {
    return <Navigate to={`/checkout/status/${checkout.transactionId}`} replace />;
  }
  if (!ready && interrupted) {
    return (
      <>
        <CatalogPage />
        <Dialog variant='sheet' title='Resumen de tu pago' onClose={() => void navigate('/')}>
          <Spinner label='Verificando tu pago' />
        </Dialog>
      </>
    );
  }
  if (!ready) {
    return (
      <Navigate to={checkout.productId ? `/checkout/${checkout.productId}/details` : '/'} replace />
    );
  }

  const handlePay = async (consent: { acceptanceToken: string; personalAuthToken: string }) => {
    if (!quote.data) {
      return;
    }
    setPaying(true);
    setError(null);
    const result = await dispatch(
      payCheckout({ ...consent, expectedTotalInCents: quote.data.totalInCents })
    );
    setPaying(false);
    if (payCheckout.fulfilled.match(result)) {
      void navigate(`/checkout/status/${result.payload.id}`);
      return;
    }
    if (result.payload) {
      setError(paymentProblemMessage(result.payload));
      if (result.payload.code === 'QUOTE_CHANGED') {
        void quote.refetch();
      }
    }
    void acceptance.refetch();
  };

  const product = products?.find((candidate) => candidate.id === productId);
  const { delivery, card } = checkout;
  return (
    <>
      <CatalogPage />
      <Dialog
        variant='sheet'
        title='Resumen de tu pago'
        description='Revisa los valores antes de pagar'
        onClose={() => void navigate('/')}
      >
        {quote.isError ? (
          <Alert tone='error'>No pudimos calcular el total. Cierra y vuelve a intentarlo.</Alert>
        ) : !quote.data || !delivery || !card ? (
          <Spinner label='Calculando el total' />
        ) : (
          <PaymentSummary
            productName={product?.name ?? 'Producto'}
            quote={quote.data}
            delivery={delivery}
            card={card}
            acceptance={acceptance.data}
            paying={paying || checkout.submission === 'submitting'}
            error={error}
            onPay={(consent) => void handlePay(consent)}
            onEdit={() => void navigate(`/checkout/${productId}/details`)}
          />
        )}
      </Dialog>
    </>
  );
}
