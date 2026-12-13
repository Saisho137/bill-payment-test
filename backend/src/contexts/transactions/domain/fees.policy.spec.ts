import { describe, expect, it } from '@jest/globals';

import { aProduct } from '../../../../test/builders/product.builder';

import { FeesPolicy } from './fees.policy';
import { InsufficientStockError, InvalidQuantityError } from './transaction.errors';

describe('FeesPolicy', () => {
  const fees = new FeesPolicy(350_000, 900_000);

  it('adds the base fee and the delivery fee to the product amount', () => {
    const product = aProduct({ priceInCents: 11_990_000, stock: 10, reserved: 0 });

    expect(fees.quote(product, 2)._unsafeUnwrap()).toEqual({
      productId: product.id,
      quantity: 2,
      unitPriceInCents: 11_990_000,
      productAmountInCents: 23_980_000,
      baseFeeInCents: 350_000,
      deliveryFeeInCents: 900_000,
      totalInCents: 25_230_000,
      currency: 'COP'
    });
  });

  it.each([0, 6, 1.5, -1])('rejects quantity %p', (quantity) => {
    expect(fees.quote(aProduct(), quantity)._unsafeUnwrapErr()).toBeInstanceOf(
      InvalidQuantityError
    );
  });

  it('rejects more units than available', () => {
    const error = fees.quote(aProduct({ stock: 3, reserved: 2 }), 2)._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(error.details).toMatchObject({ available: 1 });
  });
});
