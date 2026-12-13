import type { DeliveryAddress } from './delivery-address';

export const DELIVERY_STATUSES = ['PENDING', 'ASSIGNED', 'CANCELLED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/**
 * Shipment of one transaction. PENDING while the payment is being processed, ASSIGNED once it is
 * approved (the product is allocated to the customer), CANCELLED if the payment fails.
 */
export interface Delivery {
  readonly id: string;
  readonly transactionId: string;
  readonly customerId: string;
  readonly address: DeliveryAddress;
  readonly status: DeliveryStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
