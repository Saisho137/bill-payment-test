import type { DomainError, DomainErrorKind } from '../../../shared/domain/domain-error';
import { sanitize } from '../../../shared/infrastructure/security/sensitive-data';

/** RFC 9457 problem details, extended with a stable machine-readable `code`. */
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly code: string;
  readonly instance?: string;
  readonly traceId?: string;
  readonly errors?: readonly string[];
  readonly [extension: string]: unknown;
}

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

const STATUS_BY_KIND: Record<DomainErrorKind, number> = {
  VALIDATION: 422,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
  UNEXPECTED: 500
};

const TITLE_BY_STATUS: Record<number, string> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable'
};

export const titleForStatus = (status: number): string => TITLE_BY_STATUS[status] ?? 'Error';

export function problemFromDomainError(error: DomainError): ProblemDetails {
  const status = STATUS_BY_KIND[error.kind];
  // Unexpected failures never leak internals to the client
  const detail = error.kind === 'UNEXPECTED' ? 'An unexpected error occurred' : error.message;
  return {
    type: 'about:blank',
    title: titleForStatus(status),
    status,
    detail,
    code: error.code,
    // Details are meant for clients, but never echo personal data or secrets back
    ...(error.kind === 'UNEXPECTED' ? {} : sanitize(error.details))
  };
}
