import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { ProductsModule } from '../../contexts/products/products.module';

import { DatabaseHealthIndicator } from './health/database.health';
import { HealthController } from './health/health.controller';
import { ProductsController } from './products/products.controller';
import { SessionsController } from './sessions/sessions.controller';

/** HTTP driving adapters: controllers only call use cases exported by the context modules */
@Module({
  imports: [TerminusModule.forRoot({ errorLogStyle: 'pretty' }), ProductsModule],
  controllers: [HealthController, ProductsController, SessionsController],
  providers: [DatabaseHealthIndicator]
})
export class ApiModule {}
