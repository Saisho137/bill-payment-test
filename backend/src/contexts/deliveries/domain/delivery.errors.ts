import { DomainError } from '../../../shared/domain/domain-error';

export class InvalidDeliveryAddressError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_DELIVERY_ADDRESS';

  constructor(
    readonly field: string,
    reason: string
  ) {
    super(`Invalid delivery ${field}: ${reason}`, { field });
  }
}

export class DeliveryNotFoundError extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'DELIVERY_NOT_FOUND';

  constructor(deliveryId: string) {
    super(`Delivery ${deliveryId} was not found`, { deliveryId });
  }
}
