import { Module } from '@nestjs/common';

import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';

import { GetProductUseCase } from './application/get-product.use-case';
import { ListProductsUseCase } from './application/list-products.use-case';
import { PRODUCT_REPOSITORY, type ProductRepository } from './domain/product.repository';
import { PrismaProductRepository } from './infrastructure/prisma-product.repository';

/**
 * Composition root of the context: binds the port to its adapter and builds the use cases.
 * Domain and application stay free of framework decorators.
 */
@Module({
  providers: [
    {
      provide: PRODUCT_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaProductRepository(prisma),
      inject: [PrismaService]
    },
    {
      provide: ListProductsUseCase,
      useFactory: (products: ProductRepository) => new ListProductsUseCase(products),
      inject: [PRODUCT_REPOSITORY]
    },
    {
      provide: GetProductUseCase,
      useFactory: (products: ProductRepository) => new GetProductUseCase(products),
      inject: [PRODUCT_REPOSITORY]
    }
  ],
  exports: [ListProductsUseCase, GetProductUseCase, PRODUCT_REPOSITORY]
})
export class ProductsModule {}
