import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';
import type { Product } from '../domain/product.entity';
import type { ProductRepository } from '../domain/product.repository';

export class ListProductsUseCase implements UseCase<void, Product[], UnexpectedError> {
  constructor(private readonly products: ProductRepository) {}

  execute(): ResultAsync<Product[], UnexpectedError> {
    return this.products.findAll();
  }
}
