import { beforeEach, describe, expect, it } from '@jest/globals';
import { mockDeep, type DeepMockProxy } from 'jest-mock-extended';

import { productProps } from '../../../../test/builders/product.builder';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';

import { PrismaProductRepository } from './prisma-product.repository';

const row = (overrides: Partial<ReturnType<typeof productProps>> = {}) => ({
  ...productProps(overrides),
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z')
});

describe('PrismaProductRepository', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let repository: PrismaProductRepository;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    repository = new PrismaProductRepository(prisma);
  });

  describe('findAll', () => {
    it('maps rows to domain products ordered by name', async () => {
      prisma.product.findMany.mockResolvedValue([row(), row({ id: 'second', sku: 'B' })]);

      const products = (await repository.findAll())._unsafeUnwrap();

      expect(prisma.product.findMany).toHaveBeenCalledWith({ orderBy: { name: 'asc' } });
      expect(products.map((product) => product.id)).toEqual([
        '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
        'second'
      ]);
      expect(products[0]?.availableUnits).toBe(8);
    });

    it('turns a database failure into UnexpectedError', async () => {
      prisma.product.findMany.mockRejectedValue(new Error('ECONNREFUSED'));

      const error = (await repository.findAll())._unsafeUnwrapErr();

      expect(error).toBeInstanceOf(UnexpectedError);
      expect(error.message).toBe('Failed to load products');
    });

    it('treats a row breaking domain invariants as corrupted data', async () => {
      prisma.product.findMany.mockResolvedValue([row({ id: 'bad', stock: 1, reserved: 5 })]);

      const error = (await repository.findAll())._unsafeUnwrapErr();

      expect(error).toBeInstanceOf(UnexpectedError);
      expect(error.message).toBe('Corrupted product row bad');
    });
  });

  describe('findById', () => {
    it('returns the product', async () => {
      prisma.product.findUnique.mockResolvedValue(row());

      const product = (await repository.findById('id-1'))._unsafeUnwrap();

      expect(prisma.product.findUnique).toHaveBeenCalledWith({ where: { id: 'id-1' } });
      expect(product?.sku).toBe('AUD-AURA-01');
    });

    it('returns null when it does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      expect((await repository.findById('missing'))._unsafeUnwrap()).toBeNull();
    });

    it('turns a database failure into UnexpectedError', async () => {
      prisma.product.findUnique.mockRejectedValue(new Error('timeout'));

      const error = (await repository.findById('id-1'))._unsafeUnwrapErr();

      expect(error.message).toBe('Failed to load product id-1');
    });
  });
});
