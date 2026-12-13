import type { Clock } from '../../../shared/application/clock.port';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { okAsync, type ResultAsync } from '../../../shared/domain/result';
import type { GatewayTransaction, PaymentGateway } from '../domain/payment-gateway.port';
import type { Transaction } from '../domain/transaction';
import { isFinalStatus, type StatusChangeSource } from '../domain/transaction-status';
import type { TransactionRepository } from '../domain/transaction.repository';

export interface SyncPolicy {
  /** A charge may still be in flight right after creation: wait before looking it up */
  readonly submissionGraceMs: number;
  /** No trace of the charge at the gateway after this long: it never went through */
  readonly submissionDeadlineMs: number;
  /** Hard cap for a payment to stay PENDING */
  readonly expiryMs: number;
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
}

export const DEFAULT_SYNC_POLICY: SyncPolicy = {
  submissionGraceMs: 10_000,
  submissionDeadlineMs: 2 * 60_000,
  expiryMs: 60 * 60_000,
  retryBaseMs: 2_000,
  retryMaxMs: 5 * 60_000
};

/**
 * Brings a PENDING transaction up to date with the gateway (which answers asynchronously and
 * cannot call us back in this setup). Never fails because the gateway is down: it reschedules
 * the next check with exponential backoff + jitter and lets the reconciler try again.
 */
export class SyncTransactionUseCase {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly gateway: PaymentGateway,
    private readonly clock: Clock,
    private readonly policy: SyncPolicy = DEFAULT_SYNC_POLICY,
    private readonly random: () => number = Math.random
  ) {}

  execute(
    transaction: Transaction,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    if (isFinalStatus(transaction.status)) {
      return okAsync(transaction);
    }
    const age = this.clock.now().getTime() - transaction.createdAt.getTime();
    if (age >= this.policy.expiryMs) {
      return this.finalize(transaction, 'ERROR', 'EXPIRED', source);
    }
    return transaction.gatewayTransactionId
      ? this.checkStatus(transaction, transaction.gatewayTransactionId, source)
      : this.recoverSubmission(transaction, age, source);
  }

  /** Applies a gateway answer: final → finalize, still pending → check again later */
  apply(
    transaction: Transaction,
    remote: GatewayTransaction,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    if (
      remote.reference !== transaction.reference ||
      remote.amountInCents !== transaction.amounts.totalInCents ||
      remote.currency !== transaction.currency
    ) {
      return this.finalize(transaction, 'ERROR', 'GATEWAY_MISMATCH', source);
    }
    return isFinalStatus(remote.status)
      ? this.finalize(transaction, remote.status, remote.statusMessage, source)
      : this.reschedule(transaction);
  }

  /** Links the charge the gateway already has for our reference (e.g. after a retried request) */
  adoptByReference(
    transaction: Transaction,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    return this.gateway
      .findByReference(transaction.reference)
      .andThen((remote) =>
        remote
          ? this.transactions
              .attachGatewayTransaction(transaction.id, remote.id)
              .andThen((attached) => this.apply(attached, remote, source))
          : this.reschedule(transaction)
      )
      .orElse(() => this.reschedule(transaction));
  }

  private checkStatus(
    transaction: Transaction,
    gatewayTransactionId: string,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    return this.gateway
      .getTransaction(gatewayTransactionId)
      .andThen((remote) => this.apply(transaction, remote, source))
      .orElse(() => this.reschedule(transaction));
  }

  /** The charge request may have been lost (timeout, crash): look it up by our unique reference */
  private recoverSubmission(
    transaction: Transaction,
    age: number,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    if (age < this.policy.submissionGraceMs) {
      return this.reschedule(transaction);
    }
    return this.gateway
      .findByReference(transaction.reference)
      .andThen((remote) => {
        if (remote) {
          return this.transactions
            .attachGatewayTransaction(transaction.id, remote.id)
            .andThen((attached) => this.apply(attached, remote, source));
        }
        return age >= this.policy.submissionDeadlineMs
          ? this.finalize(transaction, 'ERROR', 'GATEWAY_SUBMISSION_FAILED', source)
          : this.reschedule(transaction);
      })
      .orElse(() => this.reschedule(transaction));
  }

  private finalize(
    transaction: Transaction,
    status: 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR',
    reason: string | null,
    source: StatusChangeSource
  ): ResultAsync<Transaction, UnexpectedError> {
    return this.transactions.finalize({
      transactionId: transaction.id,
      status,
      reason,
      source,
      at: this.clock.now()
    });
  }

  /** Exponential backoff with "equal jitter": never 0, never synchronised between transactions */
  private reschedule(transaction: Transaction): ResultAsync<Transaction, UnexpectedError> {
    const ceiling = Math.min(
      this.policy.retryMaxMs,
      this.policy.retryBaseMs * 2 ** transaction.syncAttempts
    );
    const delay = ceiling / 2 + this.random() * (ceiling / 2);
    return this.transactions.scheduleNextSync(
      transaction.id,
      new Date(this.clock.now().getTime() + delay)
    );
  }
}
