import { describe, expect, it } from '@jest/globals';

import { aProduct } from '../../../../test/builders/product.builder';
import { InMemoryProductRepository } from '../../../../test/fakes/in-memory-product.repository';
import { UnexpectedError } from '../../../shared/domain/domain-error';

import { ListProductsUseCase } from './list-products.use-case';

describe('ListProductsUseCase', () => {
  it('returns the catalog', async () => {
    const products = [aProduct(), aProduct({ id: '0193a1b2-0000-7000-8000-000000000002' })];

    const result = await new ListProductsUseCase(new InMemoryProductRepository(products)).execute();

    expect(result._unsafeUnwrap()).toEqual(products);
  });

  it('propagates storage failures on the error track', async () => {
    const repository = new InMemoryProductRepository().simulateOutage();

    const result = await new ListProductsUseCase(repository).execute();

    expect(result._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
  });
});
