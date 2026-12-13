import { describe, expect, it } from '@jest/globals';
import { mockDeep } from 'jest-mock-extended';

import { UnexpectedError } from '../../../shared/domain/domain-error';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';

import { PrismaDeliveryRepository } from './prisma-delivery.repository';

export const deliveryRow = {
  id: 'd-1',
  transactionId: 't-1',
  customerId: 'c-1',
  recipientName: 'Ana Pérez',
  phone: '3001234567',
  addressLine: 'Calle 10 # 43-12',
  city: 'Medellín',
  region: 'Antioquia',
  postalCode: null,
  status: 'PENDING' as const,
  createdAt: new Date(),
  updatedAt: new Date()
};

describe('PrismaDeliveryRepository', () => {
  it('maps rows, missing rows and failures', async () => {
    const prisma = mockDeep<PrismaService>();
    prisma.delivery.findUnique
      .mockResolvedValueOnce(deliveryRow)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('down'));
    const repository = new PrismaDeliveryRepository(prisma);

    expect((await repository.findById('d-1'))._unsafeUnwrap()).toMatchObject({
      id: 'd-1',
      status: 'PENDING',
      address: { city: 'Medellín', region: 'Antioquia', postalCode: null }
    });
    expect((await repository.findById('missing'))._unsafeUnwrap()).toBeNull();
    expect((await repository.findById('d-1'))._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
  });
});
