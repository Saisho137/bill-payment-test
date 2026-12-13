import { DomainError } from '../../../shared/domain/domain-error';

export class InvalidCustomerError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_CUSTOMER';

  constructor(
    readonly field: string,
    reason: string
  ) {
    super(`Invalid ${field}: ${reason}`, { field });
  }
}

export class CustomerNotFoundError extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'CUSTOMER_NOT_FOUND';

  constructor(customerId: string) {
    super(`Customer ${customerId} was not found`, { customerId });
  }
}

/** Raised by the repository when another request registered the same email first */
export class EmailAlreadyRegisteredError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'EMAIL_ALREADY_REGISTERED';

  constructor() {
    super('The email is already registered');
  }
}
