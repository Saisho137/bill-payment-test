import { createAsyncThunk } from '@reduxjs/toolkit';

import { parseExpiry } from '@/domain/card/card-expiry';
import { type CardTokenizer, TokenizationError } from '@/domain/card/card-tokenizer';
import {
  type CheckoutDetailsForm,
  type FieldErrors,
  normalizeLegalId,
  normalizePhone,
  validateCheckoutDetails
} from '@/domain/checkout/checkout-details';
import type { Transaction } from '@/domain/checkout/transaction';
import type { Problem } from '@/domain/problem/problem';
import { checkoutApi } from '@/infrastructure/api/checkout.api';
import { toProblem } from '@/infrastructure/api/problem';

import type { RootState } from '../root-reducer';

import { loadCheckout } from './checkout.persistence';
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
  /** A previous payment attempt turned out to be registered: show it instead of paying again */
  readonly transactionId?: string;
}

/**
 * After a refresh in the middle of a payment: was the request registered? If so, continue
 * with that transaction; if not (404), the same key can be used to try again safely. Any other
 * failure leaves the answer unknown: the key is kept and the attempt goes back to idle, so the
 * Pay button is usable again and a retry reuses the key (the API deduplicates it).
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
      dispatch(paymentInterrupted());
      return problem.status === 404 ? null : rejectWithValue(problem);
    } finally {
      lookup.unsubscribe();
    }
  }
);

/**
 * Step 2 → 3: validates the form, registers the customer and tokenizes the card in parallel.
 * Only the token leaves this function: the card number and CVC are dropped here.
 */
export const submitCheckoutDetails = createAsyncThunk<
  void,
  CheckoutDetailsForm,
  ThunkConfig<DetailsRejection>
>('checkout/submitDetails', async (form, { dispatch, extra, getState, rejectWithValue }) => {
  const fieldErrors = validateCheckoutDetails(form, extra.today());
  if (Object.keys(fieldErrors).length > 0) {
    return rejectWithValue({ fieldErrors });
  }
  // Saving new details starts a new attempt and drops the current key. A key that is still
  // around may belong to a payment that reached the API (e.g. the tab was closed mid-payment):
  // only a confirmed 404 lets it go, otherwise a second charge would be possible.
  if (getState().checkout.idempotencyKey) {
    const previous = await dispatch(recoverPayment());
    if (recoverPayment.rejected.match(previous)) {
      return rejectWithValue({
        message: 'No pudimos confirmar si tu pago anterior se registró. Inténtalo de nuevo.'
      });
    }
    if (previous.payload) {
      return rejectWithValue({ transactionId: previous.payload.id });
    }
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
      return rejectWithValue(
        error.field ? { fieldErrors: { [error.field]: error.message } } : { message: error.message }
      );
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
 * A tab that was already open keeps its own state in memory, so it cannot see a payment started
 * in another tab. The persisted progress can: if another tab has an unfinished attempt for the
 * same product and quantity, this tab joins it instead of creating a second one.
 */
function keyFromAnotherTab(productId: string, quantity: number): string | null {
  const persisted = loadCheckout();
  return persisted?.productId === productId &&
    persisted.quantity === quantity &&
    persisted.transactionId === null
    ? persisted.idempotencyKey
    : null;
}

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
  const idempotencyKey =
    checkout.idempotencyKey ??
    keyFromAnotherTab(productId, checkout.quantity) ??
    extra.newIdempotencyKey();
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
    // In progress: the first request is still running. Reused: the key was already used with
    // another body (e.g. a fresh consent token after a retry, or a key shared by another tab),
    // so a payment may exist under it. Either way, find it instead of failing or paying again.
    if (problem.code === 'REQUEST_IN_PROGRESS' || problem.code === 'IDEMPOTENCY_KEY_REUSED') {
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
