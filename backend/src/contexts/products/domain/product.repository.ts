import type { UnexpectedError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';

import type { Product } from './product.entity';

/** Outbound port: how the domain reads products, whatever the storage is. */
export interface ProductRepository {
  findAll(): ResultAsync<Product[], UnexpectedError>;
  findById(id: string): ResultAsync<Product | null, UnexpectedError>;
}

export const PRODUCT_REPOSITORY = Symbol('ProductRepository');
