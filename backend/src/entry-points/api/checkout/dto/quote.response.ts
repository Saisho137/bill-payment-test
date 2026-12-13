import { ApiProperty } from '@nestjs/swagger';

import type { Quote } from '../../../../contexts/transactions/domain/fees.policy';

export class QuoteResponse {
  @ApiProperty({ format: 'uuid' })
  readonly productId!: string;

  @ApiProperty({ example: 2 })
  readonly quantity!: number;

  @ApiProperty({ example: 11_990_000 })
  readonly unitPriceInCents!: number;

  @ApiProperty({ example: 23_980_000, description: 'Unit price × quantity' })
  readonly productAmountInCents!: number;

  @ApiProperty({ example: 350_000, description: 'Charged on every order' })
  readonly baseFeeInCents!: number;

  @ApiProperty({ example: 900_000 })
  readonly deliveryFeeInCents!: number;

  @ApiProperty({ example: 25_230_000 })
  readonly totalInCents!: number;

  @ApiProperty({ example: 'COP' })
  readonly currency!: string;

  static from(quote: Quote): QuoteResponse {
    return { ...quote };
  }
}
