import { beforeEach, describe, expect, it } from '@jest/globals';

import { aGatewayTransaction, aTransaction } from '../../../../test/builders/checkout.builders';
import { FakePaymentGateway } from '../../../../test/fakes/fake-payment-gateway';
import { FixedClock } from '../../../../test/fakes/fixed-clock';
import { InMemoryTransactionRepository } from '../../../../test/fakes/in-memory-transaction.repository';

import { ReconcilePendingTransactionsUseCase } from './reconcile-pending-transactions.use-case';
import { SyncTransactionUseCase } from './sync-transaction.use-case';

describe('ReconcilePendingTransactionsUseCase', () => {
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
