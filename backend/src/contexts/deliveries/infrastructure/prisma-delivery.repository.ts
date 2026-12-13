import { UnexpectedError } from '../../../shared/domain/domain-error';
import { ResultAsync } from '../../../shared/domain/result';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { Delivery } from '../domain/delivery';
import type { DeliveryRepository } from '../domain/delivery.repository';

import { toDelivery } from './delivery.mapper';

export class PrismaDeliveryRepository implements DeliveryRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): ResultAsync<Delivery | null, UnexpectedError> {
    return ResultAsync.fromPromise(
      this.prisma.delivery.findUnique({ where: { id } }),
      (cause) => new UnexpectedError('Failed to load delivery', cause)
    ).map((row) => (row ? toDelivery(row) : null));
  }
}
