import { Module } from '@nestjs/common';

import { ID_GENERATOR, type IdGenerator } from '../../shared/application/id-generator.port';
import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';

import { GetCustomerUseCase } from './application/get-customer.use-case';
import { RegisterCustomerUseCase } from './application/register-customer.use-case';
import { CUSTOMER_REPOSITORY, type CustomerRepository } from './domain/customer.repository';
import { PrismaCustomerRepository } from './infrastructure/prisma-customer.repository';

@Module({
  providers: [
    {
      provide: CUSTOMER_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaCustomerRepository(prisma),
      inject: [PrismaService]
    },
    {
      provide: RegisterCustomerUseCase,
      useFactory: (customers: CustomerRepository, ids: IdGenerator) =>
        new RegisterCustomerUseCase(customers, ids),
      inject: [CUSTOMER_REPOSITORY, ID_GENERATOR]
    },
    {
      provide: GetCustomerUseCase,
      useFactory: (customers: CustomerRepository) => new GetCustomerUseCase(customers),
      inject: [CUSTOMER_REPOSITORY]
    }
  ],
  exports: [RegisterCustomerUseCase, GetCustomerUseCase, CUSTOMER_REPOSITORY]
})
export class CustomersModule {}
