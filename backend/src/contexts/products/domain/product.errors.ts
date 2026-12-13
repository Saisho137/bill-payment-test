import { DomainError } from '../../../shared/domain/domain-error';

export class ProductNotFoundError extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'PRODUCT_NOT_FOUND';

  constructor(productId: string) {
    super(`Product ${productId} was not found`, { productId });
  }
}

export class InvalidProductError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_PRODUCT';

  constructor(reason: string) {
    super(`Invalid product: ${reason}`);
  }
}
