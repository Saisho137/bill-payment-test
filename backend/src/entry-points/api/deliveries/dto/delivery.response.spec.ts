import { describe, expect, it } from '@jest/globals';

import { aDelivery, anAddress } from '../../../../../test/builders/checkout.builders';

import { DeliveryResponse } from './delivery.response';

const recipientOf = (recipientName: string): string =>
  DeliveryResponse.from(aDelivery({ address: { ...anAddress(), recipientName } })).recipient;

describe('DeliveryResponse', () => {
  it('shows the first name and the initial of the second one', () => {
    expect(recipientOf('Ana Pérez')).toBe('Ana P.');
  });

  it('ignores repeated and surrounding whitespace', () => {
    expect(recipientOf('  Ana  Pérez ')).toBe('Ana P.');
  });

  it('shows a single name as is', () => {
    expect(recipientOf('Ana')).toBe('Ana');
  });
});
