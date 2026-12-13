import { ApiProperty } from '@nestjs/swagger';

import type { Product } from '../../../../contexts/products/domain/product.entity';

export class ProductStockResponse {
  @ApiProperty({ format: 'uuid' })
  readonly productId!: string;

  @ApiProperty({ description: 'Units physically in stock', example: 12 })
  readonly stock!: number;

  @ApiProperty({ description: 'Units held by payments in progress', example: 1 })
  readonly reserved!: number;

  @ApiProperty({ description: 'stock - reserved', example: 11 })
  readonly available!: number;

  static from(product: Product): ProductStockResponse {
    return {
      productId: product.id,
      stock: product.stock,
      reserved: product.reserved,
      available: product.availableUnits
    };
  }
}
