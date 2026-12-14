import { z } from 'zod';

import { errAsync, okAsync, type ResultAsync } from '../../../shared/domain/result';
import type {
  HttpFailure,
  HttpRequest,
  HttpResponse,
  ResilientHttpClient,
  SendOptions
} from '../../../shared/infrastructure/http/resilient-http-client';
import type { CircuitBreaker } from '../../../shared/infrastructure/resilience/circuit-breaker';
import type {
  AcceptanceTokens,
  ChargeError,
  ChargeRequest,
  GatewayTransaction,
  PaymentGateway
} from '../domain/payment-gateway.port';
import { TRANSACTION_STATUSES } from '../domain/transaction-status';
import {
  DuplicateReferenceError,
  PaymentGatewayUnavailableError,
  PaymentRejectedError
} from '../domain/transaction.errors';

import { integritySignature } from './integrity-signature';

/** The sandbox sometimes takes more than 4 s to charge; still far below CloudFront's 30 s */
export const CHARGE_SEND_OPTIONS = { retry: false, timeoutMs: 10_000 } satisfies SendOptions;

/** The checkout renders these links: only https URLs from the gateway are accepted */
const HTTPS_URL = z.url({ protocol: /^https$/ });

export interface PaymentGatewayConfig {
  readonly baseUrl: string;
  readonly publicKey: string;
  readonly privateKey: string;
  readonly integritySecret: string;
}

/* Gateway answers are external input: parsed, never trusted */
const merchantSchema = z.object({
  data: z.object({
    presigned_acceptance: z.object({ acceptance_token: z.string(), permalink: HTTPS_URL }),
    presigned_personal_data_auth: z.object({ acceptance_token: z.string(), permalink: HTTPS_URL })
  })
});

const transactionSchema = z.object({
  id: z.string(),
  reference: z.string(),
  status: z.enum(TRANSACTION_STATUSES),
  status_message: z.string().nullish(),
  amount_in_cents: z.number().int(),
  currency: z.string()
});

const errorSchema = z.object({
  error: z.object({
    type: z.string().optional(),
    reason: z.string().optional(),
    messages: z.record(z.string(), z.array(z.string())).optional()
  })
});

const toGatewayTransaction = (data: z.infer<typeof transactionSchema>): GatewayTransaction => ({
  id: data.id,
  reference: data.reference,
  status: data.status,
  statusMessage: data.status_message ?? null,
  amountInCents: data.amount_in_cents,
  currency: data.currency
});

const describeFailure = (failure: HttpFailure): string =>
  failure.kind === 'status' ? `HTTP ${failure.status}` : failure.kind;

/** A 4xx (other than timeouts/rate limits) is the gateway refusing the request, not an outage */
const isClientError = (failure: HttpFailure): failure is Extract<HttpFailure, { kind: 'status' }> =>
  failure.kind === 'status' &&
  failure.status >= 400 &&
  failure.status < 500 &&
  ![408, 429].includes(failure.status);

/**
 * HTTP adapter for the card payment gateway: public key for merchant data, private key for
 * charges and lookups. Transient failures are retried by the HTTP client and counted by the
 * circuit breaker, which fails fast while the gateway is down.
 */
export class HttpPaymentGatewayAdapter implements PaymentGateway {
  constructor(
    private readonly config: PaymentGatewayConfig,
    private readonly http: ResilientHttpClient,
    private readonly breaker: CircuitBreaker
  ) {}

  getAcceptanceTokens(): ResultAsync<AcceptanceTokens, PaymentGatewayUnavailableError> {
    return this.call({
      method: 'GET',
      url: `${this.config.baseUrl}/merchants/info`,
      headers: { 'x-merchant-public-key': this.config.publicKey }
    }).andThen((response) => {
      const parsed = merchantSchema.safeParse(response.body);
      if (!parsed.success) {
        return errAsync(new PaymentGatewayUnavailableError('unexpected merchant response'));
      }
      const { presigned_acceptance: terms, presigned_personal_data_auth: personal } =
        parsed.data.data;
      return okAsync({
        acceptanceToken: terms.acceptance_token,
        acceptancePermalink: terms.permalink,
        personalAuthToken: personal.acceptance_token,
        personalAuthPermalink: personal.permalink
      });
    });
  }

  getTokenizationKey(): ResultAsync<string, PaymentGatewayUnavailableError> {
    return this.call({
      method: 'GET',
      url: `${this.config.baseUrl}/tokens/keys/tokenization`,
      headers: { Authorization: `Bearer ${this.config.publicKey}` }
    }).andThen((response) => {
      const parsed = z
        .object({ data: z.object({ publicKey: z.string().min(1) }) })
        .safeParse(response.body);
      return parsed.success
        ? okAsync(parsed.data.data.publicKey)
        : errAsync(new PaymentGatewayUnavailableError('unexpected tokenization key response'));
    });
  }

  charge(request: ChargeRequest): ResultAsync<GatewayTransaction, ChargeError> {
    const body = {
      amount_in_cents: request.amountInCents,
      currency: request.currency,
      reference: request.reference,
      signature: integritySignature(
        request.reference,
        request.amountInCents,
        request.currency,
        this.config.integritySecret
      ),
      customer_email: request.customer.email,
      acceptance_token: request.acceptanceToken,
      accept_personal_auth: request.personalAuthToken,
      payment_method: {
        type: 'CARD',
        token: request.cardToken,
        installments: request.installments
      },
      customer_data: {
        full_name: request.customer.fullName,
        phone_number: request.customer.phone,
        legal_id: request.customer.legalId,
        legal_id_type: request.customer.legalIdType
      },
      shipping_address: {
        address_line_1: request.shipping.addressLine,
        country: 'CO',
        region: request.shipping.region,
        city: request.shipping.city,
        name: request.shipping.recipientName,
        phone_number: request.shipping.phone,
        ...(request.shipping.postalCode ? { postal_code: request.shipping.postalCode } : {})
      }
    };
    // One attempt only: the acceptance token is single-use, so a retry of a request the gateway
    // already processed is rejected for the token (not as a duplicate reference) and would hide a
    // real charge. A timeout or 5xx leaves the transaction PENDING; the reconciler then looks the
    // charge up by reference and, if none appears before the submission deadline, finalizes it as
    // ERROR (the card token cannot be reused, so it is never resubmitted)
    return this.send(
      {
        method: 'POST',
        url: `${this.config.baseUrl}/transactions`,
        headers: this.privateAuth(),
        body
      },
      CHARGE_SEND_OPTIONS
    )
      .mapErr((failure): ChargeError => this.toChargeError(failure, request.reference))
      .andThen((response) => this.parseTransaction(response.body));
  }

  getTransaction(id: string): ResultAsync<GatewayTransaction, PaymentGatewayUnavailableError> {
    return this.call({
      method: 'GET',
      url: `${this.config.baseUrl}/transactions/${encodeURIComponent(id)}`,
      headers: this.privateAuth()
    }).andThen((response) => this.parseTransaction(response.body));
  }

  findByReference(
    reference: string
  ): ResultAsync<GatewayTransaction | null, PaymentGatewayUnavailableError> {
    return this.call({
      method: 'GET',
      url: `${this.config.baseUrl}/transactions?reference=${encodeURIComponent(reference)}`,
      headers: this.privateAuth()
    }).andThen((response) => {
      const parsed = z.object({ data: z.array(transactionSchema) }).safeParse(response.body);
      if (!parsed.success) {
        return errAsync(new PaymentGatewayUnavailableError('unexpected search response'));
      }
      const [first] = parsed.data.data;
      return okAsync(first ? toGatewayTransaction(first) : null);
    });
  }

  private privateAuth(): Record<string, string> {
    return { Authorization: `Bearer ${this.config.privateKey}` };
  }

  /** Every call goes through the circuit breaker; only outages count as failures */
  private send(
    request: HttpRequest,
    options?: SendOptions
  ): ResultAsync<HttpResponse, HttpFailure | 'circuit-open'> {
    return this.breaker.execute<HttpResponse, HttpFailure | 'circuit-open'>(
      () => this.http.send(request, options),
      (failure) => failure !== 'circuit-open' && !isClientError(failure),
      () => 'circuit-open'
    );
  }

  private call(request: HttpRequest): ResultAsync<HttpResponse, PaymentGatewayUnavailableError> {
    return this.send(request).mapErr(
      (failure) =>
        new PaymentGatewayUnavailableError(
          failure === 'circuit-open' ? 'circuit open' : describeFailure(failure),
          failure
        )
    );
  }

  private parseTransaction(
    body: unknown
  ): ResultAsync<GatewayTransaction, PaymentGatewayUnavailableError> {
    const parsed = z.object({ data: transactionSchema }).safeParse(body);
    return parsed.success
      ? okAsync(toGatewayTransaction(parsed.data.data))
      : errAsync(new PaymentGatewayUnavailableError('unexpected transaction response'));
  }

  private toChargeError(failure: HttpFailure | 'circuit-open', reference: string): ChargeError {
    if (failure === 'circuit-open') {
      return new PaymentGatewayUnavailableError('circuit open');
    }
    if (!isClientError(failure)) {
      return new PaymentGatewayUnavailableError(describeFailure(failure), failure);
    }
    const parsed = errorSchema.safeParse(failure.body);
    const messages = parsed.success ? (parsed.data.error.messages ?? {}) : {};
    if (failure.status === 422 && messages['reference']) {
      return new DuplicateReferenceError(reference);
    }
    const detail = Object.entries(messages)
      .map(([field, errors]) => `${field}: ${errors.join(', ')}`)
      .join('; ');
    const type = parsed.success ? (parsed.data.error.type ?? parsed.data.error.reason) : undefined;
    return new PaymentRejectedError(detail || type || `HTTP ${failure.status}`);
  }
}
