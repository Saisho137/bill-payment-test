import { describe, expect, it } from '@jest/globals';

import { aProduct } from '../../../../test/builders/product.builder';
import { InMemoryProductRepository } from '../../../../test/fakes/in-memory-product.repository';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import { ProductNotFoundError } from '../domain/product.errors';

import { GetProductUseCase } from './get-product.use-case';

describe('GetProductUseCase', () => {
  const product = aProduct();

  it('returns the product', async () => {
    const useCase = new GetProductUseCase(new InMemoryProductRepository([product]));

    expect((await useCase.execute(product.id))._unsafeUnwrap()).toBe(product);
  });

  it('fails with ProductNotFoundError when it does not exist', async () => {
    const useCase = new GetProductUseCase(new InMemoryProductRepository([]));

    const error = (await useCase.execute('missing-id'))._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(ProductNotFoundError);
    expect(error).toMatchObject({
      kind: 'NOT_FOUND',
      code: 'PRODUCT_NOT_FOUND',
      details: { productId: 'missing-id' }
    });
  });

  it('propagates storage failures', async () => {
    const useCase = new GetProductUseCase(new InMemoryProductRepository().simulateOutage());

    expect((await useCase.execute(product.id))._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
  });
});
