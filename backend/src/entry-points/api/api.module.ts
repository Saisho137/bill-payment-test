import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { CustomersModule } from '../../contexts/customers/customers.module';
import { DeliveriesModule } from '../../contexts/deliveries/deliveries.module';
import { ProductsModule } from '../../contexts/products/products.module';
import { TransactionsModule } from '../../contexts/transactions/transactions.module';

import { CheckoutController } from './checkout/checkout.controller';
import { CustomersController } from './customers/customers.controller';
import { DeliveriesController } from './deliveries/deliveries.controller';
import { DatabaseHealthIndicator } from './health/database.health';
import { HealthController } from './health/health.controller';
import { ProductsController } from './products/products.controller';
import { SessionsController } from './sessions/sessions.controller';
import { TransactionsController } from './transactions/transactions.controller';

/** HTTP driving adapters: controllers only call use cases exported by the context modules */
@Module({
  imports: [
    TerminusModule.forRoot({ errorLogStyle: 'pretty' }),
    ProductsModule,
    CustomersModule,
    DeliveriesModule,
    TransactionsModule
  ],
  controllers: [
    HealthController,
    ProductsController,
    SessionsController,
    CheckoutController,
    CustomersController,
    TransactionsController,
    DeliveriesController
  ],
  providers: [DatabaseHealthIndicator]
})
export class ApiModule {}
