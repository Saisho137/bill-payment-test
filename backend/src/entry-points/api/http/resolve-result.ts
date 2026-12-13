import type { DomainError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';

import { DomainErrorException } from './domain-error.exception';

/** End of the railway: the success track becomes the response, the error track an exception. */
export async function resolveResult<T>(result: ResultAsync<T, DomainError>): Promise<T> {
  const outcome = await result;
  if (outcome.isErr()) {
    throw new DomainErrorException(outcome.error);
  }
  return outcome.value;
}
