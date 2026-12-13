import 'reflect-metadata';

import type { Server } from 'node:http';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { APP_CONFIG, type AppConfig } from './config/app-config';
import { configureApp } from './configure-app';

// Local development reads .env; containers get real environment variables
try {
  process.loadEnvFile();
} catch {
  // no .env file
}

async function bootstrap(): Promise<void> {
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true })
  );
  await app.listen(app.get<AppConfig>(APP_CONFIG).port, '0.0.0.0');
  // Slow-client protection: Node waits up to 300 s for a request by default. CloudFront gives
  // up on the origin after 30 s, so nothing legitimate needs longer.
  const server: Server = app.getHttpServer();
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  // Longer than CloudFront's origin keep-alive (5 s), so the edge never reuses a closed socket
  server.keepAliveTimeout = 10_000;
}

void bootstrap();
