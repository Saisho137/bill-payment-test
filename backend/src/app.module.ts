import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';

import { APP_CONFIG } from './config/app-config';
import { ConfigModule } from './config/config.module';
import { ApiModule } from './entry-points/api/api.module';
import { OriginVerifyGuard } from './entry-points/api/http/origin-verify.guard';
import { ProblemDetailsFilter } from './entry-points/api/http/problem-details.filter';
import { buildThrottlerOptions, ClientThrottlerGuard } from './entry-points/api/http/rate-limit';
import { JobsModule } from './entry-points/jobs/jobs.module';
import { CoreModule } from './shared/infrastructure/core.module';
import { buildLoggerOptions } from './shared/infrastructure/logger/logger.options';
import { PrismaModule } from './shared/infrastructure/prisma/prisma.module';
import { SecurityModule } from './shared/infrastructure/security/security.module';
import { SessionTokenService } from './shared/infrastructure/security/session-token.service';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({ inject: [APP_CONFIG], useFactory: buildLoggerOptions }),
    SecurityModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG, SessionTokenService],
      useFactory: buildThrottlerOptions
    }),
    PrismaModule,
    CoreModule,
    ApiModule,
    JobsModule
  ],
  providers: [
    // Order matters: reject direct origin hits before counting them against the rate limit
    { provide: APP_GUARD, useClass: OriginVerifyGuard },
    { provide: APP_GUARD, useClass: ClientThrottlerGuard },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter }
  ]
})
export class AppModule {}
