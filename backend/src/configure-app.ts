import { ValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from './config/app-config';
import { originVerify } from './entry-points/api/http/origin-verify.middleware';
import { SWAGGER_PATH, setupSwagger } from './entry-points/api/swagger';

const BODY_LIMIT = '10kb';

/** Everything HTTP-related that is not a provider. Shared by main.ts and the e2e tests. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  const config = app.get<AppConfig>(APP_CONFIG);

  app.useLogger(app.get(Logger));
  // First middleware: without CloudFront's secret nothing else runs (docs, 404s, throttling)
  app.use(originVerify(config.originVerifySecret));
  // Behind CloudFront: req.ip is the viewer, so throttling is per client and not per edge node
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: BODY_LIMIT });

  // JSON responses need no resources at all; Swagger UI then relaxes CSP for its own pages only
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { 'default-src': ["'none'"], 'frame-ancestors': ["'none'"] }
      },
      frameguard: { action: 'deny' }
    })
  );
  app.use(
    `/${SWAGGER_PATH}`,
    helmet({
      contentSecurityPolicy: {
        directives: {
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:'],
          'frame-ancestors': ["'none'"]
        }
      },
      frameguard: { action: 'deny' }
    })
  );

  // Responses carry prices, stock and personal data: no browser or shared cache may keep them
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  if (config.corsOrigins.length > 0) {
    app.enableCors({ origin: [...config.corsOrigins], exposedHeaders: ['X-Request-Id'] });
  }

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
  );
  setupSwagger(app);
  app.enableShutdownHooks();
  return app;
}
