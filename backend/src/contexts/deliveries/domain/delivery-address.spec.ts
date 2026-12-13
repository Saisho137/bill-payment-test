import { describe, expect, it } from '@jest/globals';

import { createDeliveryAddress } from './delivery-address';

const valid = {
  recipientName: ' Ana  Pérez ',
  phone: '+57 300 123 4567',
  addressLine: 'Calle 10 # 43-12',
  city: 'Medellín',
  region: 'Antioquia'
};

describe('createDeliveryAddress', () => {
  it('normalizes the address', () => {
    expect(createDeliveryAddress({ ...valid, postalCode: ' 050021 ' })._unsafeUnwrap()).toEqual({
      recipientName: 'Ana Pérez',
      phone: '3001234567',
      addressLine: 'Calle 10 # 43-12',
      city: 'Medellín',
      region: 'Antioquia',
      postalCode: '050021'
    });
  });

  it('treats a missing postal code as null', () => {
    expect(createDeliveryAddress(valid)._unsafeUnwrap().postalCode).toBeNull();
  });

  it.each([
    ['recipientName', { recipientName: 'A' }],
    ['phone', { phone: '123' }],
    ['addressLine', { addressLine: 'x' }],
    ['city', { city: 'M' }],
    ['region', { region: 'Texas' }],
    ['postalCode', { postalCode: '123' }]
  ])('rejects an invalid %s', (field, overrides) => {
    expect(createDeliveryAddress({ ...valid, ...overrides })._unsafeUnwrapErr()).toMatchObject({
      code: 'INVALID_DELIVERY_ADDRESS',
      field
    });
  });
});
