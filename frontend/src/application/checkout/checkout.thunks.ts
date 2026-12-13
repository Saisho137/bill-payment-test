import { createAsyncThunk } from '@reduxjs/toolkit';

import { parseExpiry } from '@/domain/card/card-expiry';
import {
  type CheckoutDetailsForm,
  type FieldErrors,
  normalizeLegalId,
  normalizePhone,
  validateCheckoutDetails
} from '@/domain/checkout/checkout-details';
import type { Transaction } from '@/domain/checkout/transaction';
import { checkoutApi } from '@/infrastructure/api/checkout.api';
import { type Problem, toProblem } from '@/infrastructure/api/problem';
import { type CardTokenizer, TokenizationError } from '@/infrastructure/gateway/card-tokenizer';

import type { RootState } from '../root-reducer';

import {
  detailsSaved,
  paymentAttemptDiscarded,
  paymentInterrupted,
  paymentRegistered,
  paymentRequested
} from './checkout.slice';

export interface ThunkExtra {
  readonly cardTokenizer: CardTokenizer;
  readonly newIdempotencyKey: () => string;
  readonly today: () => Date;
}

interface ThunkConfig<Rejected> {
  state: RootState;
  extra: ThunkExtra;
  rejectValue: Rejected;
}

export interface DetailsRejection {
  readonly fieldErrors?: FieldErrors;
  readonly message?: string;
}

/**
 * Step 2 → 3: validates the form, registers the customer and tokenizes the card in parallel.
 * Only the token leaves this function: the card number and CVC are dropped here.
 */
export const submitCheckoutDetails = createAsyncThunk<
  void,
  CheckoutDetailsForm,
  ThunkConfig<DetailsRejection>
>('checkout/submitDetails', async (form, { dispatch, extra, rejectWithValue }) => {
  const fieldErrors = validateCheckoutDetails(form, extra.today());
  if (Object.keys(fieldErrors).length > 0) {
    return rejectWithValue({ fieldErrors });
  }
  const expiry = parseExpiry(form.card.expiry);
  const customer = {
    ...form.customer,
    email: form.customer.email.trim().toLowerCase(),
    fullName: form.customer.fullName.trim(),
    phone: normalizePhone(form.customer.phone),
    legalId: normalizeLegalId(form.customer.legalId)
  };
  const registration = dispatch(checkoutApi.endpoints.registerCustomer.initiate(customer));
  try {
    const [registered, token] = await Promise.all([
      registration.unwrap(),
      extra.cardTokenizer.tokenize({
        number: form.card.number,
        cvc: form.card.cvc,
        expMonth: expiry?.month ?? '',
        expYear: expiry?.year ?? '',
        holder: form.card.holder
      })
    ]);
    dispatch(
      detailsSaved({
        customer,
        customerId: registered.id,
        delivery: { ...form.delivery, postalCode: form.delivery.postalCode.trim() },
        card: {
          ...token,
          holder: form.card.holder.trim(),
          expiry: form.card.expiry,
          installments: form.card.installments
        }
      })
    );
  } catch (error) {
    if (error instanceof TokenizationError) {
      return rejectWithValue({ fieldErrors: { cardNumber: error.message } });
    }
    const problem = toProblem(error as Parameters<typeof toProblem>[0]);
    return rejectWithValue({
      message:
        problem.code === 'INVALID_CUSTOMER'
          ? 'Revisa tus datos personales: alguno no es válido.'
          : 'No pudimos guardar tus datos. Inténtalo de nuevo.'
    });
  } finally {
    registration.reset();
  }
});

export interface PaymentRejection extends Problem {
  /** The attempt cannot be retried as is (new data or a new key is needed) */
  readonly discarded: boolean;
}

/** Errors after which repeating the very same request makes no sense */
const DISCARDING_CODES = new Set([
  'QUOTE_CHANGED',
  'OUT_OF_STOCK',
  'IDEMPOTENCY_KEY_REUSED',
  'PRODUCT_NOT_FOUND'
]);

/**
 * Step 3 → 4: pays with an idempotency key that is persisted *before* the request, so a
 * double click, a retry or a refresh mid-request can never create a second charge.
 */
export const payCheckout = createAsyncThunk<
  Transaction,
  { acceptanceToken: string; personalAuthToken: string; expectedTotalInCents: number },
  ThunkConfig<PaymentRejection>
>('checkout/pay', async (consent, { dispatch, getState, extra, rejectWithValue }) => {
  const checkout = getState().checkout;
  const { productId, customerId, customer, delivery, card } = checkout;
  if (!productId || !customerId || !customer || !delivery || !card) {
    return rejectWithValue({
      status: 0,
      code: 'INCOMPLETE_CHECKOUT',
      detail: 'Faltan datos del pago',
      discarded: true
    });
  }
  const idempotencyKey = checkout.idempotencyKey ?? extra.newIdempotencyKey();
  dispatch(paymentRequested({ idempotencyKey }));
  const request = dispatch(
    checkoutApi.endpoints.createTransaction.initiate({
      idempotencyKey,
      body: {
        productId,
        quantity: checkout.quantity,
        customerId,
        delivery: {
          recipientName: customer.fullName,
          phone: customer.phone,
          addressLine: delivery.addressLine,
          city: delivery.city,
          region: delivery.region,
          ...(delivery.postalCode ? { postalCode: delivery.postalCode } : {})
        },
        payment: {
          cardToken: card.token,
          brand: card.brand,
          lastFour: card.lastFour,
          installments: card.installments
        },
        ...consent
      }
    })
  );
  try {
    const transaction = await request.unwrap();
    dispatch(paymentRegistered({ transactionId: transaction.id }));
    return transaction;
  } catch (error) {
    const problem = toProblem(error as Parameters<typeof toProblem>[0]);
    if (problem.code === 'REQUEST_IN_PROGRESS') {
      // The first request is still running: find it instead of failing
      const found = await dispatch(recoverPayment())
        .unwrap()
        .catch(() => null);
      if (found) {
        return found;
      }
    }
    const discarded = DISCARDING_CODES.has(problem.code);
    dispatch(discarded ? paymentAttemptDiscarded() : paymentInterrupted());
    return rejectWithValue({ ...problem, discarded });
  } finally {
    request.reset();
  }
});

/**
 * After a refresh in the middle of a payment: was the request registered? If so, continue
 * with that transaction; if not (404), the same key can be used to try again safely.
 */
export const recoverPayment = createAsyncThunk<Transaction | null, void, ThunkConfig<Problem>>(
  'checkout/recoverPayment',
  async (_arg, { dispatch, getState, rejectWithValue }) => {
    const { idempotencyKey } = getState().checkout;
    if (!idempotencyKey) {
      return null;
    }
    const lookup = dispatch(
      checkoutApi.endpoints.findTransactionByKey.initiate(idempotencyKey, { forceRefetch: true })
    );
    try {
      const transaction = await lookup.unwrap();
      dispatch(paymentRegistered({ transactionId: transaction.id }));
      return transaction;
    } catch (error) {
      const problem = toProblem(error as Parameters<typeof toProblem>[0]);
      if (problem.status === 404) {
        dispatch(paymentInterrupted());
        return null;
      }
      return rejectWithValue(problem);
    } finally {
      lookup.unsubscribe();
    }
  }
);
