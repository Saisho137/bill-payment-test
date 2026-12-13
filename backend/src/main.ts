import 'reflect-metadata';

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
}

void bootstrap();
