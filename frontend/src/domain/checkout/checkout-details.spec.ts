import { describe, expect, it } from '@jest/globals';

import { validForm } from '../../../test/checkout.fixtures';

import { normalizeLegalId, normalizePhone, validateCheckoutDetails } from './checkout-details';
import { isFinal } from './transaction';

const today = new Date('2026-12-13T10:00:00Z');

describe('validateCheckoutDetails', () => {
  it('accepts a complete form', () => {
    expect(validateCheckoutDetails(validForm(), today)).toEqual({});
  });

  it('reports every invalid field with a message for the customer', () => {
    const form = validForm();
    const errors = validateCheckoutDetails(
      {
        customer: {
          ...form.customer,
          email: 'x',
          fullName: 'Ana',
          phone: '601',
          legalIdType: 'NIT',
          legalId: '12'
        },
        delivery: { addressLine: 'x', city: '', region: 'Texas', postalCode: '12' },
        card: { number: '1234', holder: '', expiry: '01/20', cvc: '1', installments: 1 }
      },
      today
    );

    expect(Object.keys(errors).sort()).toEqual(
      [
        'addressLine',
        'cardCvc',
        'cardExpiry',
        'cardHolder',
        'cardNumber',
        'city',
        'email',
        'fullName',
        'legalId',
        'phone',
        'postalCode',
        'region'
      ].sort()
    );
    expect(errors['cardNumber']).toContain('Visa y Mastercard');
  });

  it('accepts a 6-digit postal code', () => {
    const form = validForm();

    expect(
      validateCheckoutDetails(
        { ...form, delivery: { ...form.delivery, postalCode: '050021' } },
        today
      )
    ).toEqual({});
  });
});

describe('normalizers and status', () => {
  it('normalizes phones and documents like the API', () => {
    expect(normalizePhone('+57 (300) 123-4567')).toBe('3001234567');
    expect(normalizeLegalId('ab 12.34-5')).toBe('AB12345');
  });

  it('knows final statuses', () => {
    expect(isFinal('PENDING')).toBe(false);
    expect(isFinal('DECLINED')).toBe(true);
  });
});
