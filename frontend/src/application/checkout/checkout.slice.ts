import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { CustomerDetails, DeliveryDetails } from '@/domain/checkout/checkout-details';
import type { CardToken } from '@/domain/checkout/transaction';

/** What the app keeps about the card: the gateway token and display data, never number or CVC */
export interface SavedCard extends CardToken {
  readonly holder: string;
  readonly expiry: string;
  readonly installments: number;
}

export type SubmissionPhase = 'idle' | 'submitting' | 'submitted';

export interface CheckoutState {
  readonly productId: string | null;
  readonly quantity: number;
  readonly customer: CustomerDetails | null;
  readonly customerId: string | null;
  readonly delivery: DeliveryDetails | null;
  readonly card: SavedCard | null;
  /** One key per payment attempt: retries and refreshes reuse it, so nothing is charged twice */
  readonly idempotencyKey: string | null;
  readonly transactionId: string | null;
  readonly submission: SubmissionPhase;
}

export const initialCheckoutState: CheckoutState = {
  productId: null,
  quantity: 1,
  customer: null,
  customerId: null,
  delivery: null,
  card: null,
  idempotencyKey: null,
  transactionId: null,
  submission: 'idle'
};

const withoutAttempt = {
  card: null,
  idempotencyKey: null,
  transactionId: null,
  submission: 'idle' as const
};

/** Checkout flow (Flux): every step is an action, and the state survives a refresh */
export const checkoutSlice = createSlice({
  name: 'checkout',
  initialState: initialCheckoutState,
  reducers: {
    /** Step 1 → 2. Customer and delivery data are kept for convenience; the payment is new */
    checkoutStarted: (state, action: PayloadAction<{ productId: string; quantity: number }>) => ({
      ...state,
      ...withoutAttempt,
      productId: action.payload.productId,
      quantity: action.payload.quantity
    }),
    /** Step 2 → 3: customer registered and card tokenized */
    detailsSaved: (
      state,
      action: PayloadAction<{
        customer: CustomerDetails;
        customerId: string;
        delivery: DeliveryDetails;
        card: SavedCard;
      }>
    ) => ({ ...state, ...withoutAttempt, ...action.payload }),
    /** Persisted before the request leaves, so a refresh mid-payment can recover it */
    paymentRequested: (state, action: PayloadAction<{ idempotencyKey: string }>) => ({
      ...state,
      idempotencyKey: action.payload.idempotencyKey,
      submission: 'submitting'
    }),
    paymentRegistered: (state, action: PayloadAction<{ transactionId: string }>) => ({
      ...state,
      transactionId: action.payload.transactionId,
      submission: 'submitted'
    }),
    /** The request did not get through (network): same key, so retrying is safe */
    paymentInterrupted: (state) => ({ ...state, submission: 'idle' }),
    /** The API refused this attempt (e.g. the total changed): next try is a new attempt */
    paymentAttemptDiscarded: (state) => ({ ...state, idempotencyKey: null, submission: 'idle' }),
    /** After a decline the card must be entered again (tokens are single-attempt) */
    cardDiscarded: (state) => ({ ...state, ...withoutAttempt }),
    checkoutReset: () => initialCheckoutState
  },
  selectors: {
    selectCheckout: (state) => state,
    selectCheckoutProductId: (state) => state.productId,
    selectCheckoutQuantity: (state) => state.quantity,
    selectIsReadyForSummary: (state) =>
      state.productId !== null &&
      state.customerId !== null &&
      state.delivery !== null &&
      state.card !== null
  }
});

export const {
  checkoutStarted,
  detailsSaved,
  paymentRequested,
  paymentRegistered,
  paymentInterrupted,
  paymentAttemptDiscarded,
  cardDiscarded,
  checkoutReset
} = checkoutSlice.actions;

export const {
  selectCheckout,
  selectCheckoutProductId,
  selectCheckoutQuantity,
  selectIsReadyForSummary
} = checkoutSlice.selectors;
