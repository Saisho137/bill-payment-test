import type { ResultAsync } from '../../../shared/domain/result';
import type { LegalIdType } from '../../customers/domain/customer.entity';
import type { DeliveryAddress } from '../../deliveries/domain/delivery-address';

import type { TransactionStatus } from './transaction-status';
import type {
  DuplicateReferenceError,
  PaymentGatewayUnavailableError,
  PaymentRejectedError
} from './transaction.errors';

/** The two consents the customer must accept before paying (terms + personal data) */
export interface AcceptanceTokens {
  readonly acceptanceToken: string;
  readonly acceptancePermalink: string;
  readonly personalAuthToken: string;
  readonly personalAuthPermalink: string;
}

export interface GatewayTransaction {
  readonly id: string;
  readonly reference: string;
  readonly status: TransactionStatus;
  readonly statusMessage: string | null;
  readonly amountInCents: number;
  readonly currency: string;
}

export interface ChargeRequest {
  readonly reference: string;
  readonly amountInCents: number;
  readonly currency: string;
  readonly cardToken: string;
  readonly installments: number;
  readonly acceptanceToken: string;
  readonly personalAuthToken: string;
  readonly customer: {
    readonly email: string;
    readonly fullName: string;
    readonly phone: string;
    readonly legalIdType: LegalIdType;
    readonly legalId: string;
  };
  readonly shipping: DeliveryAddress;
}

export type ChargeError =
  PaymentRejectedError | DuplicateReferenceError | PaymentGatewayUnavailableError;

/** Outbound port to the card payment provider. The domain never sees HTTP or provider names. */
export interface PaymentGateway {
  getAcceptanceTokens(): ResultAsync<AcceptanceTokens, PaymentGatewayUnavailableError>;
  /** RSA public key (PEM) browsers use to encrypt card data before tokenizing it */
  getTokenizationKey(): ResultAsync<string, PaymentGatewayUnavailableError>;
  charge(request: ChargeRequest): ResultAsync<GatewayTransaction, ChargeError>;
  getTransaction(
    gatewayTransactionId: string
  ): ResultAsync<GatewayTransaction, PaymentGatewayUnavailableError>;
  findByReference(
    reference: string
  ): ResultAsync<GatewayTransaction | null, PaymentGatewayUnavailableError>;
}

export const PAYMENT_GATEWAY = Symbol('PaymentGateway');
