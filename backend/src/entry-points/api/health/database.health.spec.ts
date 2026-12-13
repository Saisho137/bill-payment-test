import { describe, expect, it, jest } from '@jest/globals';
import { HealthIndicatorService } from '@nestjs/terminus';

import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';

import { DatabaseHealthIndicator } from './database.health';

const indicatorWith = (queryRaw: () => Promise<unknown>) =>
  new DatabaseHealthIndicator(
    { $queryRaw: jest.fn(queryRaw) } as unknown as PrismaService,
    new HealthIndicatorService()
  );

describe('DatabaseHealthIndicator', () => {
  it('is up when the database answers', async () => {
    await expect(indicatorWith(() => Promise.resolve([1])).isHealthy('database')).resolves.toEqual({
      database: { status: 'up' }
    });
  });

  it('is down when the query fails', async () => {
    await expect(
      indicatorWith(() => Promise.reject(new Error('ECONNREFUSED'))).isHealthy('database')
    ).resolves.toEqual({ database: { status: 'down', message: 'Database is not reachable' } });
  });
});
