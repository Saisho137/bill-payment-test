import { describe, expect, it, jest } from '@jest/globals';

import type { AppConfig } from '../../../config/app-config';

import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  const service = new PrismaService({
    databaseUrl: 'postgresql://app:app@localhost:1/none'
  } as AppConfig);

  it('connects when the module starts and disconnects on shutdown', async () => {
    const connect = jest.spyOn(service, '$connect').mockResolvedValue();
    const disconnect = jest.spyOn(service, '$disconnect').mockResolvedValue();

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(connect).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
