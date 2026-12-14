import type { Clock } from '../../../shared/application/clock.port';
import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { err, ok, okAsync, type ResultAsync } from '../../../shared/domain/result';
import type { Transaction } from '../domain/transaction';
import { TransactionNotFoundError } from '../domain/transaction.errors';
import type { TransactionRepository } from '../domain/transaction.repository';

import type { SyncTransactionUseCase } from './sync-transaction.use-case';

export type GetTransactionError = TransactionNotFoundError | UnexpectedError;

export type TransactionLookup = { readonly id: string } | { readonly idempotencyKey: string };

/**
 * Reads a transaction for the status screen. A PENDING one whose check is due is refreshed from
 * the gateway first (lazy sync), so polling clients see the result as soon as it exists.
 */
export class GetTransactionUseCase implements UseCase<
  TransactionLookup,
  Transaction,
  GetTransactionError
> {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly sync: SyncTransactionUseCase,
    private readonly clock: Clock
  ) {}

  execute(lookup: TransactionLookup): ResultAsync<Transaction, GetTransactionError> {
    const found =
      'id' in lookup
        ? this.transactions.findById(lookup.id)
        : this.transactions.findByIdempotencyKey(lookup.idempotencyKey);
    const label = 'id' in lookup ? lookup.id : 'for this Idempotency-Key';
    return found
      .andThen((transaction) =>
        transaction ? ok(transaction) : err(new TransactionNotFoundError(label))
      )
      .andThen((transaction) =>
        transaction.status === 'PENDING' && transaction.nextSyncAt <= this.clock.now()
          ? this.sync.execute(transaction, 'SYNC')
          : okAsync(transaction)
      );
  }
}
