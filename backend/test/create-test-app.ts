import { jest } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service';

export const BASE_ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://unused:unused@localhost:1/unused'
};

const prismaStub = {
  $queryRaw: jest.fn(() => Promise.resolve([1])),
  $connect: jest.fn(),
  $disconnect: jest.fn(),
  onModuleInit: jest.fn(),
  onModuleDestroy: jest.fn()
};

export type ProviderOverride = readonly [token: unknown, value: unknown];

/** The real AppModule and HTTP pipeline, with the database and outbound ports replaced */
export async function createTestApp(
  env: Record<string, string>,
  overrides: readonly ProviderOverride[] = []
): Promise<NestExpressApplication> {
  // ConfigModule reads process.env when the testing module compiles
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('RATE_LIMIT_') || key === 'ORIGIN_VERIFY_SECRET' || key === 'CORS_ORIGINS') {
      delete process.env[key];
    }
  }
  Object.assign(process.env, BASE_ENV, env);
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(prismaStub);
  for (const [token, value] of overrides) {
    builder = builder.overrideProvider(token as never).useValue(value);
  }
  const moduleRef = await builder.compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>());
  await app.init();
  return app;
}
