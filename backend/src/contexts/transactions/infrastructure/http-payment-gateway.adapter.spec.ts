import { describe, expect, it, jest } from '@jest/globals';

import { anAddress } from '../../../../test/builders/checkout.builders';
import { ResilientHttpClient } from '../../../shared/infrastructure/http/resilient-http-client';
import { CircuitBreaker } from '../../../shared/infrastructure/resilience/circuit-breaker';
import type { ChargeRequest } from '../domain/payment-gateway.port';
import {
  DuplicateReferenceError,
  PaymentGatewayUnavailableError,
  PaymentRejectedError
} from '../domain/transaction.errors';

import { CHARGE_SEND_OPTIONS, HttpPaymentGatewayAdapter } from './http-payment-gateway.adapter';
import { integritySignature } from './integrity-signature';

const CONFIG = {
  baseUrl: 'https://gateway.test/v1',
  publicKey: 'pub_test_key',
  privateKey: 'prv_test_key',
  integritySecret: 'integrity_secret'
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const remoteTransaction = {
  id: 'gw-1',
  reference: 'ref-1',
  status: 'PENDING',
  status_message: null,
  amount_in_cents: 1_001_000,
  currency: 'COP'
};

const charge: ChargeRequest = {
  reference: 'ref-1',
  amountInCents: 1_001_000,
  currency: 'COP',
  cardToken: 'tok_test_1',
  installments: 2,
  acceptanceToken: 'acc',
  personalAuthToken: 'per',
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Pérez',
    phone: '3001234567',
    legalIdType: 'CC',
    legalId: '1020304050'
  },
  shipping: { ...anAddress(), postalCode: '050021' }
};

const setup = (...responses: Response[]) => {
  const fetchMock = jest.fn<typeof fetch>();
  responses.forEach((response) => fetchMock.mockResolvedValueOnce(response));
  const breaker = new CircuitBreaker({ failureThreshold: 2, openMs: 60_000 });
  const http = new ResilientHttpClient(
    { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1, timeoutMs: 1_000, budgetMs: 5_000 },
    { fetch: fetchMock }
  );
  return { adapter: new HttpPaymentGatewayAdapter(CONFIG, http, breaker), fetchMock, breaker };
};

const requestOf = (fetchMock: jest.Mock<typeof fetch>, call = 0) => {
  const [url, init] = fetchMock.mock.calls[call] ?? [];
  return {
    url: url as string,
    init: init as RequestInit & { headers: Record<string, string>; body: string }
  };
};

describe('HttpPaymentGatewayAdapter', () => {
  it('reads both consent tokens with the public key', async () => {
    const { adapter, fetchMock } = setup(
      json({
        data: {
          presigned_acceptance: { acceptance_token: 'acc', permalink: 'https://t/terms.pdf' },
          presigned_personal_data_auth: { acceptance_token: 'per', permalink: 'https://t/data.pdf' }
        }
      })
    );

    expect((await adapter.getAcceptanceTokens())._unsafeUnwrap()).toEqual({
      acceptanceToken: 'acc',
      acceptancePermalink: 'https://t/terms.pdf',
      personalAuthToken: 'per',
      personalAuthPermalink: 'https://t/data.pdf'
    });
    expect(requestOf(fetchMock).url).toBe('https://gateway.test/v1/merchants/info');
    expect(requestOf(fetchMock).init.headers).toMatchObject({
      'x-merchant-public-key': 'pub_test_key'
    });
  });

  it.each([
    ['missing tokens', {}],
    [
      'a non-https permalink',
      {
        presigned_acceptance: { acceptance_token: 'acc', permalink: 'javascript:alert(1)' },
        presigned_personal_data_auth: { acceptance_token: 'per', permalink: 'http://t/data.pdf' }
      }
    ]
  ])('reports an unexpected merchant answer (%s) as unavailable', async (_case, data) => {
    const { adapter } = setup(json({ data }));

    expect((await adapter.getAcceptanceTokens())._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });

  it('reads the tokenization key with the public key', async () => {
    const { adapter, fetchMock } = setup(json({ data: { publicKey: 'PEM' } }), json({ data: {} }));

    expect((await adapter.getTokenizationKey())._unsafeUnwrap()).toBe('PEM');
    expect(requestOf(fetchMock).url).toBe('https://gateway.test/v1/tokens/keys/tokenization');
    expect(requestOf(fetchMock).init.headers).toMatchObject({
      Authorization: 'Bearer pub_test_key'
    });
    expect((await adapter.getTokenizationKey())._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });

  it('charges with the private key, the integrity signature and customer/shipping data', async () => {
    const { adapter, fetchMock } = setup(json({ data: remoteTransaction }, 201));

    const result = (await adapter.charge(charge))._unsafeUnwrap();

    expect(result).toEqual({
      id: 'gw-1',
      reference: 'ref-1',
      status: 'PENDING',
      statusMessage: null,
      amountInCents: 1_001_000,
      currency: 'COP'
    });
    const { url, init } = requestOf(fetchMock);
    expect(url).toBe('https://gateway.test/v1/transactions');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer prv_test_key' });
    expect(JSON.parse(init.body)).toEqual({
      amount_in_cents: 1_001_000,
      currency: 'COP',
      reference: 'ref-1',
      signature: integritySignature('ref-1', 1_001_000, 'COP', 'integrity_secret'),
      customer_email: 'ana@example.com',
      acceptance_token: 'acc',
      accept_personal_auth: 'per',
      payment_method: { type: 'CARD', token: 'tok_test_1', installments: 2 },
      customer_data: {
        full_name: 'Ana Pérez',
        phone_number: '3001234567',
        legal_id: '1020304050',
        legal_id_type: 'CC'
      },
      shipping_address: {
        address_line_1: 'Calle 10 # 43-12',
        country: 'CO',
        region: 'Antioquia',
        city: 'Medellín',
        name: 'Ana Pérez',
        phone_number: '3001234567',
        postal_code: '050021'
      }
    });
  });

  it('omits the postal code when there is none', async () => {
    const { adapter, fetchMock } = setup(json({ data: remoteTransaction }, 201));

    await adapter.charge({ ...charge, shipping: anAddress() });

    expect(JSON.parse(requestOf(fetchMock).init.body).shipping_address).not.toHaveProperty(
      'postal_code'
    );
  });

  it('charges in a single attempt with a longer timeout, even under a retrying policy', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(json({}, 503));
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const adapter = new HttpPaymentGatewayAdapter(
      CONFIG,
      new ResilientHttpClient(
        { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 1, timeoutMs: 1_000, budgetMs: 60_000 },
        { fetch: fetchMock, sleep: () => Promise.resolve() }
      ),
      new CircuitBreaker({ failureThreshold: 5, openMs: 60_000 })
    );

    const error = (await adapter.charge(charge))._unsafeUnwrapErr();

    // A retry would reuse the single-use acceptance token: the reconciler recovers instead
    expect(error).toBeInstanceOf(PaymentGatewayUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(CHARGE_SEND_OPTIONS.timeoutMs);
    timeout.mockRestore();
  });

  it('detects a duplicated reference (a retried charge)', async () => {
    const { adapter } = setup(
      json(
        {
          error: {
            type: 'INPUT_VALIDATION_ERROR',
            messages: { reference: ['La referencia ya ha sido usada'] }
          }
        },
        422
      )
    );

    expect((await adapter.charge(charge))._unsafeUnwrapErr()).toBeInstanceOf(
      DuplicateReferenceError
    );
  });

  it.each([
    [
      json(
        {
          error: {
            type: 'INPUT_VALIDATION_ERROR',
            messages: { acceptance_token: ['ya fue usado'] }
          }
        },
        422
      ),
      'acceptance_token: ya fue usado'
    ],
    [json({ error: { type: 'NOT_FOUND_ERROR', reason: 'token' } }, 404), 'NOT_FOUND_ERROR'],
    [json({ error: { reason: 'Invalid key' } }, 401), 'Invalid key'],
    [json('unexpected', 400), 'HTTP 400']
  ])('turns a refusal into PaymentRejectedError (%#)', async (response, reason) => {
    const { adapter } = setup(response);

    const error = (await adapter.charge(charge))._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(PaymentRejectedError);
    expect((error as PaymentRejectedError).reason).toBe(reason);
  });

  it('turns outages into unavailable and opens the circuit', async () => {
    const { adapter, breaker, fetchMock } = setup(json({}, 503), json({}, 502));

    expect((await adapter.charge(charge))._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
    expect((await adapter.getTransaction('gw-1'))._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
    expect(breaker.state).toBe('OPEN');

    const failFast = (await adapter.charge(charge))._unsafeUnwrapErr();
    expect(failFast.message).toContain('circuit open');
    expect((await adapter.findByReference('ref-1'))._unsafeUnwrapErr().message).toContain(
      'circuit open'
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reads a transaction by id and validates the answer', async () => {
    const { adapter, fetchMock } = setup(
      json({ data: { ...remoteTransaction, status: 'APPROVED', status_message: 'OK' } }),
      json({ data: { id: 'gw-1' } })
    );

    expect((await adapter.getTransaction('gw 1'))._unsafeUnwrap()).toMatchObject({
      status: 'APPROVED',
      statusMessage: 'OK'
    });
    expect(requestOf(fetchMock).url).toBe('https://gateway.test/v1/transactions/gw%201');
    expect((await adapter.getTransaction('gw-1'))._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });

  it('finds a transaction by reference, or nothing', async () => {
    const { adapter, fetchMock } = setup(
      json({ data: [remoteTransaction] }),
      json({ data: [] }),
      json({ data: 'nope' })
    );

    expect((await adapter.findByReference('ref 1'))._unsafeUnwrap()?.id).toBe('gw-1');
    expect(requestOf(fetchMock).url).toBe('https://gateway.test/v1/transactions?reference=ref%201');
    expect((await adapter.findByReference('ref-1'))._unsafeUnwrap()).toBeNull();
    expect((await adapter.findByReference('ref-1'))._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });

  it('fails a charge with an unexpected successful answer', async () => {
    const { adapter } = setup(json({ data: { id: 1 } }, 201));

    expect((await adapter.charge(charge))._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });
});
