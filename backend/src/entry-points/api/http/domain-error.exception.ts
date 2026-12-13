import type { DomainError } from '../../../shared/domain/domain-error';

/** Carries a domain error from the controller to the problem-details filter. */
export class DomainErrorException extends Error {
  constructor(readonly domainError: DomainError) {
    super(domainError.message);
    this.name = 'DomainErrorException';
  }
}
