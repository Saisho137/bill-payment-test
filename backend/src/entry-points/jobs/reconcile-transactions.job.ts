import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';

import { APP_CONFIG, type AppConfig } from '../../config/app-config';
import { ReconcilePendingTransactionsUseCase } from '../../contexts/transactions/application/reconcile-pending-transactions.use-case';

/**
 * Driving adapter: runs the reconciliation on an interval inside the API process (no queues or
 * extra infrastructure). Rounds never overlap; disabled in tests.
 */
@Injectable()
export class ReconcileTransactionsJob implements OnApplicationBootstrap {
  static readonly NAME = 'reconcile-transactions';
  private readonly logger = new Logger(ReconcileTransactionsJob.name);
  private running = false;

  constructor(
    private readonly reconcile: ReconcilePendingTransactionsUseCase,
    private readonly scheduler: SchedulerRegistry,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.reconciler.enabled) {
      return;
    }
    const interval = setInterval(() => void this.run(), this.config.reconciler.intervalMs);
    this.scheduler.addInterval(ReconcileTransactionsJob.NAME, interval);
  }

  async run(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.reconcile.execute().match(
        (report) => {
          if (report.checked > 0) {
            this.logger.log(report, 'Pending transactions reconciled');
          }
        },
        (error) => this.logger.error({ err: error.cause }, error.message)
      );
    } finally {
      this.running = false;
    }
  }
}
