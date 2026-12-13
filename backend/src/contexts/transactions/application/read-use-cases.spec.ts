import { beforeEach, describe, expect, it } from '@jest/globals';

import { aGatewayTransaction, aTransaction } from '../../../../test/builders/checkout.builders';
import { aProduct } from '../../../../test/builders/product.builder';
import { FakePaymentGateway } from '../../../../test/fakes/fake-payment-gateway';
import { FixedClock } from '../../../../test/fakes/fixed-clock';
import { InMemoryProductRepository } from '../../../../test/fakes/in-memory-product.repository';
import { InMemoryTransactionRepository } from '../../../../test/fakes/in-memory-transaction.repository';
import { InMemoryCache } from '../../../shared/infrastructure/cache/in-memory-cache';
import { ProductNotFoundError } from '../../products/domain/product.errors';
import { FeesPolicy } from '../domain/fees.policy';
import {
  PaymentGatewayUnavailableError,
  TransactionNotFoundError
} from '../domain/transaction.errors';

import { GetAcceptanceTokensUseCase } from './get-acceptance-tokens.use-case';
import { GetQuoteUseCase } from './get-quote.use-case';
import { GetTokenizationKeyUseCase } from './get-tokenization-key.use-case';
import { GetTransactionUseCase } from './get-transaction.use-case';
import { ReconcilePendingTransactionsUseCase } from './reconcile-pending-transactions.use-case';
import { SyncTransactionUseCase } from './sync-transaction.use-case';

describe('GetQuoteUseCase', () => {
  const product = aProduct();
  const useCase = new GetQuoteUseCase(
    new InMemoryProductRepository([product]),
    new FeesPolicy(100, 200)
  );

  it('quotes an existing product', async () => {
    const quote = (await useCase.execute({ productId: product.id, quantity: 1 }))._unsafeUnwrap();

    expect(quote.totalInCents).toBe(product.priceInCents + 300);
  });

  it('fails for an unknown product', async () => {
    expect(
      (await useCase.execute({ productId: 'missing', quantity: 1 }))._unsafeUnwrapErr()
    ).toBeInstanceOf(ProductNotFoundError);
  });
});

describe('GetAcceptanceTokensUseCase', () => {
  it('asks the gateway every time (tokens are single-use)', async () => {
    const gateway = new FakePaymentGateway();
    const useCase = new GetAcceptanceTokensUseCase(gateway);

    expect((await useCase.execute())._unsafeUnwrap().acceptanceToken).toBe('acceptance-token-1');
    gateway.acceptance = { err: new PaymentGatewayUnavailableError('down') };
    expect((await useCase.execute())._unsafeUnwrapErr()).toBeInstanceOf(
      PaymentGatewayUnavailableError
    );
  });
});

describe('GetTokenizationKeyUseCase', () => {
  it('relays the public key and caches it', async () => {
    const gateway = new FakePaymentGateway();
    const useCase = new GetTokenizationKeyUseCase(gateway, new InMemoryCache(10));

    const first = (await useCase.execute())._unsafeUnwrap();
    gateway.tokenizationKey = { err: new PaymentGatewayUnavailableError('down') };

    expect((await useCase.execute())._unsafeUnwrap()).toBe(first);
  });

  it('propagates an unavailable gateway when nothing is cached', async () => {
    const gateway = new FakePaymentGateway();
    gateway.tokenizationKey = { err: new PaymentGatewayUnavailableError('down') };

    expect(
      (await new GetTokenizationKeyUseCase(gateway, new InMemoryCache(10)).execute()).isErr()
    ).toBe(true);
  });
});

describe('GetTransactionUseCase and ReconcilePendingTransactionsUseCase', () => {
  let clock: FixedClock;
  let gateway: FakePaymentGateway;
  let repository: InMemoryTransactionRepository;
  let sync: SyncTransactionUseCase;
  const pending = aTransaction({ gatewayTransactionId: 'gw-123' });

  beforeEach(() => {
    clock = new FixedClock();
    gateway = new FakePaymentGateway();
    repository = new InMemoryTransactionRepository()
      .withStock(pending.productId, 5, 1)
      .save(pending);
    sync = new SyncTransactionUseCase(repository, gateway, clock, undefined, () => 0.5);
  });

  it('refreshes a PENDING transaction whose check is due', async () => {
    gateway.status = { ok: aGatewayTransaction(pending) };
    const useCase = new GetTransactionUseCase(repository, sync, clock);

    expect((await useCase.execute({ id: pending.id }))._unsafeUnwrap().status).toBe('APPROVED');
  });

  it('does not call the gateway before the next check is due', async () => {
    repository.save({ ...pending, nextSyncAt: new Date(clock.now().getTime() + 60_000) });
    const useCase = new GetTransactionUseCase(repository, sync, clock);

    expect(
      (await useCase.execute({ idempotencyKey: pending.idempotencyKey }))._unsafeUnwrap().status
    ).toBe('PENDING');
    expect(gateway.lookups).toEqual([]);
  });

  it('fails when the transaction does not exist', async () => {
    const useCase = new GetTransactionUseCase(repository, sync, clock);

    expect((await useCase.execute({ id: 'missing' }))._unsafeUnwrapErr()).toBeInstanceOf(
      TransactionNotFoundError
    );
    expect(
      (await useCase.execute({ idempotencyKey: 'missing' }))._unsafeUnwrapErr()
    ).toBeInstanceOf(TransactionNotFoundError);
  });

  it('reconciles the due batch and reports the outcome', async () => {
    const stillPending = aTransaction({
      id: 'still',
      reference: 'still',
      gatewayTransactionId: 'gw-still'
    });
    repository.save(stillPending);
    gateway.status = { ok: aGatewayTransaction(pending) };

    const report = (
      await new ReconcilePendingTransactionsUseCase(repository, sync, clock).execute()
    )._unsafeUnwrap();

    // The scripted answer matches `pending` only: `still` is a mismatch → ERROR (finalized too)
    expect(report).toEqual({ checked: 2, finalized: 2, failed: 0 });
  });

  it('counts the transactions that could not be synced without stopping the batch', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { status: 'PENDING' }) };
    const failingSync = {
      execute: () => sync.execute({ ...pending, id: 'gone' }, 'RECONCILER')
    } as never;

    const report = (
      await new ReconcilePendingTransactionsUseCase(repository, failingSync, clock).execute()
    )._unsafeUnwrap();

    expect(report).toEqual({ checked: 1, finalized: 0, failed: 1 });
  });

  it('keeps PENDING ones in the report and propagates storage failures', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { status: 'PENDING' }) };
    const reconcile = new ReconcilePendingTransactionsUseCase(repository, sync, clock);

    expect((await reconcile.execute())._unsafeUnwrap()).toEqual({
      checked: 1,
      finalized: 0,
      failed: 0
    });
    repository.failing = true;
    expect((await reconcile.execute()).isErr()).toBe(true);
  });
});
