import { describe, expect, it } from '@jest/globals';

import {
  cardDiscarded,
  checkoutReset,
  checkoutSlice,
  checkoutStarted,
  detailsSaved,
  initialCheckoutState,
  paymentAttemptDiscarded,
  paymentInterrupted,
  paymentRegistered,
  paymentRequested,
  selectCheckoutProductId,
  selectCheckoutQuantity,
  selectIsReadyForSummary
} from './checkout.slice';

const reduce = checkoutSlice.reducer;
const customer = {
  email: 'ana@example.com',
  fullName: 'Ana Pérez',
  phone: '3001234567',
  legalIdType: 'CC' as const,
  legalId: '1020304050'
};
const delivery = {
  addressLine: 'Calle 10 # 43-12',
  city: 'Medellín',
  region: 'Antioquia',
  postalCode: ''
};
const card = {
  token: 'tok_1',
  brand: 'VISA' as const,
  lastFour: '4242',
  holder: 'ANA',
  expiry: '12/29',
  installments: 1
};

const withDetails = () =>
  reduce(
    reduce(undefined, checkoutStarted({ productId: 'p-1', quantity: 2 })),
    detailsSaved({ customer, customerId: 'c-1', delivery, card })
  );

describe('checkout slice', () => {
  it('starts empty', () => {
    expect(reduce(undefined, { type: 'init' })).toEqual(initialCheckoutState);
  });

  it('records the product and quantity chosen on the product page', () => {
    const state = reduce(undefined, checkoutStarted({ productId: 'p-1', quantity: 3 }));

    expect(selectCheckoutProductId({ checkout: state })).toBe('p-1');
    expect(selectCheckoutQuantity({ checkout: state })).toBe(3);
    expect(selectIsReadyForSummary({ checkout: state })).toBe(false);
  });

  it('is ready for the summary once details are saved', () => {
    expect(selectIsReadyForSummary({ checkout: withDetails() })).toBe(true);
  });

  it('keeps customer and delivery but starts a new payment attempt when the checkout restarts', () => {
    const paying = reduce(withDetails(), paymentRequested({ idempotencyKey: 'k-1' }));

    const restarted = reduce(paying, checkoutStarted({ productId: 'p-2', quantity: 1 }));

    expect(restarted).toMatchObject({
      productId: 'p-2',
      customer,
      delivery,
      card: null,
      idempotencyKey: null,
      submission: 'idle'
    });
  });

  it('tracks the payment lifecycle', () => {
    const requested = reduce(withDetails(), paymentRequested({ idempotencyKey: 'k-1' }));
    expect(requested).toMatchObject({ idempotencyKey: 'k-1', submission: 'submitting' });

    expect(reduce(requested, paymentInterrupted())).toMatchObject({
      idempotencyKey: 'k-1',
      submission: 'idle'
    });
    expect(reduce(requested, paymentAttemptDiscarded())).toMatchObject({
      idempotencyKey: null,
      submission: 'idle'
    });
    expect(reduce(requested, paymentRegistered({ transactionId: 't-1' }))).toMatchObject({
      transactionId: 't-1',
      submission: 'submitted'
    });
  });

  it('drops the card after a decline and everything on reset', () => {
    const registered = reduce(withDetails(), paymentRegistered({ transactionId: 't-1' }));

    expect(reduce(registered, cardDiscarded())).toMatchObject({
      card: null,
      transactionId: null,
      customerId: 'c-1'
    });
    expect(reduce(registered, checkoutReset())).toEqual(initialCheckoutState);
  });
});
