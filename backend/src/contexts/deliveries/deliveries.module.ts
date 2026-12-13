import { Module } from '@nestjs/common';

import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';

import { GetDeliveryUseCase } from './application/get-delivery.use-case';
import { DELIVERY_REPOSITORY, type DeliveryRepository } from './domain/delivery.repository';
import { PrismaDeliveryRepository } from './infrastructure/prisma-delivery.repository';

@Module({
  providers: [
    {
      provide: DELIVERY_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaDeliveryRepository(prisma),
      inject: [PrismaService]
    },
    {
      provide: GetDeliveryUseCase,
      useFactory: (deliveries: DeliveryRepository) => new GetDeliveryUseCase(deliveries),
      inject: [DELIVERY_REPOSITORY]
    }
  ],
  exports: [GetDeliveryUseCase]
})
export class DeliveriesModule {}
