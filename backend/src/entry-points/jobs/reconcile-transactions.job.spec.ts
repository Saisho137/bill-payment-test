import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import type { SchedulerRegistry } from '@nestjs/schedule';

import type { AppConfig } from '../../config/app-config';
import type { ReconcilePendingTransactionsUseCase } from '../../contexts/transactions/application/reconcile-pending-transactions.use-case';
import { UnexpectedError } from '../../shared/domain/domain-error';
import { errAsync, okAsync, ResultAsync } from '../../shared/domain/result';

import { ReconcileTransactionsJob } from './reconcile-transactions.job';

const config = (enabled: boolean) => ({ reconciler: { enabled, intervalMs: 1_000 } }) as AppConfig;

describe('ReconcileTransactionsJob', () => {
  const addInterval = jest.fn();
  const scheduler = { addInterval } as unknown as SchedulerRegistry;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('registers an interval only when enabled', () => {
    jest.useFakeTimers();
    const execute = jest.fn(() => okAsync({ checked: 0, finalized: 0, failed: 0 }));
    const reconcile = { execute } as unknown as ReconcilePendingTransactionsUseCase;

    new ReconcileTransactionsJob(reconcile, scheduler, config(false)).onApplicationBootstrap();
    expect(addInterval).not.toHaveBeenCalled();

    new ReconcileTransactionsJob(reconcile, scheduler, config(true)).onApplicationBootstrap();
    expect(addInterval).toHaveBeenCalledWith(ReconcileTransactionsJob.NAME, expect.anything());
    jest.advanceTimersByTime(1_000);
    expect(execute).toHaveBeenCalledTimes(1);
    clearInterval(addInterval.mock.calls[0]?.[1] as NodeJS.Timeout);
  });

  it('never overlaps rounds and survives failures', async () => {
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const report = { checked: 2, finalized: 1, failed: 0 };
    const execute = jest
      .fn()
      .mockImplementationOnce(() => ResultAsync.fromSafePromise(slow.then(() => report)))
      .mockImplementationOnce(() => errAsync(new UnexpectedError('db down')));
    const job = new ReconcileTransactionsJob(
      { execute } as unknown as ReconcilePendingTransactionsUseCase,
      scheduler,
      config(true)
    );

    const first = job.run();
    await job.run();
    expect(execute).toHaveBeenCalledTimes(1);
    release();
    await first;

    await job.run();
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
