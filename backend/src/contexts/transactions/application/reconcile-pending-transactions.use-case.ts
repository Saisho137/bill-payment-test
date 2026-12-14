import type { Clock } from '../../../shared/application/clock.port';
import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { ResultAsync } from '../../../shared/domain/result';
import type { TransactionRepository } from '../domain/transaction.repository';

import type { SyncTransactionUseCase } from './sync-transaction.use-case';

export interface ReconciliationReport {
  readonly checked: number;
  readonly finalized: number;
  /** Transactions that could not be updated this round (retried next time) */
  readonly failed: number;
}

/**
 * Background safety net: finishes payments nobody is polling anymore (tab closed, crash between
 * the charge and the response, gateway outage), so stock reservations never leak. One failing
 * transaction never blocks the rest of the batch.
 */
export class ReconcilePendingTransactionsUseCase implements UseCase<
  void,
  ReconciliationReport,
  UnexpectedError
> {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly sync: SyncTransactionUseCase,
    private readonly clock: Clock,
    private readonly batchSize = 20
  ) {}

  execute(): ResultAsync<ReconciliationReport, UnexpectedError> {
    return this.transactions.findDueForSync(this.clock.now(), this.batchSize).andThen((due) =>
      ResultAsync.fromSafePromise(
        Promise.all(
          due.map((transaction) =>
            this.sync.execute(transaction, 'RECONCILER').match(
              (synced) => (synced.status === 'PENDING' ? 'pending' : 'finalized'),
              () => 'failed'
            )
          )
        )
      ).map((outcomes) => ({
        checked: due.length,
        finalized: outcomes.filter((outcome) => outcome === 'finalized').length,
        failed: outcomes.filter((outcome) => outcome === 'failed').length
      }))
    );
  }
}
