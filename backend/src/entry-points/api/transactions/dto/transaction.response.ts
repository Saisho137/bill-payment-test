import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import type { Transaction } from '../../../../contexts/transactions/domain/transaction';
import { TRANSACTION_STATUSES } from '../../../../contexts/transactions/domain/transaction-status';
import { DeliveryResponse } from '../../deliveries/dto/delivery.response';

class AmountsResponse {
  @ApiProperty() readonly unitPriceInCents!: number;
  @ApiProperty() readonly productAmountInCents!: number;
  @ApiProperty() readonly baseFeeInCents!: number;
  @ApiProperty() readonly deliveryFeeInCents!: number;
  @ApiProperty() readonly totalInCents!: number;
}

class CardResponse {
  @ApiProperty({ example: 'VISA' }) readonly brand!: string;
  @ApiProperty({ example: '4242' }) readonly lastFour!: string;
}

export class TransactionResponse {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;

  @ApiProperty({ example: 1024, description: 'Transaction number shown to the customer' })
  readonly number!: number;

  @ApiProperty({ enum: TRANSACTION_STATUSES })
  readonly status!: string;

  @ApiPropertyOptional({ nullable: true, example: null })
  readonly statusReason!: string | null;

  @ApiProperty({ format: 'uuid' })
  readonly productId!: string;

  @ApiProperty({ example: 1 })
  readonly quantity!: number;

  @ApiProperty({ type: AmountsResponse })
  readonly amounts!: AmountsResponse;

  @ApiProperty({ example: 'COP' })
  readonly currency!: string;

  @ApiProperty({ type: CardResponse })
  readonly card!: CardResponse;

  @ApiProperty({ example: 1 })
  readonly installments!: number;

  @ApiProperty({ type: DeliveryResponse })
  readonly delivery!: DeliveryResponse;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  readonly finalizedAt!: string | null;

  static from(transaction: Transaction): TransactionResponse {
    return {
      id: transaction.id,
      number: transaction.number,
      status: transaction.status,
      statusReason: transaction.statusReason,
      productId: transaction.productId,
      quantity: transaction.quantity,
      amounts: { ...transaction.amounts },
      currency: transaction.currency,
      card: { ...transaction.card },
      installments: transaction.installments,
      delivery: DeliveryResponse.from(transaction.delivery),
      createdAt: transaction.createdAt.toISOString(),
      finalizedAt: transaction.finalizedAt?.toISOString() ?? null
    };
  }
}
