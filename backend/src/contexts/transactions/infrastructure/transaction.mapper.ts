import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import { type DeliveryRow, toDelivery } from '../../deliveries/infrastructure/delivery.mapper';
import type { Transaction } from '../domain/transaction';

type TransactionWithDelivery = Awaited<
  ReturnType<PrismaService['transaction']['findFirstOrThrow']>
> & {
  delivery: DeliveryRow | null;
};

export type { TransactionWithDelivery };

export const toTransaction = (row: TransactionWithDelivery): Transaction => {
  if (!row.delivery) {
    // Both rows are always written in the same database transaction
    throw new Error(`Transaction ${row.id} has no delivery`);
  }
  return {
    id: row.id,
    number: row.number,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    requestHash: row.requestHash,
    customerId: row.customerId,
    productId: row.productId,
    quantity: row.quantity,
    amounts: {
      unitPriceInCents: row.unitPriceInCents,
      productAmountInCents: row.productAmountInCents,
      baseFeeInCents: row.baseFeeInCents,
      deliveryFeeInCents: row.deliveryFeeInCents,
      totalInCents: row.totalInCents
    },
    currency: row.currency,
    status: row.status,
    statusReason: row.statusReason,
    gatewayTransactionId: row.gatewayTransactionId,
    card: { brand: row.cardBrand, lastFour: row.cardLastFour },
    installments: row.installments,
    syncAttempts: row.syncAttempts,
    nextSyncAt: row.nextSyncAt,
    finalizedAt: row.finalizedAt,
    createdAt: row.createdAt,
    delivery: toDelivery(row.delivery)
  };
};
