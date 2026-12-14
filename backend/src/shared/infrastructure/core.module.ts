import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/app-config';
import { CACHE } from '../application/cache.port';
import { CLOCK } from '../application/clock.port';
import { FINGERPRINTER } from '../application/fingerprinter.port';
import { ID_GENERATOR } from '../application/id-generator.port';
import { RATE_LIMITER } from '../application/rate-limiter.port';

import { InMemoryCache } from './cache/in-memory-cache';
import { systemClock } from './clock/system-clock';
import { uuidGenerator } from './ids/uuid-generator';
import { InMemoryRateLimiter } from './rate-limit/in-memory-rate-limiter';
import { SessionTokenService } from './security/session-token.service';

const MAX_CACHE_ENTRIES = 10_000;

/** Cross-cutting adapters shared by every context (in-memory by design: no Redis, see README) */
@Global()
@Module({
  providers: [
    { provide: CLOCK, useValue: systemClock },
    { provide: ID_GENERATOR, useValue: uuidGenerator },
    { provide: CACHE, useFactory: () => new InMemoryCache(MAX_CACHE_ENTRIES) },
    {
      provide: RATE_LIMITER,
      useFactory: (config: AppConfig) =>
        new InMemoryRateLimiter(config.rateLimit.maxTrackedClients),
      inject: [APP_CONFIG]
    },
    { provide: FINGERPRINTER, useExisting: SessionTokenService }
  ],
  exports: [CLOCK, ID_GENERATOR, CACHE, RATE_LIMITER, FINGERPRINTER]
})
export class CoreModule {}
