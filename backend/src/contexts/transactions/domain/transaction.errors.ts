import { DomainError } from '../../../shared/domain/domain-error';

export class InvalidQuantityError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_QUANTITY';

  constructor(maxUnits: number) {
    super(`Quantity must be an integer between 1 and ${maxUnits}`, { maxUnits });
  }
}

export class InsufficientStockError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'OUT_OF_STOCK';

  constructor(productId: string, available: number) {
    super('There are not enough units available', { productId, available });
  }
}

export class QuoteChangedError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'QUOTE_CHANGED';

  constructor(expectedTotalInCents: number, totalInCents: number) {
    super('The total changed since the summary was shown', { expectedTotalInCents, totalInCents });
  }
}

export class InvalidPaymentDetailsError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_PAYMENT_DETAILS';

  constructor(
    readonly field: string,
    reason: string
  ) {
    super(`Invalid payment ${field}: ${reason}`, { field });
  }
}

export class IdempotencyKeyReusedError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'IDEMPOTENCY_KEY_REUSED';

  constructor() {
    super('This Idempotency-Key was already used with a different request');
  }
}

export class RequestInProgressError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'REQUEST_IN_PROGRESS';

  constructor() {
    super('A request with this Idempotency-Key is still being processed');
  }
}

export class TooManyPaymentAttemptsError extends DomainError {
  readonly kind = 'RATE_LIMITED';
  readonly code = 'TOO_MANY_PAYMENT_ATTEMPTS';

  constructor(readonly retryAfterSeconds: number) {
    super('Too many payment attempts, try again later', { retryAfterSeconds });
  }
}

export class TransactionNotFoundError extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'TRANSACTION_NOT_FOUND';

  constructor(reference: string) {
    super(`Transaction ${reference} was not found`);
  }
}

/** Raised by the repository when the idempotency key already exists (another instance won) */
export class DuplicateIdempotencyKeyError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'DUPLICATE_IDEMPOTENCY_KEY';

  constructor() {
    super('A transaction with this Idempotency-Key already exists');
  }
}

export class PaymentGatewayUnavailableError extends DomainError {
  readonly kind = 'UNAVAILABLE';
  readonly code = 'PAYMENT_GATEWAY_UNAVAILABLE';

  constructor(
    reason: string,
    readonly cause?: unknown
  ) {
    super(`The payment gateway is unavailable: ${reason}`);
  }
}

/** The gateway refused the charge request itself (e.g. expired card token) */
export class PaymentRejectedError extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'PAYMENT_REJECTED';

  constructor(readonly reason: string) {
    super(`The payment gateway rejected the payment: ${reason}`);
  }
}

/** The gateway already has a transaction with this reference (a retried charge) */
export class DuplicateReferenceError extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'DUPLICATE_REFERENCE';

  constructor(readonly reference: string) {
    super(`The reference ${reference} was already used`);
  }
}
