import { describe, expect, it } from '@jest/globals';

import { customerProps } from '../../../../test/builders/checkout.builders';

import { Customer } from './customer.entity';

describe('Customer', () => {
  it('normalizes email, name, phone and document', () => {
    const customer = Customer.create(
      customerProps({
        email: '  Ana.Perez@Example.COM ',
        fullName: ' Ana   María  Pérez ',
        phone: '+57 (300) 123-4567',
        legalIdType: 'CC',
        legalId: '1.020.304.050'
      })
    )._unsafeUnwrap();

    expect(customer).toMatchObject({
      email: 'ana.perez@example.com',
      fullName: 'Ana María Pérez',
      phone: '3001234567',
      legalIdType: 'CC',
      legalId: '1020304050'
    });
  });

  it.each([
    ['email', { email: 'not-an-email' }],
    ['fullName', { fullName: 'Ana' }],
    ['fullName', { fullName: 'Ana 123' }],
    ['phone', { phone: '6011234567' }],
    ['legalIdType', { legalIdType: 'XX' as never }],
    ['legalId', { legalIdType: 'CC' as const, legalId: '12AB' }],
    ['legalId', { legalIdType: 'NIT' as const, legalId: '12345' }],
    ['legalId', { legalIdType: 'TI' as const, legalId: '123456' }]
  ])('rejects an invalid %s', (field, overrides) => {
    expect(Customer.create(customerProps(overrides))._unsafeUnwrapErr()).toMatchObject({
      code: 'INVALID_CUSTOMER',
      field
    });
  });

  it.each([
    ['CE', 'AB12345'],
    ['PP', 'pa123456'],
    ['NIT', '900123456'],
    ['TI', '1002003004']
  ] as const)('accepts a %s document', (legalIdType, legalId) => {
    expect(Customer.create(customerProps({ legalIdType, legalId })).isOk()).toBe(true);
  });
});
