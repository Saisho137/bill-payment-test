import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { type Delivery, DELIVERY_STATUSES } from '../../../../contexts/deliveries/domain/delivery';

/** City and region only: the full address and phone stay on the server */
export class DeliveryResponse {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;

  @ApiProperty({ format: 'uuid' })
  readonly transactionId!: string;

  @ApiProperty({ enum: DELIVERY_STATUSES })
  readonly status!: string;

  @ApiProperty({ example: 'Medellín' })
  readonly city!: string;

  @ApiProperty({ example: 'Antioquia' })
  readonly region!: string;

  @ApiPropertyOptional({ example: 'Ana P.' })
  readonly recipient!: string;

  static from(delivery: Delivery): DeliveryResponse {
    const [first = '', last = ''] = delivery.address.recipientName.split(' ');
    return {
      id: delivery.id,
      transactionId: delivery.transactionId,
      status: delivery.status,
      city: delivery.address.city,
      region: delivery.address.region,
      recipient: last ? `${first} ${last.charAt(0)}.` : first
    };
  }
}
