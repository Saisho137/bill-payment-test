import { beforeEach, describe, expect, it } from '@jest/globals';
import { mockDeep, type DeepMockProxy } from 'jest-mock-extended';

import { aCustomer, customerProps } from '../../../../test/builders/checkout.builders';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import { EmailAlreadyRegisteredError } from '../domain/customer.errors';

import { PrismaCustomerRepository } from './prisma-customer.repository';

const row = (overrides = {}) => ({
  ...customerProps(),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides
});

describe('PrismaCustomerRepository', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let repository: PrismaCustomerRepository;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    repository = new PrismaCustomerRepository(prisma);
  });

  it('finds by id and by email', async () => {
    prisma.customer.findUnique.mockResolvedValueOnce(row()).mockResolvedValueOnce(null);

    expect((await repository.findById('id'))._unsafeUnwrap()?.email).toBe('ana.perez@example.com');
    expect((await repository.findByEmail('nobody@example.com'))._unsafeUnwrap()).toBeNull();
  });

  it('flags corrupted rows and database failures as unexpected', async () => {
    prisma.customer.findUnique
      .mockResolvedValueOnce(row({ phone: 'x' }))
      .mockRejectedValueOnce(new Error('down'));

    expect((await repository.findById('id'))._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
    expect((await repository.findByEmail('a@b.co'))._unsafeUnwrapErr()).toBeInstanceOf(
      UnexpectedError
    );
  });

  it('creates customers and maps a duplicated email', async () => {
    prisma.customer.create
      .mockResolvedValueOnce(row())
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
      .mockRejectedValueOnce(new Error('down'));

    expect((await repository.create(aCustomer()))._unsafeUnwrap().id).toBe(customerProps().id);
    expect((await repository.create(aCustomer()))._unsafeUnwrapErr()).toBeInstanceOf(
      EmailAlreadyRegisteredError
    );
    expect((await repository.create(aCustomer()))._unsafeUnwrapErr()).toBeInstanceOf(
      UnexpectedError
    );
  });
});
