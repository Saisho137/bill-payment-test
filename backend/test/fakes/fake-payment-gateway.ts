import type {
  AcceptanceTokens,
  ChargeError,
  ChargeRequest,
  GatewayTransaction,
  PaymentGateway
} from '../../src/contexts/transactions/domain/payment-gateway.port';
import { PaymentGatewayUnavailableError } from '../../src/contexts/transactions/domain/transaction.errors';
import { errAsync, okAsync, type ResultAsync } from '../../src/shared/domain/result';

type Outcome<T, E> = { ok: T } | { err: E };

const toResult = <T, E>(outcome: Outcome<T, E>): ResultAsync<T, E> =>
  'ok' in outcome ? okAsync(outcome.ok) : errAsync(outcome.err);

/** Scriptable gateway: each call answers what the test configured and records its requests */
export class FakePaymentGateway implements PaymentGateway {
  readonly charges: ChargeRequest[] = [];
  readonly lookups: string[] = [];
  acceptance: Outcome<AcceptanceTokens, PaymentGatewayUnavailableError> = {
    ok: {
      acceptanceToken: 'acceptance-token-1',
      acceptancePermalink: 'https://example.test/terms.pdf',
      personalAuthToken: 'personal-token-1',
      personalAuthPermalink: 'https://example.test/data.pdf'
    }
  };
  tokenizationKey: Outcome<string, PaymentGatewayUnavailableError> = {
    ok: '-----BEGIN PUBLIC KEY----- MIIBIjAN -----END PUBLIC KEY-----'
  };
  /** By default the charge is accepted as PENDING, like the real gateway */
  chargeOutcome: ((request: ChargeRequest) => Outcome<GatewayTransaction, ChargeError>) | null =
    null;
  status: Outcome<GatewayTransaction, PaymentGatewayUnavailableError> | null = null;
  byReference: Outcome<GatewayTransaction | null, PaymentGatewayUnavailableError> = { ok: null };

  getAcceptanceTokens(): ResultAsync<AcceptanceTokens, PaymentGatewayUnavailableError> {
    return toResult(this.acceptance);
  }

  getTokenizationKey(): ResultAsync<string, PaymentGatewayUnavailableError> {
    return toResult(this.tokenizationKey);
  }

  charge(request: ChargeRequest): ResultAsync<GatewayTransaction, ChargeError> {
    this.charges.push(request);
    const outcome: Outcome<GatewayTransaction, ChargeError> = this.chargeOutcome?.(request) ?? {
      ok: {
        id: `gw-${request.reference}`,
        reference: request.reference,
        status: 'PENDING',
        statusMessage: null,
        amountInCents: request.amountInCents,
        currency: request.currency
      }
    };
    return toResult(outcome);
  }

  getTransaction(id: string): ResultAsync<GatewayTransaction, PaymentGatewayUnavailableError> {
    this.lookups.push(id);
    return this.status
      ? toResult(this.status)
      : errAsync(new PaymentGatewayUnavailableError('not scripted'));
  }

  findByReference(
    reference: string
  ): ResultAsync<GatewayTransaction | null, PaymentGatewayUnavailableError> {
    this.lookups.push(`reference:${reference}`);
    return toResult(this.byReference);
  }
}
