import type { Product } from '../../src/contexts/products/domain/product.entity';
import type { ProductRepository } from '../../src/contexts/products/domain/product.repository';
import { UnexpectedError } from '../../src/shared/domain/domain-error';
import { errAsync, okAsync, type ResultAsync } from '../../src/shared/domain/result';

/** Test double of the outbound port: no database, deterministic, can simulate an outage */
export class InMemoryProductRepository implements ProductRepository {
  private failing = false;

  constructor(private readonly products: Product[] = []) {}

  simulateOutage(): this {
    this.failing = true;
    return this;
  }

  findAll(): ResultAsync<Product[], UnexpectedError> {
    return this.failing ? errAsync(this.outage()) : okAsync([...this.products]);
  }

  findById(id: string): ResultAsync<Product | null, UnexpectedError> {
    return this.failing
      ? errAsync(this.outage())
      : okAsync(this.products.find((product) => product.id === id) ?? null);
  }

  private outage(): UnexpectedError {
    return new UnexpectedError('database down', new Error('ECONNREFUSED'));
  }
}
