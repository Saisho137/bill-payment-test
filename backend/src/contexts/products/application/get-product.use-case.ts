import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { err, ok, type ResultAsync } from '../../../shared/domain/result';
import type { Product } from '../domain/product.entity';
import { ProductNotFoundError } from '../domain/product.errors';
import type { ProductRepository } from '../domain/product.repository';

export type GetProductError = ProductNotFoundError | UnexpectedError;

export class GetProductUseCase implements UseCase<string, Product, GetProductError> {
  constructor(private readonly products: ProductRepository) {}

  execute(productId: string): ResultAsync<Product, GetProductError> {
    return this.products
      .findById(productId)
      .andThen((product) => (product ? ok(product) : err(new ProductNotFoundError(productId))));
  }
}
