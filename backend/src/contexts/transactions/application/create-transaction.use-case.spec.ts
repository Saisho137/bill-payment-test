import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { aCustomer, aGatewayTransaction } from '../../../../test/builders/checkout.builders';
import { aProduct } from '../../../../test/builders/product.builder';
import { FakePaymentGateway } from '../../../../test/fakes/fake-payment-gateway';
import { FixedClock, plainFingerprinter, sequentialIds } from '../../../../test/fakes/fixed-clock';
import { InMemoryCustomerRepository } from '../../../../test/fakes/in-memory-customer.repository';
import { InMemoryProductRepository } from '../../../../test/fakes/in-memory-product.repository';
import { InMemoryTransactionRepository } from '../../../../test/fakes/in-memory-transaction.repository';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import { InMemoryCache } from '../../../shared/infrastructure/cache/in-memory-cache';
import { InMemoryRateLimiter } from '../../../shared/infrastructure/rate-limit/in-memory-rate-limiter';
import { CustomerNotFoundError } from '../../customers/domain/customer.errors';
import { InvalidDeliveryAddressError } from '../../deliveries/domain/delivery.errors';
import { ProductNotFoundError } from '../../products/domain/product.errors';
import { FeesPolicy } from '../domain/fees.policy';
import {
  DuplicateReferenceError,
  IdempotencyKeyReusedError,
  InsufficientStockError,
  InvalidPaymentDetailsError,
  PaymentGatewayUnavailableError,
  PaymentRejectedError,
  QuoteChangedError,
  RequestInProgressError,
  TooManyPaymentAttemptsError
} from '../domain/transaction.errors';

import {
  CreateTransactionUseCase,
  type CreateTransactionInput
} from './create-transaction.use-case';
import { SyncTransactionUseCase } from './sync-transaction.use-case';

const KEY = '6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f';

describe('CreateTransactionUseCase', () => {
  const product = aProduct({ priceInCents: 10_000_00, stock: 3, reserved: 0 });
  const customer = aCustomer();
  let clock: FixedClock;
  let gateway: FakePaymentGateway;
  let customers: InMemoryCustomerRepository;
  let transactions: InMemoryTransactionRepository;
  let cache: InMemoryCache;
  let useCase: CreateTransactionUseCase;

  const input = (overrides: Partial<CreateTransactionInput> = {}): CreateTransactionInput => ({
    idempotencyKey: KEY,
    productId: product.id,
    quantity: 1,
    customerId: customer.id,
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
      installments: 2
    },
    acceptanceToken: 'acceptance-token-1',
    personalAuthToken: 'personal-token-1',
    expectedTotalInCents: 10_000_00 + 1_000,
    ...overrides
  });

  const build = (attemptsPerEmail = 5) =>
    new CreateTransactionUseCase({
      products: new InMemoryProductRepository([product]),
      customers,
      transactions,
      gateway,
      sync: new SyncTransactionUseCase(transactions, gateway, clock, undefined, () => 0),
      fees: new FeesPolicy(400, 600),
      cache,
      rateLimiter: new InMemoryRateLimiter(100),
      fingerprinter: plainFingerprinter,
      clock,
      ids: sequentialIds(),
      attemptsPerEmail
    });

  beforeEach(() => {
    clock = new FixedClock();
    gateway = new FakePaymentGateway();
    customers = new InMemoryCustomerRepository([customer]);
    transactions = new InMemoryTransactionRepository().withStock(product.id, 3);
    cache = new InMemoryCache(100);
    useCase = build();
  });

  it('reserves the stock, charges the token and links the gateway transaction', async () => {
    const { transaction, replayed } = (await useCase.execute(input()))._unsafeUnwrap();

    expect(replayed).toBe(false);
    expect(transaction).toMatchObject({
      status: 'PENDING',
      gatewayTransactionId: `gw-${transaction.reference}`,
      installments: 2,
      amounts: { totalInCents: 1_001_000 }
    });
    expect(transactions.stock.get(product.id)).toEqual({ stock: 3, reserved: 1 });
    expect(gateway.charges).toEqual([
      expect.objectContaining({
        reference: transaction.id,
        amountInCents: 1_001_000,
        cardToken: 'tok_test_12345_abcdef',
        acceptanceToken: 'acceptance-token-1',
        customer: expect.objectContaining({ email: 'ana.perez@example.com', legalIdType: 'CC' }),
        shipping: expect.objectContaining({ city: 'Medellín', region: 'Antioquia' })
      })
    ]);
  });

  it('applies an immediate final answer from the gateway', async () => {
    gateway.chargeOutcome = (request) => ({
      ok: aGatewayTransaction(
        {
          reference: request.reference,
          currency: 'COP',
          amounts: { totalInCents: request.amountInCents } as never
        },
        { status: 'APPROVED' }
      )
    });

    const { transaction } = (await useCase.execute(input()))._unsafeUnwrap();

    expect(transaction.status).toBe('APPROVED');
    expect(transactions.stock.get(product.id)).toEqual({ stock: 2, reserved: 0 });
  });

  describe('idempotency', () => {
    it('replays the same request without charging again (from the cache)', async () => {
      const first = (await useCase.execute(input()))._unsafeUnwrap();
      const second = (await useCase.execute(input()))._unsafeUnwrap();

      expect(second).toEqual({ transaction: first.transaction, replayed: true });
      expect(gateway.charges).toHaveLength(1);
    });

    it('replays from the database after a restart (empty cache)', async () => {
      const first = (await useCase.execute(input()))._unsafeUnwrap();
      cache = new InMemoryCache(100);

      const second = (await build().execute(input()))._unsafeUnwrap();

      expect(second).toEqual({ transaction: first.transaction, replayed: true });
    });

    it('rejects the same key with a different payload, from cache and database', async () => {
      await useCase.execute(input());

      expect((await useCase.execute(input({ quantity: 2 })))._unsafeUnwrapErr()).toBeInstanceOf(
        IdempotencyKeyReusedError
      );
      cache = new InMemoryCache(100);
      expect((await build().execute(input({ quantity: 2 })))._unsafeUnwrapErr()).toBeInstanceOf(
        IdempotencyKeyReusedError
      );
    });

    it('answers 409 to a duplicate that arrives while the first one is in flight', async () => {
      const [first, second] = await Promise.all([
        useCase.execute(input()),
        useCase.execute(input())
      ]);

      expect(first.isOk()).toBe(true);
      expect(second._unsafeUnwrapErr()).toBeInstanceOf(RequestInProgressError);
      expect(gateway.charges).toHaveLength(1);
    });

    it('replays when another instance stored the same key first', async () => {
      const first = (await useCase.execute(input()))._unsafeUnwrap();
      cache = new InMemoryCache(100);
      transactions.duplicateKeyOnCreate = true;
      const lateUseCase = build();
      // Simulates the race: the key is not visible on the first lookup
      const lookup = transactions.findByIdempotencyKey.bind(transactions);
      let calls = 0;
      transactions.findByIdempotencyKey = (key) => (calls++ === 0 ? lookup('none') : lookup(key));

      const replay = (await lateUseCase.execute(input()))._unsafeUnwrap();

      expect(replay.transaction.id).toBe(first.transaction.id);
    });

    it('reports in progress if the winner of the race is not visible yet', async () => {
      transactions.duplicateKeyOnCreate = true;

      expect((await useCase.execute(input()))._unsafeUnwrapErr()).toBeInstanceOf(
        RequestInProgressError
      );
    });

    it('releases the key after a validation error so the client can retry', async () => {
      expect((await useCase.execute(input({ quantity: 9 }))).isErr()).toBe(true);

      expect((await useCase.execute(input())).isOk()).toBe(true);
    });
  });

  describe('validation', () => {
    it.each([
      [
        'delivery',
        { delivery: { ...input().delivery, region: 'Texas' } },
        InvalidDeliveryAddressError
      ],
      ['payment', { payment: { ...input().payment, brand: 'AMEX' } }, InvalidPaymentDetailsError],
      ['customer', { customerId: 'missing' }, CustomerNotFoundError],
      ['product', { productId: 'missing' }, ProductNotFoundError],
      ['stock', { quantity: 4, expectedTotalInCents: 1 }, InsufficientStockError],
      ['total', { expectedTotalInCents: 1 }, QuoteChangedError]
    ])('rejects an invalid %s without reserving stock', async (_case, overrides, errorType) => {
      expect(
        (
          await useCase.execute(input(overrides as Partial<CreateTransactionInput>))
        )._unsafeUnwrapErr()
      ).toBeInstanceOf(errorType);
      expect(transactions.transactions.size).toBe(0);
      expect(gateway.charges).toEqual([]);
    });

    it('fails when the units were taken between the quote and the reservation', async () => {
      transactions.withStock(product.id, 3, 3);

      expect((await useCase.execute(input()))._unsafeUnwrapErr()).toBeInstanceOf(
        InsufficientStockError
      );
    });

    it('limits payment attempts per customer email', async () => {
      useCase = build(1);
      await useCase.execute(input());

      const error = (
        await useCase.execute(input({ idempotencyKey: '7f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f' }))
      )._unsafeUnwrapErr();

      expect(error).toBeInstanceOf(TooManyPaymentAttemptsError);
      expect(error.details).toEqual({ retryAfterSeconds: 900 });
    });

    it('propagates storage failures', async () => {
      transactions.failing = true;

      expect((await useCase.execute(input()))._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
    });
  });

  describe('when the charge fails', () => {
    it('finalizes as ERROR with the reason when the gateway rejects the request', async () => {
      gateway.chargeOutcome = () => ({
        err: new PaymentRejectedError('acceptance_token: ya fue usado')
      });

      const { transaction } = (await useCase.execute(input()))._unsafeUnwrap();

      expect(transaction).toMatchObject({
        status: 'ERROR',
        statusReason: 'acceptance_token: ya fue usado'
      });
      expect(transactions.stock.get(product.id)).toEqual({ stock: 3, reserved: 0 });
    });

    it('stays PENDING for the reconciler when the gateway is unavailable', async () => {
      gateway.chargeOutcome = () => ({ err: new PaymentGatewayUnavailableError('timeout') });

      const { transaction } = (await useCase.execute(input()))._unsafeUnwrap();

      expect(transaction).toMatchObject({ status: 'PENDING', gatewayTransactionId: null });
    });

    it('adopts the existing charge when a retry hits a duplicated reference', async () => {
      gateway.chargeOutcome = (request) => {
        gateway.byReference = {
          ok: aGatewayTransaction(
            {
              reference: request.reference,
              currency: 'COP',
              amounts: { totalInCents: request.amountInCents } as never
            },
            { id: 'gw-first', status: 'DECLINED' }
          )
        };
        return { err: new DuplicateReferenceError(request.reference) };
      };

      const { transaction } = (await useCase.execute(input()))._unsafeUnwrap();

      expect(transaction).toMatchObject({ gatewayTransactionId: 'gw-first', status: 'DECLINED' });
    });

    it('charges with the customer loaded during validation, without a second lookup', async () => {
      const findById = jest.spyOn(customers, 'findById');

      (await useCase.execute(input()))._unsafeUnwrap();

      expect(findById).toHaveBeenCalledTimes(1);
      expect(gateway.charges[0]?.customer).toEqual({
        email: customer.email,
        fullName: customer.fullName,
        phone: customer.phone,
        legalIdType: customer.legalIdType,
        legalId: customer.legalId
      });
    });
  });
});
