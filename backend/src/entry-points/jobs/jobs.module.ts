import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

import { TransactionsModule } from '../../contexts/transactions/transactions.module';

import { ReconcileTransactionsJob } from './reconcile-transactions.job';

@Module({
  imports: [ScheduleModule.forRoot(), TransactionsModule],
  providers: [ReconcileTransactionsJob]
})
export class JobsModule {}
