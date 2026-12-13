import type { UnexpectedError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';
import type { DeliveryAddress } from '../../deliveries/domain/delivery-address';

import type { Quote } from './fees.policy';
import type { PaymentDetails } from './payment-details';
import type { Transaction } from './transaction';
import type { FinalStatus, StatusChangeSource } from './transaction-status';
import type { DuplicateIdempotencyKeyError, InsufficientStockError } from './transaction.errors';

export interface NewTransaction {
  readonly id: string;
  readonly reference: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly customerId: string;
  readonly quote: Quote;
  readonly payment: PaymentDetails;
  readonly deliveryId: string;
  readonly address: DeliveryAddress;
  readonly nextSyncAt: Date;
}

export interface FinalizeCommand {
  readonly transactionId: string;
  readonly status: FinalStatus;
  readonly reason: string | null;
  readonly source: StatusChangeSource;
  readonly at: Date;
}

/**
 * Outbound port for checkout persistence. Each write is atomic: creating reserves the stock and
 * creates the delivery; finalizing moves stock and delivery together with the status.
 */
export interface TransactionRepository {
  /** Reserves the units (fails if not enough are available) and stores the PENDING transaction */
  createPending(
    transaction: NewTransaction
  ): ResultAsync<
    Transaction,
    InsufficientStockError | DuplicateIdempotencyKeyError | UnexpectedError
  >;
  findById(id: string): ResultAsync<Transaction | null, UnexpectedError>;
  findByIdempotencyKey(key: string): ResultAsync<Transaction | null, UnexpectedError>;
  /** PENDING transactions whose next status check is due */
  findDueForSync(now: Date, limit: number): ResultAsync<Transaction[], UnexpectedError>;
  attachGatewayTransaction(
    id: string,
    gatewayTransactionId: string
  ): ResultAsync<Transaction, UnexpectedError>;
  scheduleNextSync(id: string, nextSyncAt: Date): ResultAsync<Transaction, UnexpectedError>;
  /**
   * Idempotent: only a PENDING transaction changes (approved → stock is taken, delivery assigned;
   * otherwise → reservation released, delivery cancelled). Returns the current state either way.
   */
  finalize(command: FinalizeCommand): ResultAsync<Transaction, UnexpectedError>;
}

export const TRANSACTION_REPOSITORY = Symbol('TransactionRepository');
