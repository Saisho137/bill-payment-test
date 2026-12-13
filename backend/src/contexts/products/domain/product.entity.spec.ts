import { describe, expect, it } from '@jest/globals';

import { productProps } from '../../../../test/builders/product.builder';

import { Product } from './product.entity';
import { InvalidProductError } from './product.errors';

describe('Product', () => {
  it('exposes its data and the units available to buy', () => {
    const product = Product.create(productProps({ stock: 10, reserved: 3 }))._unsafeUnwrap();

    expect(product).toMatchObject({
      id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      sku: 'AUD-AURA-01',
      name: 'Audífonos inalámbricos Aura',
      description: 'Cancelación activa de ruido',
      imagePath: '/images/products/aud-aura-01',
      priceInCents: 349_900_00,
      currency: 'COP',
      stock: 10,
      reserved: 3,
      availableUnits: 7,
      isSoldOut: false
    });
  });

  it('is sold out when every unit is reserved or sold', () => {
    expect(Product.create(productProps({ stock: 2, reserved: 2 }))._unsafeUnwrap().isSoldOut).toBe(
      true
    );
  });

  it.each([
    ['a zero price', { priceInCents: 0 }, 'price'],
    ['a fractional price', { priceInCents: 10.5 }, 'price'],
    ['a non ISO currency', { currency: 'pesos' }, 'currency'],
    ['negative stock', { stock: -1 }, 'stock'],
    ['fractional stock', { stock: 1.5 }, 'stock'],
    ['negative reservations', { reserved: -1 }, 'reserved'],
    ['more reserved than stock', { stock: 1, reserved: 2 }, 'reserved']
  ])('rejects %s', (_case, overrides, reason) => {
    const error = Product.create(productProps(overrides))._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(InvalidProductError);
    expect(error).toMatchObject({ kind: 'VALIDATION', code: 'INVALID_PRODUCT' });
    expect(error.message).toContain(reason);
  });

  it.each([
    [1, true],
    [8, true],
    [9, false],
    [0, false],
    [-1, false],
    [1.5, false]
  ])('canFulfill(%p) with 8 available units is %p', (quantity, expected) => {
    const product = Product.create(productProps({ stock: 10, reserved: 2 }))._unsafeUnwrap();

    expect(product.canFulfill(quantity)).toBe(expected);
  });
});
