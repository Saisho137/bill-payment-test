import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../config/app-config';

import { SessionTokenService } from './session-token.service';

@Global()
@Module({
  providers: [
    {
      provide: SessionTokenService,
      useFactory: (config: AppConfig) =>
        new SessionTokenService(config.session.secret, config.session.ttlMs),
      inject: [APP_CONFIG]
    }
  ],
  exports: [SessionTokenService]
})
export class SecurityModule {}
