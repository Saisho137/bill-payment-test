import { describe, expect, it } from '@jest/globals';

import { createPaymentDetails } from './payment-details';

const valid = {
  cardToken: 'tok_test_12345_abcdef',
  brand: 'VISA',
  lastFour: '4242',
  installments: 1
};

describe('createPaymentDetails', () => {
  it('accepts a Visa or Mastercard token', () => {
    expect(createPaymentDetails(valid)._unsafeUnwrap()).toEqual(valid);
    expect(createPaymentDetails({ ...valid, brand: 'MASTERCARD' }).isOk()).toBe(true);
  });

  it.each([
    ['cardToken', { cardToken: '4242424242424242' }],
    ['brand', { brand: 'AMEX' }],
    ['lastFour', { lastFour: '42a2' }],
    ['installments', { installments: 0 }],
    ['installments', { installments: 37 }],
    ['installments', { installments: 1.5 }]
  ])('rejects an invalid %s', (field, overrides) => {
    expect(createPaymentDetails({ ...valid, ...overrides })._unsafeUnwrapErr()).toMatchObject({
      code: 'INVALID_PAYMENT_DETAILS',
      field
    });
  });
});
