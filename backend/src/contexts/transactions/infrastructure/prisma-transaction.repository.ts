import { UnexpectedError } from '../../../shared/domain/domain-error';
import { ResultAsync } from '../../../shared/domain/result';
import { isUniqueViolation } from '../../../shared/infrastructure/prisma/prisma-errors';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { Transaction } from '../domain/transaction';
import { keepsStock } from '../domain/transaction-status';
import { DuplicateIdempotencyKeyError, InsufficientStockError } from '../domain/transaction.errors';
import type {
  FinalizeCommand,
  NewTransaction,
  TransactionRepository
} from '../domain/transaction.repository';

import { toTransaction } from './transaction.mapper';

/** Thrown inside the database transaction to roll it back when the units are gone */
class StockUnavailable extends Error {
  constructor(readonly available: number) {
    super('Stock unavailable');
  }
}

const WITH_DELIVERY = { delivery: true } as const;

export class PrismaTransactionRepository implements TransactionRepository {
  constructor(private readonly prisma: PrismaService) {}

  createPending(
    input: NewTransaction
  ): ResultAsync<
    Transaction,
    InsufficientStockError | DuplicateIdempotencyKeyError | UnexpectedError
  > {
    const { quote, payment, address } = input;
    const work = this.prisma.$transaction(async (tx) => {
      // Conditional reservation: two buyers can never take the same last unit
      const reserved = await tx.$executeRaw`
        UPDATE "products"
        SET "reserved" = "reserved" + ${quote.quantity}, "updated_at" = now()
        WHERE "id" = ${quote.productId}::uuid AND "stock" - "reserved" >= ${quote.quantity}`;
      if (reserved === 0) {
        const product = await tx.product.findUnique({ where: { id: quote.productId } });
        throw new StockUnavailable(product ? product.stock - product.reserved : 0);
      }
      return tx.transaction.create({
        data: {
          id: input.id,
          reference: input.reference,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          customerId: input.customerId,
          productId: quote.productId,
          quantity: quote.quantity,
          unitPriceInCents: quote.unitPriceInCents,
          productAmountInCents: quote.productAmountInCents,
          baseFeeInCents: quote.baseFeeInCents,
          deliveryFeeInCents: quote.deliveryFeeInCents,
          totalInCents: quote.totalInCents,
          currency: quote.currency,
          cardBrand: payment.brand,
          cardLastFour: payment.lastFour,
          installments: payment.installments,
          nextSyncAt: input.nextSyncAt,
          delivery: {
            create: {
              id: input.deliveryId,
              customerId: input.customerId,
              recipientName: address.recipientName,
              phone: address.phone,
              addressLine: address.addressLine,
              city: address.city,
              region: address.region,
              postalCode: address.postalCode
            }
          },
          history: { create: { toStatus: 'PENDING', source: 'API' } }
        },
        include: WITH_DELIVERY
      });
    });
    return ResultAsync.fromPromise(work, (cause) => {
      if (cause instanceof StockUnavailable) {
        return new InsufficientStockError(quote.productId, cause.available);
      }
      if (isUniqueViolation(cause)) {
        return new DuplicateIdempotencyKeyError();
      }
      return new UnexpectedError('Failed to create the transaction', cause);
    }).map(toTransaction);
  }

  findById(id: string): ResultAsync<Transaction | null, UnexpectedError> {
    return this.findOne({ id }, 'Failed to load the transaction');
  }

  findByIdempotencyKey(key: string): ResultAsync<Transaction | null, UnexpectedError> {
    return this.findOne({ idempotencyKey: key }, 'Failed to load the transaction by key');
  }

  findDueForSync(now: Date, limit: number): ResultAsync<Transaction[], UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.transaction.findMany({
        where: { status: 'PENDING', nextSyncAt: { lte: now } },
        orderBy: { nextSyncAt: 'asc' },
        take: limit,
        include: WITH_DELIVERY
      }),
      (cause) => new UnexpectedError('Failed to load pending transactions', cause)
    ).map((rows) => rows.map(toTransaction));
  }

  attachGatewayTransaction(
    id: string,
    gatewayTransactionId: string
  ): ResultAsync<Transaction, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.transaction.update({
        where: { id },
        data: { gatewayTransactionId },
        include: WITH_DELIVERY
      }),
      (cause) => new UnexpectedError('Failed to link the gateway transaction', cause)
    ).map(toTransaction);
  }

  scheduleNextSync(id: string, nextSyncAt: Date): ResultAsync<Transaction, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.$transaction(async (tx) => {
        await tx.transaction.updateMany({
          where: { id, status: 'PENDING' },
          data: { nextSyncAt, syncAttempts: { increment: 1 } }
        });
        return tx.transaction.findUniqueOrThrow({ where: { id }, include: WITH_DELIVERY });
      }),
      (cause) => new UnexpectedError('Failed to schedule the next status check', cause)
    ).map(toTransaction);
  }

  finalize(command: FinalizeCommand): ResultAsync<Transaction, UnexpectedError> {
    const work = this.prisma.$transaction(async (tx) => {
      const current = await tx.transaction.findUniqueOrThrow({
        where: { id: command.transactionId }
      });
      // Guarded transition: concurrent finalizers (poll vs reconciler) apply the effects once
      const { count } = await tx.transaction.updateMany({
        where: { id: command.transactionId, status: 'PENDING' },
        data: { status: command.status, statusReason: command.reason, finalizedAt: command.at }
      });
      if (count === 1) {
        if (keepsStock(command.status)) {
          await tx.$executeRaw`
            UPDATE "products"
            SET "stock" = "stock" - ${current.quantity}, "reserved" = "reserved" - ${current.quantity}, "updated_at" = now()
            WHERE "id" = ${current.productId}::uuid`;
        } else {
          await tx.$executeRaw`
            UPDATE "products"
            SET "reserved" = "reserved" - ${current.quantity}, "updated_at" = now()
            WHERE "id" = ${current.productId}::uuid`;
        }
        await tx.delivery.update({
          where: { transactionId: command.transactionId },
          data: { status: keepsStock(command.status) ? 'ASSIGNED' : 'CANCELLED' }
        });
        await tx.transactionStatusChange.create({
          data: {
            transactionId: command.transactionId,
            fromStatus: 'PENDING',
            toStatus: command.status,
            reason: command.reason,
            source: command.source
          }
        });
      }
      return tx.transaction.findUniqueOrThrow({
        where: { id: command.transactionId },
        include: WITH_DELIVERY
      });
    });
    return ResultAsync.fromPromise(
      work,
      (cause) => new UnexpectedError('Failed to finalize the transaction', cause)
    ).map(toTransaction);
  }

  private findOne(
    where: { id: string } | { idempotencyKey: string },
    message: string
  ): ResultAsync<Transaction | null, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.transaction.findUnique({ where, include: WITH_DELIVERY }),
      (cause) => new UnexpectedError(message, cause)
    ).map((row) => (row ? toTransaction(row) : null));
  }
}
