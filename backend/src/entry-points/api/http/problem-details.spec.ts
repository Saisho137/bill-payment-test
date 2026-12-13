import { describe, expect, it } from '@jest/globals';

import { ProductNotFoundError } from '../../../contexts/products/domain/product.errors';
import {
  DomainError,
  type DomainErrorKind,
  UnexpectedError
} from '../../../shared/domain/domain-error';

import { problemFromDomainError, titleForStatus } from './problem-details';

class FakeError extends DomainError {
  readonly code = 'FAKE';

  constructor(readonly kind: DomainErrorKind) {
    super('fake failure');
  }
}

describe('problemFromDomainError', () => {
  it('maps a domain error to RFC 9457 with its details', () => {
    expect(problemFromDomainError(new ProductNotFoundError('p-1'))).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'Product p-1 was not found',
      code: 'PRODUCT_NOT_FOUND',
      productId: 'p-1'
    });
  });

  it.each([
    ['VALIDATION', 422],
    ['CONFLICT', 409],
    ['UNAVAILABLE', 503]
  ] as const)('maps %s to %i', (kind, status) => {
    expect(problemFromDomainError(new FakeError(kind)).status).toBe(status);
  });

  it('hides the internals of unexpected errors', () => {
    const problem = problemFromDomainError(new UnexpectedError('SQL syntax near users', 'cause'));

    expect(problem).toMatchObject({ status: 500, detail: 'An unexpected error occurred' });
    expect(JSON.stringify(problem)).not.toContain('SQL');
  });
});

describe('titleForStatus', () => {
  it('falls back to a generic title', () => {
    expect(titleForStatus(418)).toBe('Error');
  });
});
