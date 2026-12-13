import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { ColombianRegion } from '../domain/colombian-regions';
import type { Delivery } from '../domain/delivery';

export type DeliveryRow = Awaited<ReturnType<PrismaService['delivery']['findFirstOrThrow']>>;

export const toDelivery = (row: DeliveryRow): Delivery => ({
  id: row.id,
  transactionId: row.transactionId,
  customerId: row.customerId,
  status: row.status,
  address: {
    recipientName: row.recipientName,
    phone: row.phone,
    addressLine: row.addressLine,
    city: row.city,
    region: row.region as ColombianRegion,
    postalCode: row.postalCode
  },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt
});
