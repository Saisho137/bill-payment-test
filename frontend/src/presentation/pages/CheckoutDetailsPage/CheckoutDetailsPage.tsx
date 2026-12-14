import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { checkoutStarted, selectCheckout } from '@/application/checkout/checkout.slice';
import { submitCheckoutDetails } from '@/application/checkout/checkout.thunks';
import { useAppDispatch, useAppSelector } from '@/application/hooks';
import type { CheckoutDetailsForm as Form, FieldErrors } from '@/domain/checkout/checkout-details';
import { useGetProductsQuery } from '@/infrastructure/api/catalog.api';
import { Dialog } from '@/shared/ui/organisms/Dialog';

import { CheckoutDetailsForm } from '../../components/organisms/CheckoutDetailsForm';
import { CatalogPage } from '../CatalogPage';
import { NotFoundPage } from '../NotFoundPage';

/** Step 2: card and delivery form in a modal over the product page */
export function CheckoutDetailsPage() {
  const { productId = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const checkout = useAppSelector(selectCheckout);
  const { data: products, isError: catalogFailed } = useGetProductsQuery();
  const product = products?.find((candidate) => candidate.id === productId);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Once the catalog is known, an id that is not in it is a broken link, not a checkout
  const unknownProduct = products !== undefined && product === undefined;
  // Without a catalog (API failing) the id cannot be checked: let the API judge it later
  const knownOrUncheckable = product !== undefined || catalogFailed;

  // Opened from a link or after a refresh in another product: start this checkout
  useEffect(() => {
    if (knownOrUncheckable && checkout.productId !== productId) {
      dispatch(checkoutStarted({ productId, quantity: 1 }));
    }
  }, [checkout.productId, dispatch, knownOrUncheckable, productId]);

  const handleSubmit = async (form: Form) => {
    setSubmitting(true);
    setFormError(null);
    const result = await dispatch(submitCheckoutDetails(form));
    setSubmitting(false);
    if (submitCheckoutDetails.fulfilled.match(result)) {
      setErrors({});
      void navigate(`/checkout/${productId}/summary`);
      return;
    }
    if (result.payload?.transactionId) {
      // The previous attempt was charged after all: show it instead of paying again
      void navigate(`/checkout/status/${result.payload.transactionId}`, { replace: true });
      return;
    }
    setErrors(result.payload?.fieldErrors ?? {});
    setFormError(
      result.payload?.message ??
        (result.payload?.fieldErrors
          ? 'Revisa los campos marcados.'
          : 'No pudimos continuar. Inténtalo de nuevo.')
    );
  };

  if (unknownProduct) {
    return <NotFoundPage />;
  }

  const units = checkout.quantity === 1 ? '1 unidad' : `${checkout.quantity} unidades`;
  return (
    <>
      <CatalogPage />
      <Dialog
        title='Paga con tu tarjeta'
        description={product ? `${product.name} · ${units}` : undefined}
        onClose={() => void navigate('/')}
      >
        <CheckoutDetailsForm
          initialCustomer={checkout.customer}
          initialDelivery={checkout.delivery}
          initialHolder={checkout.card?.holder}
          initialInstallments={checkout.card?.installments}
          submitting={submitting}
          errors={errors}
          formError={formError}
          onSubmit={(form) => void handleSubmit(form)}
        />
      </Dialog>
    </>
  );
}
