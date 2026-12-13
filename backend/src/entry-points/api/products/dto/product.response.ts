import { ApiProperty } from '@nestjs/swagger';

import type { Product } from '../../../../contexts/products/domain/product.entity';

export class ProductResponse {
  @ApiProperty({ format: 'uuid', example: '01939d6e-8b5a-7c3e-9f00-1a2b3c4d5e6f' })
  readonly id!: string;

  @ApiProperty({ example: 'AUD-AURA-01' })
  readonly sku!: string;

  @ApiProperty({ example: 'Audífonos inalámbricos Aura' })
  readonly name!: string;

  @ApiProperty()
  readonly description!: string;

  @ApiProperty({
    description: 'Base path of the product image; the client appends size and format',
    example: '/images/products/aud-aura-01'
  })
  readonly imagePath!: string;

  @ApiProperty({ description: 'Unit price in minor units (cents)', example: 34_990_000 })
  readonly priceInCents!: number;

  @ApiProperty({ example: 'COP' })
  readonly currency!: string;

  @ApiProperty({ description: 'Units a customer can buy right now', example: 12 })
  readonly availableUnits!: number;

  static from(product: Product): ProductResponse {
    return {
      id: product.id,
      sku: product.sku,
      name: product.name,
      description: product.description,
      imagePath: product.imagePath,
      priceInCents: product.priceInCents,
      currency: product.currency,
      availableUnits: product.availableUnits
    };
  }
}
