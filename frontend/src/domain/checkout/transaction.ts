import type { CardBrand } from '../card/card-number';

export type TransactionStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';

export interface Quote {
  readonly productId: string;
  readonly quantity: number;
  readonly unitPriceInCents: number;
  readonly productAmountInCents: number;
  readonly baseFeeInCents: number;
  readonly deliveryFeeInCents: number;
  readonly totalInCents: number;
  readonly currency: string;
}

export interface AcceptanceTokens {
  readonly acceptanceToken: string;
  readonly acceptancePermalink: string;
  readonly personalAuthToken: string;
  readonly personalAuthPermalink: string;
}

export interface Transaction {
  readonly id: string;
  readonly number: number;
  readonly status: TransactionStatus;
  readonly statusReason: string | null;
  readonly productId: string;
  readonly quantity: number;
  readonly amounts: {
    readonly unitPriceInCents: number;
    readonly productAmountInCents: number;
    readonly baseFeeInCents: number;
    readonly deliveryFeeInCents: number;
    readonly totalInCents: number;
  };
  readonly currency: string;
  readonly card: { readonly brand: CardBrand; readonly lastFour: string };
  readonly installments: number;
  readonly delivery: {
    readonly id: string;
    readonly status: 'PENDING' | 'ASSIGNED' | 'CANCELLED';
    readonly city: string;
    readonly region: string;
    readonly recipient: string;
  };
  readonly createdAt: string;
  readonly finalizedAt: string | null;
}

export const isFinal = (status: TransactionStatus): boolean => status !== 'PENDING';

/** Card token returned by the gateway: the only card data the app keeps */
export interface CardToken {
  readonly token: string;
  readonly brand: CardBrand;
  readonly lastFour: string;
}
