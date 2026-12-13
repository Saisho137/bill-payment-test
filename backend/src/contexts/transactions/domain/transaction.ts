import type { Delivery } from '../../deliveries/domain/delivery';

import type { CardBrand } from './payment-details';
import type { TransactionStatus } from './transaction-status';

export interface TransactionAmounts {
  readonly unitPriceInCents: number;
  readonly productAmountInCents: number;
  readonly baseFeeInCents: number;
  readonly deliveryFeeInCents: number;
  readonly totalInCents: number;
}

/** A checkout attempt, with the amounts frozen when it was created */
export interface Transaction {
  readonly id: string;
  /** Human-friendly number shown to the customer */
  readonly number: number;
  /** Unique reference sent to the gateway (it rejects duplicates) */
  readonly reference: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly customerId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly amounts: TransactionAmounts;
  readonly currency: string;
  readonly status: TransactionStatus;
  readonly statusReason: string | null;
  readonly gatewayTransactionId: string | null;
  readonly card: { readonly brand: CardBrand; readonly lastFour: string };
  readonly installments: number;
  readonly syncAttempts: number;
  readonly nextSyncAt: Date;
  readonly finalizedAt: Date | null;
  readonly createdAt: Date;
  readonly delivery: Delivery;
}
