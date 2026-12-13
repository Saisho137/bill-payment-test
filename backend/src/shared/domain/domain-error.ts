/**
 * Business-level failure categories. They say *what* went wrong, never *how* it is transported:
 * the HTTP mapping lives in the entry points.
 */
export type DomainErrorKind =
  'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'UNEXPECTED';

export abstract class DomainError {
  abstract readonly kind: DomainErrorKind;
  abstract readonly code: string;

  protected constructor(
    readonly message: string,
    readonly details?: Readonly<Record<string, unknown>>
  ) {}
}

/** Infrastructure failure (database down, corrupted row...). Its cause is logged, never exposed. */
export class UnexpectedError extends DomainError {
  readonly kind = 'UNEXPECTED';
  readonly code = 'UNEXPECTED_ERROR';

  constructor(
    message: string,
    readonly cause?: unknown
  ) {
    super(message);
  }
}
