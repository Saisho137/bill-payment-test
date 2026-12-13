import type { DomainError } from '../domain/domain-error';
import type { ResultAsync } from '../domain/result';

/** Inbound port: one business operation, one `execute`, failures travel on the error track. */
export interface UseCase<Input, Output, Failure extends DomainError = DomainError> {
  execute(input: Input): ResultAsync<Output, Failure>;
}
