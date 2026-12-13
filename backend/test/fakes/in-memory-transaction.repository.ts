import type { Delivery } from '../../src/contexts/deliveries/domain/delivery';
import type { Transaction } from '../../src/contexts/transactions/domain/transaction';
import { keepsStock } from '../../src/contexts/transactions/domain/transaction-status';
import {
  DuplicateIdempotencyKeyError,
  InsufficientStockError
} from '../../src/contexts/transactions/domain/transaction.errors';
import type {
  FinalizeCommand,
  NewTransaction,
  TransactionRepository
} from '../../src/contexts/transactions/domain/transaction.repository';
import { UnexpectedError } from '../../src/shared/domain/domain-error';
import { errAsync, okAsync, type ResultAsync } from '../../src/shared/domain/result';

/**
 * Behaves like the Prisma adapter: reserves stock atomically, applies a finalization once,
 * and records every status change (stock is tracked per product id).
 */
export class InMemoryTransactionRepository implements TransactionRepository {
  readonly transactions = new Map<string, Transaction>();
  readonly stock = new Map<string, { stock: number; reserved: number }>();
  readonly history: FinalizeCommand[] = [];
  failing = false;
  /** Simulates a concurrent request that stored the same idempotency key first */
  duplicateKeyOnCreate = false;
  private number = 0;

  withStock(productId: string, stock: number, reserved = 0): this {
    this.stock.set(productId, { stock, reserved });
    return this;
  }

  save(transaction: Transaction): this {
    this.transactions.set(transaction.id, transaction);
    return this;
  }

  createPending(
    input: NewTransaction
  ): ResultAsync<
    Transaction,
    InsufficientStockError | DuplicateIdempotencyKeyError | UnexpectedError
  > {
    if (this.failing) {
      return errAsync(new UnexpectedError('db down'));
    }
    if (this.duplicateKeyOnCreate) {
      return errAsync(new DuplicateIdempotencyKeyError());
    }
    const level = this.stock.get(input.quote.productId) ?? { stock: 0, reserved: 0 };
    if (level.stock - level.reserved < input.quote.quantity) {
      return errAsync(
        new InsufficientStockError(input.quote.productId, level.stock - level.reserved)
      );
    }
    level.reserved += input.quote.quantity;
    this.stock.set(input.quote.productId, level);
    const createdAt = input.nextSyncAt;
    const delivery: Delivery = {
      id: input.deliveryId,
      transactionId: input.id,
      customerId: input.customerId,
      address: input.address,
      status: 'PENDING',
      createdAt,
      updatedAt: createdAt
    };
    const transaction: Transaction = {
      id: input.id,
      number: (this.number += 1),
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      customerId: input.customerId,
      productId: input.quote.productId,
      quantity: input.quote.quantity,
      amounts: {
        unitPriceInCents: input.quote.unitPriceInCents,
        productAmountInCents: input.quote.productAmountInCents,
        baseFeeInCents: input.quote.baseFeeInCents,
        deliveryFeeInCents: input.quote.deliveryFeeInCents,
        totalInCents: input.quote.totalInCents
      },
      currency: input.quote.currency,
      status: 'PENDING',
      statusReason: null,
      gatewayTransactionId: null,
      card: { brand: input.payment.brand, lastFour: input.payment.lastFour },
      installments: input.payment.installments,
      syncAttempts: 0,
      nextSyncAt: input.nextSyncAt,
      finalizedAt: null,
      createdAt,
      delivery
    };
    this.transactions.set(transaction.id, transaction);
    return okAsync(transaction);
  }

  findById(id: string): ResultAsync<Transaction | null, UnexpectedError> {
    return this.failing
      ? errAsync(new UnexpectedError('db down'))
      : okAsync(this.transactions.get(id) ?? null);
  }

  findByIdempotencyKey(key: string): ResultAsync<Transaction | null, UnexpectedError> {
    if (this.failing) {
      return errAsync(new UnexpectedError('db down'));
    }
    return okAsync([...this.transactions.values()].find((tx) => tx.idempotencyKey === key) ?? null);
  }

  findDueForSync(now: Date, limit: number): ResultAsync<Transaction[], UnexpectedError> {
    if (this.failing) {
      return errAsync(new UnexpectedError('db down'));
    }
    return okAsync(
      [...this.transactions.values()]
        .filter((tx) => tx.status === 'PENDING' && tx.nextSyncAt <= now)
        .slice(0, limit)
    );
  }

  attachGatewayTransaction(
    id: string,
    gatewayTransactionId: string
  ): ResultAsync<Transaction, UnexpectedError> {
    return this.update(id, (tx) => ({ ...tx, gatewayTransactionId }));
  }

  scheduleNextSync(id: string, nextSyncAt: Date): ResultAsync<Transaction, UnexpectedError> {
    return this.update(id, (tx) =>
      tx.status === 'PENDING' ? { ...tx, nextSyncAt, syncAttempts: tx.syncAttempts + 1 } : tx
    );
  }

  finalize(command: FinalizeCommand): ResultAsync<Transaction, UnexpectedError> {
    return this.update(command.transactionId, (tx) => {
      if (tx.status !== 'PENDING') {
        return tx;
      }
      this.history.push(command);
      const level = this.stock.get(tx.productId) ?? { stock: 0, reserved: 0 };
      level.reserved -= tx.quantity;
      if (keepsStock(command.status)) {
        level.stock -= tx.quantity;
      }
      this.stock.set(tx.productId, level);
      return {
        ...tx,
        status: command.status,
        statusReason: command.reason,
        finalizedAt: command.at,
        delivery: { ...tx.delivery, status: keepsStock(command.status) ? 'ASSIGNED' : 'CANCELLED' }
      };
    });
  }

  private update(
    id: string,
    change: (tx: Transaction) => Transaction
  ): ResultAsync<Transaction, UnexpectedError> {
    const current = this.transactions.get(id);
    if (this.failing || !current) {
      return errAsync(new UnexpectedError(this.failing ? 'db down' : `missing ${id}`));
    }
    const next = change(current);
    this.transactions.set(id, next);
    return okAsync(next);
  }
}
