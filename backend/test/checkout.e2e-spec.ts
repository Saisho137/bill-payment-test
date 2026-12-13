import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import { CUSTOMER_REPOSITORY } from '../src/contexts/customers/domain/customer.repository';
import { DELIVERY_REPOSITORY } from '../src/contexts/deliveries/domain/delivery.repository';
import { PRODUCT_REPOSITORY } from '../src/contexts/products/domain/product.repository';
import { PAYMENT_GATEWAY } from '../src/contexts/transactions/domain/payment-gateway.port';
import { TRANSACTION_REPOSITORY } from '../src/contexts/transactions/domain/transaction.repository';
import { okAsync } from '../src/shared/domain/result';

import { aGatewayTransaction } from './builders/checkout.builders';
import { aProduct } from './builders/product.builder';
import { createTestApp } from './create-test-app';
import { FakePaymentGateway } from './fakes/fake-payment-gateway';
import { InMemoryCustomerRepository } from './fakes/in-memory-customer.repository';
import { InMemoryProductRepository } from './fakes/in-memory-product.repository';
import { InMemoryTransactionRepository } from './fakes/in-memory-transaction.repository';

const product = aProduct({ priceInCents: 11_990_000, stock: 3, reserved: 0 });
const QUOTE_TOTAL = 11_990_000 + 350_000 + 900_000;

const customerBody = {
  email: 'ana.perez@example.com',
  fullName: 'Ana Pérez',
  phone: '3001234567',
  legalIdType: 'CC',
  legalId: '1020304050'
};

interface Fakes {
  gateway: FakePaymentGateway;
  customers: InMemoryCustomerRepository;
  transactions: InMemoryTransactionRepository;
}

async function startApp(
  env: Record<string, string> = {}
): Promise<{ app: NestExpressApplication } & Fakes> {
  const gateway = new FakePaymentGateway();
  const customers = new InMemoryCustomerRepository();
  const transactions = new InMemoryTransactionRepository().withStock(product.id, 3);
  const app = await createTestApp(env, [
    [PRODUCT_REPOSITORY, new InMemoryProductRepository([product])],
    [CUSTOMER_REPOSITORY, customers],
    [TRANSACTION_REPOSITORY, transactions],
    [PAYMENT_GATEWAY, gateway],
    [
      DELIVERY_REPOSITORY,
      {
        findById: (id: string) =>
          okAsync(
            [...transactions.transactions.values()].find((tx) => tx.delivery.id === id)?.delivery ??
              null
          )
      }
    ]
  ]);
  return { app, gateway, customers, transactions };
}

const uuid = (n: number) => `6f1c2a4e-3b5d-4c7e-9f10-${String(n).padStart(12, '0')}`;

describe('Checkout API (e2e)', () => {
  let app: NestExpressApplication;
  let fakes: Fakes;
  let customerId: string;

  const payment = (overrides: Record<string, unknown> = {}) => ({
    productId: product.id,
    quantity: 1,
    customerId,
    delivery: {
      recipientName: 'Ana Pérez',
      phone: '3001234567',
      addressLine: 'Calle 10 # 43-12',
      city: 'Medellín',
      region: 'Antioquia'
    },
    payment: {
      cardToken: 'tok_test_12345_abcdef',
      brand: 'VISA',
      lastFour: '4242',
      installments: 1
    },
    acceptanceToken: 'acceptance-token-1',
    personalAuthToken: 'personal-token-1',
    expectedTotalInCents: QUOTE_TOTAL,
    ...overrides
  });

  const pay = (key: string, body: object = payment()) =>
    request(app.getHttpServer())
      .post('/api/v1/transactions')
      .set('Idempotency-Key', key)
      .send(body);

  beforeAll(async () => {
    // This suite pays more often than the real limits allow (they are tested separately)
    ({ app, ...fakes } = await startApp({
      RATE_LIMIT_PAYMENT_PER_10_MINUTES: '100',
      RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES: '100'
    }));
    const response = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .send(customerBody)
      .expect(201);
    customerId = (response.body as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('customers', () => {
    it('reuses an existing email and answers exactly like a new registration', async () => {
      const again = await request(app.getHttpServer())
        .post('/api/v1/customers')
        .send({ ...customerBody, email: 'ANA.PEREZ@example.com', fullName: 'Otra Persona' })
        .expect(201);

      expect(again.body).toEqual({ id: customerId });
      const stored = await fakes.customers.findById(customerId);
      expect(stored._unsafeUnwrap()?.fullName).toBe(customerBody.fullName);
    });

    it('validates the request shape and the domain rules', async () => {
      const shape = await request(app.getHttpServer())
        .post('/api/v1/customers')
        .send({ ...customerBody, legalIdType: 'XX', extra: true })
        .expect(400);
      expect((shape.body as { errors: string[] }).errors).toEqual(
        expect.arrayContaining(['property extra should not exist'])
      );

      const domain = await request(app.getHttpServer())
        .post('/api/v1/customers')
        .send({ ...customerBody, email: 'b@example.com', phone: '6011234567' })
        .expect(422);
      expect(domain.body).toMatchObject({ code: 'INVALID_CUSTOMER', field: 'phone' });
    });

    it('does not expose customers by id', async () => {
      await request(app.getHttpServer()).get(`/api/v1/customers/${customerId}`).expect(404);
    });
  });

  describe('summary', () => {
    it('quotes product amount, base fee and delivery fee', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/checkout/quote')
        .query({ productId: product.id, quantity: '1' })
        .expect(200);

      expect(response.body).toMatchObject({
        baseFeeInCents: 350_000,
        deliveryFeeInCents: 900_000,
        totalInCents: QUOTE_TOTAL
      });
    });

    it('rejects an invalid quantity', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/checkout/quote')
        .query({ productId: product.id, quantity: '9' })
        .expect(400);
    });

    it('relays the public tokenization key', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/payment-gateway/tokenization-key')
        .expect(200);

      expect(response.body).toEqual({ publicKey: expect.stringContaining('BEGIN PUBLIC KEY') });
    });

    it('serves fresh acceptance tokens', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/payment-gateway/acceptance-tokens')
        .expect(200);

      expect(response.body).toMatchObject({
        acceptanceToken: 'acceptance-token-1',
        personalAuthToken: 'personal-token-1'
      });
    });
  });

  describe('payment', () => {
    beforeEach(() => {
      fakes.gateway.chargeOutcome = null;
    });

    it('requires a UUID v4 Idempotency-Key', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/transactions')
        .send(payment())
        .expect(400);

      expect((response.body as { errors: string[] }).errors).toEqual([
        'Idempotency-Key header must be a UUID v4'
      ]);
    });

    it('creates the transaction, then replays it for the same key', async () => {
      const created = await pay(uuid(1)).expect(201);
      const body = created.body as { id: string; status: string; delivery: { id: string } };

      expect(body).toMatchObject({
        status: 'PENDING',
        quantity: 1,
        amounts: { totalInCents: QUOTE_TOTAL },
        card: { brand: 'VISA', lastFour: '4242' },
        delivery: { status: 'PENDING', city: 'Medellín', recipient: 'Ana P.' }
      });
      const replay = await pay(uuid(1)).expect(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect((replay.body as { id: string }).id).toBe(body.id);

      await pay(uuid(1), payment({ quantity: 2, expectedTotalInCents: 1 })).expect(422);
      await request(app.getHttpServer()).get(`/api/v1/deliveries/${body.delivery.id}`).expect(200);
      await request(app.getHttpServer())
        .get('/api/v1/transactions')
        .set('Idempotency-Key', uuid(1))
        .expect(200);
    });

    it('refreshes a pending transaction from the gateway when polled', async () => {
      const created = (await pay(uuid(2)).expect(201)).body as { id: string };
      const stored = fakes.transactions.transactions.get(created.id)!;
      // The next check was scheduled with backoff: make it due now
      fakes.transactions.save({ ...stored, nextSyncAt: new Date(0) });
      fakes.gateway.status = { ok: aGatewayTransaction(stored) };

      const polled = await request(app.getHttpServer())
        .get(`/api/v1/transactions/${created.id}`)
        .expect(200);

      expect(polled.body).toMatchObject({ status: 'APPROVED', delivery: { status: 'ASSIGNED' } });
    });

    it('answers 409 when the total changed and when the stock ran out', async () => {
      const changed = await pay(uuid(3), payment({ expectedTotalInCents: 1 })).expect(409);
      expect(changed.body).toMatchObject({ code: 'QUOTE_CHANGED', totalInCents: QUOTE_TOTAL });

      const outOfStock = await pay(uuid(4), payment({ quantity: 5 })).expect(409);
      expect(outOfStock.body).toMatchObject({ code: 'OUT_OF_STOCK' });
    });

    it('validates nested payment and delivery data', async () => {
      const response = await pay(
        uuid(5),
        payment({ payment: { cardToken: 'x', brand: 'AMEX', lastFour: '1', installments: 99 } })
      ).expect(400);

      expect((response.body as { errors: string[] }).errors.length).toBeGreaterThanOrEqual(3);
    });

    it('answers 404 for unknown transactions, keys and deliveries', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/transactions/${uuid(998)}`)
        .expect(404);
      await request(app.getHttpServer())
        .get('/api/v1/transactions')
        .set('Idempotency-Key', uuid(998))
        .expect(404);
      await request(app.getHttpServer())
        .get('/api/v1/transactions')
        .query({ idempotencyKey: uuid(998) })
        .expect(400);
      await request(app.getHttpServer())
        .get(`/api/v1/deliveries/${uuid(998)}`)
        .expect(404);
    });
  });
});

describe('Payment rate limits (e2e)', () => {
  it('limits payment attempts per session and per customer email, with Retry-After', async () => {
    const { app } = await startApp({
      RATE_LIMIT_PAYMENT_PER_10_MINUTES: '2',
      RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES: '1'
    });
    const customer = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .send(customerBody)
      .expect(201);
    const body = {
      productId: product.id,
      quantity: 1,
      customerId: (customer.body as { id: string }).id,
      delivery: {
        recipientName: 'Ana Pérez',
        phone: '3001234567',
        addressLine: 'Calle 10 # 43-12',
        city: 'Medellín',
        region: 'Antioquia'
      },
      payment: {
        cardToken: 'tok_test_12345_abcdef',
        brand: 'VISA',
        lastFour: '4242',
        installments: 1
      },
      acceptanceToken: 'acceptance-token-1',
      personalAuthToken: 'personal-token-1',
      expectedTotalInCents: QUOTE_TOTAL
    };
    const post = (key: string) =>
      request(app.getHttpServer())
        .post('/api/v1/transactions')
        .set('Idempotency-Key', key)
        .send(body);

    await post(uuid(10)).expect(201);
    const byEmail = await post(uuid(11)).expect(429);
    expect(byEmail.body).toMatchObject({ code: 'TOO_MANY_PAYMENT_ATTEMPTS' });
    expect(byEmail.headers['retry-after']).toBe('900');

    const bySession = await post(uuid(12)).expect(429);
    expect(bySession.body).toMatchObject({ code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 600 });
    expect(bySession.headers['retry-after']).toBe('600');

    await app.close();
  });
});
