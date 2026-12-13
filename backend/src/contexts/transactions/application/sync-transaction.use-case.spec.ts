import { beforeEach, describe, expect, it } from '@jest/globals';

import { aGatewayTransaction, aTransaction } from '../../../../test/builders/checkout.builders';
import { FakePaymentGateway } from '../../../../test/fakes/fake-payment-gateway';
import { FixedClock } from '../../../../test/fakes/fixed-clock';
import { InMemoryTransactionRepository } from '../../../../test/fakes/in-memory-transaction.repository';
import { PaymentGatewayUnavailableError } from '../domain/transaction.errors';

import { DEFAULT_SYNC_POLICY, SyncTransactionUseCase } from './sync-transaction.use-case';

describe('SyncTransactionUseCase', () => {
  let clock: FixedClock;
  let gateway: FakePaymentGateway;
  let repository: InMemoryTransactionRepository;
  let sync: SyncTransactionUseCase;
  const pending = aTransaction({ gatewayTransactionId: 'gw-123' });

  beforeEach(() => {
    clock = new FixedClock();
    gateway = new FakePaymentGateway();
    repository = new InMemoryTransactionRepository()
      .withStock(pending.productId, 10, 1)
      .save(pending);
    // random() = 0 → the shortest jittered delay (half the ceiling)
    sync = new SyncTransactionUseCase(repository, gateway, clock, DEFAULT_SYNC_POLICY, () => 0);
  });

  it('leaves final transactions untouched', async () => {
    const approved = aTransaction({ status: 'APPROVED' });

    expect((await sync.execute(approved, 'SYNC'))._unsafeUnwrap()).toBe(approved);
    expect(gateway.lookups).toEqual([]);
  });

  it('applies a final status from the gateway: stock taken, delivery assigned, history kept', async () => {
    gateway.status = { ok: aGatewayTransaction(pending) };

    const synced = (await sync.execute(pending, 'RECONCILER'))._unsafeUnwrap();

    expect(synced).toMatchObject({ status: 'APPROVED', delivery: { status: 'ASSIGNED' } });
    expect(repository.stock.get(pending.productId)).toEqual({ stock: 9, reserved: 0 });
    expect(repository.history).toEqual([
      expect.objectContaining({ status: 'APPROVED', source: 'RECONCILER' })
    ]);
  });

  it('keeps the gateway message as the reason of a decline and releases the units', async () => {
    gateway.status = {
      ok: aGatewayTransaction(pending, {
        status: 'DECLINED',
        statusMessage: 'Fondos insuficientes'
      })
    };

    const synced = (await sync.execute(pending, 'SYNC'))._unsafeUnwrap();

    expect(synced).toMatchObject({ status: 'DECLINED', statusReason: 'Fondos insuficientes' });
    expect(repository.stock.get(pending.productId)).toEqual({ stock: 10, reserved: 0 });
  });

  it('reschedules with exponential backoff while the gateway says PENDING', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { status: 'PENDING' }) };

    const first = (await sync.execute(pending, 'SYNC'))._unsafeUnwrap();
    const second = (await sync.execute(first, 'SYNC'))._unsafeUnwrap();

    expect(first.nextSyncAt.getTime() - clock.now().getTime()).toBe(1_000);
    expect(second.nextSyncAt.getTime() - clock.now().getTime()).toBe(2_000);
    expect(second.syncAttempts).toBe(2);
  });

  it('caps the backoff', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { status: 'PENDING' }) };

    const synced = (await sync.execute({ ...pending, syncAttempts: 30 }, 'SYNC'))._unsafeUnwrap();

    expect(synced.nextSyncAt.getTime() - clock.now().getTime()).toBe(
      DEFAULT_SYNC_POLICY.retryMaxMs / 2
    );
  });

  it('reschedules when the gateway is unavailable instead of failing', async () => {
    gateway.status = { err: new PaymentGatewayUnavailableError('timeout') };

    const synced = (await sync.execute(pending, 'SYNC'))._unsafeUnwrap();

    expect(synced.status).toBe('PENDING');
    expect(synced.syncAttempts).toBe(1);
  });

  it('marks a gateway answer that does not match our transaction as an error', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { amountInCents: 1 }) };

    const synced = (await sync.execute(pending, 'SYNC'))._unsafeUnwrap();

    expect(synced).toMatchObject({ status: 'ERROR', statusReason: 'GATEWAY_MISMATCH' });
  });

  it('expires transactions pending for too long', async () => {
    clock.advance(DEFAULT_SYNC_POLICY.expiryMs);

    const synced = (await sync.execute(pending, 'RECONCILER'))._unsafeUnwrap();

    expect(synced).toMatchObject({ status: 'ERROR', statusReason: 'EXPIRED' });
  });

  describe('without a gateway id (the charge response was lost)', () => {
    const lost = aTransaction({ id: 'lost', reference: 'lost', gatewayTransactionId: null });

    beforeEach(() => {
      repository.save(lost);
    });

    it('waits during the grace period', async () => {
      const synced = (await sync.execute(lost, 'SYNC'))._unsafeUnwrap();

      expect(gateway.lookups).toEqual([]);
      expect(synced.syncAttempts).toBe(1);
    });

    it('adopts the charge found by reference', async () => {
      clock.advance(DEFAULT_SYNC_POLICY.submissionGraceMs);
      gateway.byReference = { ok: aGatewayTransaction(lost, { id: 'gw-found' }) };

      const synced = (await sync.execute(lost, 'RECONCILER'))._unsafeUnwrap();

      expect(gateway.lookups).toEqual(['reference:lost']);
      expect(synced).toMatchObject({ gatewayTransactionId: 'gw-found', status: 'APPROVED' });
    });

    it('keeps looking until the submission deadline, then gives up', async () => {
      clock.advance(DEFAULT_SYNC_POLICY.submissionGraceMs);
      expect((await sync.execute(lost, 'RECONCILER'))._unsafeUnwrap().status).toBe('PENDING');

      clock.advance(DEFAULT_SYNC_POLICY.submissionDeadlineMs);
      const synced = (await sync.execute(lost, 'RECONCILER'))._unsafeUnwrap();

      expect(synced).toMatchObject({ status: 'ERROR', statusReason: 'GATEWAY_SUBMISSION_FAILED' });
      expect(repository.stock.get(pending.productId)?.reserved).toBe(0);
    });

    it('reschedules when the lookup itself fails', async () => {
      clock.advance(DEFAULT_SYNC_POLICY.submissionGraceMs);
      gateway.byReference = { err: new PaymentGatewayUnavailableError('down') };

      expect((await sync.execute(lost, 'RECONCILER'))._unsafeUnwrap().status).toBe('PENDING');
    });

    it('adoptByReference links an existing charge or reschedules', async () => {
      expect((await sync.adoptByReference(lost, 'API'))._unsafeUnwrap().status).toBe('PENDING');

      gateway.byReference = { ok: aGatewayTransaction(lost, { status: 'DECLINED' }) };
      expect((await sync.adoptByReference(lost, 'API'))._unsafeUnwrap().status).toBe('DECLINED');
    });

    it('adoptByReference reschedules when the gateway is down', async () => {
      gateway.byReference = { err: new PaymentGatewayUnavailableError('down') };

      expect((await sync.adoptByReference(lost, 'API'))._unsafeUnwrap().status).toBe('PENDING');
    });
  });

  it('uses Math.random and the default policy when none is given', async () => {
    gateway.status = { ok: aGatewayTransaction(pending, { status: 'PENDING' }) };
    const defaults = new SyncTransactionUseCase(repository, gateway, clock);

    const synced = (await defaults.execute(pending, 'SYNC'))._unsafeUnwrap();
    const delay = synced.nextSyncAt.getTime() - clock.now().getTime();

    expect(delay).toBeGreaterThanOrEqual(1_000);
    expect(delay).toBeLessThanOrEqual(2_000);
  });
});
